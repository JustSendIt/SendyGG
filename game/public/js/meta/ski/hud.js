// The ski resort's HUD and sheets (UNIVERSE.md §4 "The mountains and the ski resort"): the readout (speed and the
// trail you're on), the "Send It!" pop and the trick's name and points, the Send Cup's clock and gates, a heat's
// countdown and results (today's points ride on the readout); the Sendy Ski Lodge card, at every lodge (gear: style, shape, size and
// colour of skis, poles, boots, suit, helmet and goggles, shown live on you while the world keeps going) and the resort's sheet in the Menu
// (trails and lifts, the Send Cup's board, the day's tricks, how to ski). CSS: css/meta-ski.css.
import { h } from "../../ui.js";
import { Menu } from "../menu.js";
import { Chip } from "../sounds.js";
import { celebrate } from "../../engine/celebrate.js";
import { cleanGear, GEAR, GEAR_NAMES, KINDS } from "./resort.js";
import { go as goRoute, here } from "../../nav.js";
import { colorInput } from "../../colorpick.js";
import { hzOf as N } from "../../helpers.js";

export const fmt = (ms) => {
  const s = Math.max(0, ms) / 1000;
  return s >= 60 ? `${Math.floor(s / 60)}:${(s % 60).toFixed(2).padStart(5, "0")}` : `${s.toFixed(2)} s`;
};
const { voice, noise } = Chip;
Chip.define("skiSend", (c, o) => {
  [72, 76, 79, 84, 88].forEach((n, i) => voice(c, o, { f0: N(n), at: i * 0.06, d: 0.12, g: 0.045 }));
  voice(c, o, { type: "triangle", f0: N(96), at: 0.3, d: 0.35, g: 0.04 });
  noise(c, o, { at: 0.02, d: 0.25, g: 0.02, hp: 3000 });
});
Chip.define("skiTrick", (c, o) => [76, 83].forEach((n, i) => voice(c, o, { f0: N(n), at: i * 0.07, d: 0.12, g: 0.04 })));
Chip.define("skiGate", (c, o) => voice(c, o, { type: "triangle", f0: N(88), d: 0.08, g: 0.035 }));
Chip.define("skiGo", (c, o) => voice(c, o, { f0: N(84), d: 0.4, g: 0.05 }));
// a gondola's hanger over a tower's sheaves: a soft metal clunk and a rattle
Chip.define("gondolaClunk", (c, o) => {
  voice(c, o, { type: "triangle", f0: N(38), d: 0.16, g: 0.07 });
  voice(c, o, { type: "square", f0: N(57), at: 0.03, d: 0.05, g: 0.012 });
  noise(c, o, { at: 0.01, d: 0.12, g: 0.02, hp: 900 });
});
Chip.define("skiBeep", (c, o) => voice(c, o, { f0: N(72), d: 0.15, g: 0.045 }));

const SWATCHES = ["#c6f000", "#ff2bd6", "#00e5ff", "#ffb340", "#ff5c5c", "#7b5cff", "#f4ecff", "#141a12"];
const PARTS = [
  { k: "skis", label: "🎿 Skis", rows: [["style", "Shape"], ["pattern", "Pattern"], ["color", "Color"], ["color2", "Second color"], ["len", "Length (cm)"], ["width", "Width (mm)"]] },
  { k: "poles", label: "🦯 Poles", rows: [["style", "Style"], ["color", "Color"]] },
  { k: "boots", label: "🥾 Boots", rows: [["style", "Style"], ["color", "Shell"], ["color2", "Cuff"]] },
  { k: "suit", label: "🧥 Suit", rows: [["style", "Style"], ["fit", "Fit"], ["color", "Color"], ["color2", "Second color"], ["trim", "Trim"]] },
  { k: "helmet", label: "⛑️ Helmet", rows: [["style", "Style"], ["color", "Color"], ["color2", "Stripe"], ["size", "Size"]] },
  { k: "goggles", label: "🥽 Goggles", rows: [["style", "Style"], ["frame", "Frame"], ["lens", "Lens"], ["size", "Size"]] },
];
// a snowboard's own part (it takes the skis' and the poles' places at the Lodge; the boots, suit, helmet and goggles stay)
const BOARD_PART = { k: "board", label: "🏂 Board", rows: [["style", "Style"], ["shape", "Shape"], ["pattern", "Pattern"], ["color", "Color"], ["color2", "Second color"], ["len", "Length (cm)"], ["width", "Waist (mm)"], ["bindings", "Bindings"], ["bindColor", "Bindings color"], ["stance", "Stance"]] };
const partsOf = (g) => (g.ride === "board" ? [BOARD_PART, ...PARTS.slice(2)] : PARTS);
const HOWTO = [
  ["Keyboard", "A / D (or ← →) carve left and right · W tucks (on the flat it pushes) · S snowploughs to slow and stop · Space hops (off a lip it's a bigger send) · Space three times fast takes off flying · in the air: A / D spin, W / S flip, hold C to grab · E rides a lift (Space on the chair skips to the top)"],
  ["Touch", "the stick carves, tucks and brakes · ⤒ hops · in the air the stick spins and flips, hold ⤓ to grab · E at a lift or the lodge · on a lift, tap ⏭ Skip to the top"],
  ["Gamepad", "left stick carves, tucks and brakes · A hops · in the air the stick spins and flips, hold B to grab · X at a lift or the lodge"],
  ["Snowboard", "pick 🏂 Snowboard at any lodge (or a gear hut): you ride sideways on it, left foot first (regular) or right (goofy), on the same keys. A board grips and turns quicker, pops higher off its tail, spins faster and floats in powder; its grabs are Indy, Melon, Method, Stalefish and Nose, its spins frontside or backside. On a chairlift it hangs from your front foot."],
  ["Landing", "come down square: spins in halves (180, 360…), flips in wholes. A little off is sketchy (half the points); more is a wipeout. Too flat from too high is one too."],
  ["Send It!", "a big send (1.2 s in the air, or 5 m over the snow), or a trick worth 300 points, says so. A Send ID's tricks count on the day's board; the server checks every one against your moves."],
];

/**
 * @param o.onSave(gear) → Promise<{saved}>; o.onPreview(gear); o.onClose(); o.onJoinHeat(); o.onGo(spot); o.gearNow();
 *   o.onSkip(): the skip button on a chairlift or a gondola (as Space)
 *   o.areas: the ski areas round the ring (resort.js mountainsOf().areas: their names, trails and lifts)
 */
export function createSkiHud({ meta, layer, onSave, onPreview, onClose, onJoinHeat, onGo, gearNow, onSkip = () => {}, areas = [], gondolas = [], town = { name: "Send Town", port: "Send Town Sky Port", where: "by Town Center" } }) {
  const read = h("div.ski-read", { "aria-hidden": "true" });
  const pop = h("div.ski-pop", { role: "status", "aria-live": "polite" });
  const runEl = h("div.ski-run", { "aria-live": "polite" });
  const heatEl = h("div.ski-heat", { "aria-live": "polite" });
  const count = h("div.ski-count", { "aria-hidden": "true" });
  // on a chairlift or a gondola: how long the ride has left, and a button that skips it (Space does the same)
  const skip = h("button.ski-skip", { type: "button", "data-tip": "Skip the ride and jump to the top (Space)", onclick: () => onSkip() });
  layer.append(read, pop, runEl, heatEl, count, skip);
  const S = { skipKey: "", run: null, heatGo: 0, heat: null, boards: null, me: null, popT: 0, readKey: "", lastCount: "", lodge: null, pts: 0 };

  function flash(text, kind = "good") {
    pop.className = `ski-pop small on ${kind}`;
    pop.replaceChildren(h("span.ski-pop-label", text));
    S.popT = performance.now() + 2600;
  }
  function trick(tr) {
    pop.className = `ski-pop on ${tr.send ? "send" : ""} ${tr.clean ? "" : "sketchy"}`;
    pop.replaceChildren(...[tr.send ? h("b.ski-send", "Send It!") : null, h("span.ski-pop-label", `${tr.label}${tr.clean ? "" : " (sketchy)"}`), tr.pts > 0 ? h("span.ski-pop-pts", `+${tr.pts}`) : null].filter(Boolean));
    void pop.offsetWidth;
    pop.classList.add("pop");
    S.popT = performance.now() + (tr.send ? 2600 : 1900);
  }
  // today's trick points ride on the readout (the Menu's sheet has the boards)
  function points(total) {
    S.pts = Number(total) || 0;
    S.readKey = "";
  }
  function readout(r) {
    if (!r) {
      if (S.readKey) (S.readKey = ""), read.classList.remove("on");
      return;
    }
    const k = r.trail ? KINDS[r.trail.kind] : null;
    const text = `${k ? `${k.sign} ${r.trail.name} · ` : ""}${Math.round(r.speed * 3.6)} km/h${r.air ? ` · air ${r.air.toFixed(1)} s${r.spin > 90 ? ` ${Math.round(r.spin / 10) * 10}°` : ""}${r.grab ? " · grab!" : ""}` : ""}${S.pts ? ` · ⛷️ ${S.pts.toLocaleString("en-US")}` : ""}`;
    if (text === S.readKey) return;
    S.readKey = text;
    read.textContent = text;
    read.style.setProperty("--k", k?.ui ?? k?.color ?? "#9fe0ff");
    read.classList.add("on");
  }
  /** The ride's skip button: { to: "the top" | …, left: s } while you ride, null off it. */
  function riding(r) {
    const key = r ? `${r.to}|${Math.ceil(r.left)}` : "";
    if (key === S.skipKey) return;
    S.skipKey = key;
    skip.classList.toggle("on", Boolean(r));
    if (!r) return;
    skip.replaceChildren(h("b", {}, "⏭ Skip", h("span.ski-skip-to", ` to ${r.to}`)), h("span.ski-skip-key", "Space"), h("span.ski-skip-left", `${Math.ceil(r.left)} s`));
    skip.dataset.tip = `Skip the ride and jump to ${r.to} (Space)`;
    skip.setAttribute("aria-label", `Skip to ${r.to} (Space): ${Math.ceil(r.left)} seconds left`);
  }
  function run(r) {
    if (!r) {
      S.run = null;
      runEl.classList.remove("on");
      return;
    }
    if (r.t0) S.run = { t0: r.t0, gates: r.gates, passed: 0, missed: 0, done: false };
    if (!S.run) return;
    Object.assign(S.run, r);
    if (r.missedGate) flash(`✗ Gate ${r.missedGate} missed: +2 s`, "bad");
    if (r.done) {
      S.run.doneAt = performance.now();
      runEl.textContent = `🏁 ${fmt(r.ms)}${r.missed ? ` (${r.missed} missed, +${r.missed * 2} s)` : ""}`;
    }
    runEl.classList.add("on");
  }
  function result(m) {
    flash(`🏁 ${fmt(m.ms)}${m.missed ? ` (+${m.missed} gates)` : ""} · top ${Math.round(m.top * 3.6)} km/h${m.pb ? " · personal best!" : ""} · #${m.rank} all time`);
    if (m.pb) Chip.play("skiSend");
    // across the line: Sendy's small pop (engine/celebrate.js), a record's when it is one
    celebrate(m.rank === 1 ? { kind: "record", tier: "small", title: "Course record!", sub: `${fmt(m.ms)} · #1 all time` } : m.pb ? { kind: "record", tier: "small", title: "Personal best!", sub: `${fmt(m.ms)} · #${m.rank} all time` } : { kind: "finish", tier: "small", title: "Run done!", sub: fmt(m.ms) });
  }
  function heat(m, mine) {
    S.heat = m;
    const skew = Date.now() - m.now; // the server's clock against this one
    if (m.state === "go" && mine) S.heatGo = performance.now() - Math.max(0, Date.now() - skew - m.goAt);
    if (m.state === "done") {
      S.heatGo = 0;
      const rows = (m.results ?? []).map((r, i) => `${r.ms != null ? `${i + 1}.` : "–"} ${r.name} ${r.ms != null ? fmt(r.ms) : `(${r.dnf})`}`);
      heatEl.replaceChildren(h("b", `🏁 Send Cup heat #${m.n}`), ...rows.slice(0, 8).map((t) => h("span", t)));
      heatEl.classList.add("on", "done");
      S.heatHideAt = performance.now() + 12000;
      return;
    }
    heatEl.classList.remove("done");
    S.heatHideAt = 0;
    const who = m.racers.map((r) => r.name + (r.result?.dnf ? ` (${r.result.dnf})` : r.result?.ms != null ? ` ${fmt(r.result.ms)}` : "")).join(", ");
    heatEl.replaceChildren(...[h("b", `⛷️ Send Cup heat #${m.n} · ${m.state === "open" ? "open" : m.state === "count" ? "get set" : "racing"}`), h("span", who || "…"), !mine && m.state === "open" ? h("span", "E at the start hut to join") : null].filter(Boolean));
    heatEl.classList.add("on");
    S.heatSkew = skew;
  }
  /** The clocks stood still `ms`: your run's, a heat's GO. */
  function shift(ms) {
    if (S.run && !S.run.done) S.run.t0 += ms;
    if (S.heatGo) S.heatGo += ms;
  }
  function tick() {
    const now = performance.now();
    if (S.popT && now > S.popT) (S.popT = 0), pop.classList.remove("on", "pop");
    if (S.run && !S.run.done) runEl.textContent = `⏱ ${fmt(now - S.run.t0)} · gates ${S.run.passed}/${S.run.gates}${S.run.missed ? ` · ${S.run.missed} missed` : ""}`;
    if (S.run?.done && now - S.run.doneAt > 8000) run(null);
    if (S.heatHideAt && now > S.heatHideAt) (S.heatHideAt = 0), heatEl.classList.remove("on", "done");
    // a heat's countdown (open: the seconds left to join; count: 3, 2, 1, GO!)
    const m = S.heat;
    let c = "";
    if (m && m.state !== "done" && !m.hold) {
      const srv = Date.now() - (S.heatSkew ?? 0);
      if (m.state === "open") c = `${Math.max(0, Math.ceil((m.openUntil - srv) / 1000))}`;
      else if (m.state === "count") c = `${Math.max(1, Math.ceil((m.goAt - srv) / 1000))}`;
      else if (m.state === "go" && srv - m.goAt < 1200) c = "GO!";
    }
    if (c !== S.lastCount) {
      S.lastCount = c;
      const big = m && (m.state === "count" || c === "GO!");
      count.className = `ski-count ${big ? "on pop" : ""} ${c === "GO!" ? "go" : ""}`;
      count.textContent = big ? c : "";
      if (big) Chip.play(c === "GO!" ? "skiGo" : "skiBeep");
      if (m?.state === "open") heatEl.querySelector("b")?.setAttribute("data-left", `${c} s`);
    }
  }
  function arrive(on) {
    layer.classList.toggle("ski-on", on);
    if (on) flash("⛷️ The Sendy Ski Resort");
  }

  // --- the Lodge: your gear, live on you ---------------------------------------------------------------------------
  function openLodge(name = "Sendy Ski Lodge") {
    if (S.lodge) return;
    let g = cleanGear(gearNow() ?? {}) ?? cleanGear({});
    const start = JSON.stringify(g);
    let part = 0;
    const body = h("div.ski-lodge-body");
    const tabs = h("div.ski-tabs", { role: "tablist" });
    const rideRow = h("div.ski-chips.ski-ride", { role: "radiogroup", "aria-label": "Ride on" });
    const status = h("p.ski-status", { role: "status" });
    const card = h("div.ski-lodge", { role: "dialog", "aria-label": `${name}: your gear` }, h("header.ski-lodge-head", h("b", `🏔️ ${name}`), h("button.ski-x", { type: "button", "data-tip": "Close the lodge", "aria-label": "Close the lodge", onclick: () => close() }, "✕")), rideRow, tabs, body, status);
    const actions = h(
      "div.ski-actions",
      h("button.btn.ski-btn", { type: "button", "data-tip": "Pick a random set of gear", onclick: () => ((g = randomGear()), draw(), onPreview(g)) }, "🎲 Surprise me"),
      h("button.btn.ski-btn", { type: "button", "data-tip": "Undo your gear changes since opening", onclick: () => ((g = JSON.parse(start)), draw(), onPreview(g)) }, "↺ Undo"),
      h("button.btn.ski-btn.primary", { type: "button", "data-tip": "Save this gear and wear it", onclick: () => save() }, "💾 Save"),
    );
    card.append(actions);
    layer.append(card);
    meta.controls.hold("skiLodge");
    meta.cam.face(meta.player.yaw); // look at you from the front
    onPreview(g);
    function drawTabs() {
      // skis or a snowboard first: the parts follow it
      rideRow.replaceChildren(...GEAR.ride.map((r) => h("button.ski-opt", { type: "button", "data-tip": `Ride with ${GEAR_NAMES[r]}`, role: "radio", "aria-checked": String(g.ride === r), onclick: () => ((g = cleanGear({ ...g, ride: r })), (part = 0), onPreview(g), draw()) }, GEAR_NAMES[r])));
      tabs.replaceChildren(...partsOf(g).map((p, i) => h("button.ski-tab", { type: "button", "data-tip": `Edit your ${p.label}`, role: "tab", "aria-selected": String(i === part), onclick: () => ((part = i), draw()) }, p.label)));
    }
    function set(k, f, v) {
      g = cleanGear({ ...g, [k]: { ...g[k], [f]: v } });
      onPreview(g);
    }
    function draw() {
      drawTabs();
      const parts = partsOf(g);
      part = Math.min(part, parts.length - 1);
      const P = parts[part], spec = GEAR[P.k];
      body.replaceChildren(
        ...P.rows.map(([f, label]) => {
          const v = g[P.k][f];
          let ctl;
          if (Array.isArray(spec[f]) && typeof spec[f][0] === "string")
            ctl = h(
              "div.ski-chips",
              { role: "radiogroup", "aria-label": label },
              ...spec[f].map((opt) => h("button.ski-opt", { type: "button", "data-tip": `Choose ${GEAR_NAMES[opt] ?? opt}`, role: "radio", "aria-checked": String(opt === v), onclick: () => (set(P.k, f, opt), draw()) }, GEAR_NAMES[opt] ?? opt)),
            );
          else if (Array.isArray(spec[f])) {
            const [lo, hi] = spec[f], step = hi - lo > 5 ? 1 : 0.01;
            const out = h("output", String(v));
            const inp = h("input", { type: "range", min: lo, max: hi, step, value: v, "aria-label": label });
            inp.addEventListener("input", () => (set(P.k, f, Number(inp.value)), (out.textContent = String(g[P.k][f]))));
            ctl = h("div.ski-range", inp, out);
          } else {
            const inp = colorInput({ value: v, label }); // (the wheel and a hex field: colorpick.js)
            inp.addEventListener("input", () => set(P.k, f, inp.value));
            ctl = h("div.ski-colors", inp, ...SWATCHES.map((c) => h("button.ski-sw", { type: "button", "data-tip": `Use this color for ${label}`, style: `--c:${c}`, "aria-label": `${label} ${c}`, onclick: () => (set(P.k, f, c), (inp.value = c)) })));
          }
          return h("div.ski-row", h("span.ski-row-label", label), ctl);
        }),
      );
    }
    function randomGear() {
      const pick = (a) => a[Math.floor(Math.random() * a.length)];
      const col = () => pick(SWATCHES.slice(0, 7)) ?? "#c6f000";
      const rnd = ([lo, hi]) => lo + Math.random() * (hi - lo);
      const B = GEAR.board;
      return cleanGear({
        ride: g.ride,
        board: { style: pick(B.style), shape: pick(B.shape), pattern: pick(B.pattern), color: col(), color2: col(), len: Math.round(rnd(B.len)), width: Math.round(rnd(B.width)), bindings: pick(B.bindings), bindColor: col(), stance: g.board.stance },
        skis: { style: pick(GEAR.skis.style), pattern: pick(GEAR.skis.pattern), color: col(), color2: col(), len: Math.round(rnd(GEAR.skis.len)), width: Math.round(rnd(GEAR.skis.width)) },
        poles: { style: pick(GEAR.poles.style), color: col() },
        boots: { style: pick(GEAR.boots.style), color: col(), color2: col() },
        suit: { style: pick(GEAR.suit.style), fit: pick(GEAR.suit.fit), color: col(), color2: "#141a12", trim: col() },
        helmet: { style: pick(GEAR.helmet.style.slice(0, 5)), color: col(), color2: col(), size: 1 },
        goggles: { style: pick(GEAR.goggles.style.slice(0, 4)), frame: "#141a12", lens: col(), size: 1 },
      });
    }
    async function save() {
      status.textContent = "Saving…";
      try {
        const r = await onSave(g);
        status.textContent = r.saved ? "Saved: everyone on the mountain sees it." : "Saved in this browser (a guest's look stays here: sign in to show it to everyone).";
        Chip.play("skiTrick");
      } catch (e) {
        status.textContent = e?.message ? `Couldn't save: ${e.message}` : "Couldn't save just now.";
      }
    }
    function close() {
      card.remove();
      meta.controls.release("skiLodge");
      S.lodge = null;
      onClose();
      document.removeEventListener("keydown", esc, true);
    }
    const esc = (e) => e.key === "Escape" && (e.stopPropagation(), close());
    document.addEventListener("keydown", esc, true);
    S.lodge = { close };
    draw();
  }

  // --- the sheet: trails and lifts, the Send Cup, the day's tricks, how to ski -----------------------------------------------
  function openSheet(tab = "trails") {
    const body = h("div.ski-sheet");
    const p = Menu.panel({ id: "ski", title: "⛷️ Sendy Ski Mountains", body, wide: true });
    const go = (spot) => (p.close(), here() !== "world" && goRoute("world"), setTimeout(() => onGo(spot), 60));
    const tabs = [["trails", "🗺️ Ski areas"], ["gondolas", "🚡 Gondolas"], ["cup", "⏱ Send Cup"], ["tricks", "✨ Tricks"], ["how", "🎿 How to ski"]];
    const nav = h("div.ski-tabs", { role: "tablist" });
    const pane = h("div.ski-pane");
    const top = h(
      "div.ski-actions",
      h("button.btn.ski-btn.primary", { type: "button", "data-tip": "Take the sky gondola up to Send Summit", onclick: () => go("lodge") }, "🚡 Sky Gondola to Send Summit"),
      h("button.btn.ski-btn", { type: "button", "data-tip": "Open the lodge to change your gear", onclick: () => (p.close(), setTimeout(openLodge, 60)) }, "🎿 Gear up"),
      h("button.btn.ski-btn", { type: "button", "data-tip": "Go to the start of the Send Cup race", onclick: () => go("start") }, "⚑ Send Cup start"),
    );
    body.append(top, nav, pane);
    // (an empty board says so for its own span: "All time" never says "today")
    const board = (rows, fmtRow, empty = "Nobody yet today: be the first.") => (rows?.length ? h("ol.ski-board", ...rows.map((r, i) => h("li.ski-board-row", h("span.ski-rank", `${i + 1}`), h("span.ski-name", r.name), h("span.ski-val", fmtRow(r))))) : h("p.ski-empty", empty));
    const ever = "Nobody yet: be the first.";
    // (replaceChildren writes a null child as the text "null": a guest, with no runs of their own, got one)
    const fill = (...kids) => pane.replaceChildren(...kids.filter(Boolean));
    function show(t) {
      tab = t;
      nav.replaceChildren(...tabs.map(([k, l]) => h("button.ski-tab", { type: "button", "data-tip": `Show ${l.replace(/^\S+\s/, "")}`, role: "tab", "aria-selected": String(k === t), onclick: () => show(k) }, l)));
      const B = S.boards, me = S.me;
      if (t === "trails")
        pane.replaceChildren(
          h("p.ski-intro", "The ring of mountains round the world is the edge of it, and every mountain is real snow. Six ski areas stand on it, each with its own lifts: pick one and go, or take the Sky Gondola from Town Center. Every area's gondola kiosk takes you home."),
          ...areas.map((A) =>
            h(
              "section.ski-area",
              h("header.ski-area-head", h("span.ski-tname", h("b", A.name), h("small", A.blurb)), h("button.btn.ski-btn.primary", { type: "button", "data-tip": `Go to ${A.name}`, onclick: () => go(A.id), "aria-label": `Go to ${A.name}` }, "Go ▶")),
              h(
                "ul.ski-trails",
                ...A.trails.map((T) => {
                  const k = KINDS[T.kind];
                  return h("li.ski-trail", h("span.ski-mark", { style: `--k:${k.ui ?? k.color}` }, k.sign), h("span.ski-tname", h("b", T.name), h("small", k.label)), h("button.btn.ski-btn", { type: "button", "data-tip": `Go to the top of ${T.name}`, onclick: () => go(T.id), "aria-label": `Go to the top of ${T.name}` }, "Go ▶"));
                }),
                ...A.lifts.map((L) => h("li.ski-trail", h("span.ski-mark", { style: `--k:${L.color}` }, "🚡"), h("span.ski-tname", h("b", L.name), h("small", "the lift's top")), h("button.btn.ski-btn", { type: "button", "data-tip": `Go to the top of ${L.name}`, onclick: () => go(L.id), "aria-label": `Go to the top of ${L.name}` }, "Go ▶"))),
              ),
            ),
          ),
        );
      else if (t === "gondolas")
        pane.replaceChildren(
          h("p.ski-intro", `Six Sky Gondolas leave the ${town.port} ${town.where}, one to every ski area's Sky Dock, a cabin every few seconds. Sit back and ride over the town and the sea (Space hops to the end); the same line brings you back down from its dock.`),
          h(
            "ul.ski-trails",
            ...gondolas.map((g) => h("li.ski-trail", h("span.ski-mark", { style: `--k:${g.color}` }, "🚡"), h("span.ski-tname", h("b", g.name), h("small", `Sky Port → ${g.areaRef.name} · ${g.dockName}`)), h("button.btn.ski-btn", { type: "button", "data-tip": `Ride the ${g.name} to ${g.areaRef.name}`, onclick: () => go(`gondola:${g.id}`), "aria-label": `Ride the ${g.name} to ${g.areaRef.name}` }, "Ride ▶"))),
          ),
        );
      else if (t === "cup")
        fill(
          h("p.ski-intro", "Twenty gates down the Send Cup Slalom: pass between each gate's two poles. Your clock starts at the start wand and stops at the finish; a missed gate adds 2 s, more than ten is no time. Race the others: E at the start hut joins the next heat."),
          me?.best != null ? h("p.ski-me", `Your best: ${fmt(me.best)} · today: ${me.today != null ? fmt(me.today) : "–"} · ${me.runs} runs`) : null,
          h("div.ski-cols", h("div", h("h3.ski-h", "Today"), board(B?.slalom?.today, (r) => fmt(r.ms))), h("div", h("h3.ski-h", "All time"), board(B?.slalom?.all, (r) => fmt(r.ms), ever))),
        );
      else if (t === "tricks")
        fill(
          h("p.ski-intro", "Land it clean for full points: spins, flips, grabs, rails, big air and cliff drops. Combos multiply. A big one says Send It!"),
          me?.points ? h("p.ski-me", `Today: ${me.points.pts.toLocaleString("en-US")} points from ${me.points.tricks} tricks · best ${me.points.best} (${me.points.best_label})`) : null,
          h("div.ski-cols", h("div", h("h3.ski-h", "Today's points"), board(B?.tricks?.today, (r) => r.pts.toLocaleString("en-US"))), h("div", h("h3.ski-h", "Best tricks"), board(B?.tricks?.best, (r) => `${r.best} · ${r.label}`, ever))),
        );
      else pane.replaceChildren(h("dl.ski-how", ...HOWTO.flatMap(([k, v]) => [h("dt", k), h("dd", v)])));
    }
    show(tab);
  }

  return {
    flash,
    trick,
    points,
    readout,
    riding,
    run,
    result,
    heat,
    tick,
    arrive,
    openLodge,
    openSheet,
    help: () => flash("⛷️ Skis on! A/D carve · W tuck · S brake · Space hop (×3 to fly) · in the air: spin, flip, hold C to grab"),
    setBoards: (b) => (S.boards = b),
    setMe: (me) => (S.me = me),
    shift,
    get heatGo() {
      return S.heatGo;
    },
    dispose() {
      S.lodge?.close();
      for (const el of [read, pop, runEl, heatEl, count, skip]) el.remove();
      layer.classList.remove("ski-on");
    },
  };
}
