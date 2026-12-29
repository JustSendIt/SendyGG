// The Send Sky Circuit's HUD and sheet (UNIVERSE.md §4 "The Send Sky Circuit"): the dash while you drive (speed, gear,
// the revs, the slide), the lap clock (this lap, the last, your best, the sector against your best, the race's lap and
// place), a race's card (open, the grid, results), the five start lights and GO, the pops (a best, a lap thrown out);
// and the Menu's sheet: 🔧 Pit Stop (the car, its paint and finish, wheels, body kit, wing, aero, neon, tint, livery and
// race number, exhaust flames, on a live 3D turntable; Drive it), 🏆 Fastest laps (all time, this week, today, per
// car, yours), 🏁 Race, 🎮 How to drive. CSS: css/meta-circuit.css.
import { h } from "../../ui.js";
import { holdFocus, trapFocus } from "../../engine/focus.js";
import { Menu } from "../menu.js";
import { Chip } from "../sounds.js";
import "./chips.js"; // (the Sky Circuit's sounds)
import { CARS, GLOWS, MODS, PAINTS, RIM_COLORS, carById, cleanCar } from "./cars.js";
import { NPC_LEVELS, NPC_LEVEL_IDS, NPC_MAX } from "./npc.js";
import { colorInput } from "../../colorpick.js";
import { sizeOf } from "../../onpage.js";

export const fmt = (ms) => {
  if (ms == null || !Number.isFinite(ms)) return "–";
  const s = Math.max(0, ms) / 1000;
  return `${Math.floor(s / 60)}:${(s % 60).toFixed(2).padStart(5, "0")}`;
};

export const HOWTO = [
  ["On the track", "Step onto the deck anywhere and you're in a car where you stand (the one you last chose in the garage, or the Send Nightfall V12). E gets out; you walk until you step off the deck. F is what's here from the car: the start line's Race and Go, the pit lane's Pit stop (never out of it)."],
  ["Keyboard", "W (↑) throttle · S (↓) brake, held at a stop it reverses · A / D (← →) steer · Space handbrake (a drift: flick it in, catch it on the throttle) · W W (fast) nitro: 3 s of rocket · C back on the track · E gets out · F at the start line races (then Go) · Q uses your item"],
  ["Touch", "the stick steers, pushes the throttle and pulls the brake · ⤒ handbrake · ⚡ nitro · E gets out · F (it shows at the start line) races, then Go"],
  ["Gamepad", "left stick steers, up throttle, down brake · A handbrake · RB nitro · B back on the track · X gets out"],
  ["Laps", "Cross the start line on the main straight and you're timed: every one of the 16 arches in order, back to the line. Off the track, a warp, out of the car or a cut and that lap doesn't count. A Send ID's laps go on the board (the server times them from your moves); a guest's best stays in this browser."],
  ["Races", "Drive up to the start line on the main straight and press F: you take a box on the grid (up to 8 cars). Press F again (or Go) when you're ready; when everyone on the grid has, 3, 2, 1, Send It! Three laps, the first home wins (the rest have a minute to finish). Leaving your box in the count is a jump start (+5 s); driving off the grid before it takes you out. Nobody else about? Race the NPCs: 1–7 drivers, easy, normal or hard (their laps never go on the board; someone who drives up before the start takes one's place)."],
  ["Boost pads & crates", "Chevron pads on the straights push you past your top speed for a moment. Drive through a Send crate for an item, then Q (or tap it) to use it: 🚀 Send Rocket finds the car ahead and spins it out · 🫧 Neon Slick is dropped behind you, and slides whoever drives through · ⚡ Shock Pulse shakes every car within 30 m · 🧪 Nitro Can is a burst of speed · 🛡️ Bubble Shield takes the next hit."],
];

/** How quick each car is off the line, worked out once (physics.js on a flat road): { kmh100, kmh200, top }. */
export function carNumbers(S, { createCar, stepCar, speeds }) {
  const flat = { half: 1e6, apron: { side: 1, s0: -1, s1: -1, gap: [-1, -1], depth: 0 }, deckAt(x, z, hint, o) { Object.assign(o, { i: 0, on: "deck", y: 0, s: z, off: -x, bank: 0, grade: 0, yaw: 0, fx: 0, fz: 1, rx: -1, rz: 0 }); return o; } };
  const c = createCar(S, {});
  let t100 = 0;
  for (let t = 0; t < 8 && !t100; t += 1 / 60) {
    stepCar(c, 1 / 60, { thr: 1 }, flat);
    if (speeds(c).kmh >= 100) t100 = t;
  }
  return { t100, top: S.top, hp: Math.round(S.P / 745.7), kw: Math.round(S.P / 1000), kg: S.m, drive: S.drive === 1 ? "rear-wheel drive" : `all-wheel drive (${Math.round(S.drive * 100)}% rear)` };
}

/**
 * @param o.onDrive(id, paint)  pick a car: into it at the garage's exit (or swap the one you drive)
 * @param o.onRace()            open or join a race
 * @param o.board()             → Promise of GET /api/rh/meta/circuit's body (or null)
 * @param o.local()             a guest's own best laps here { best, cars }
 * @param o.numbers(S)          a car's numbers (carNumbers)
 * @param o.current()           { id, paint } of the car you drive (or last drove)
 */
export function createCircuitHud({ meta, layer, onDrive, onRace, board, local, numbers, current, config = () => null, onGetOut = () => {}, onGo = () => {}, onLeave = () => {}, onNpcs = () => {} }) {
  const dash = h("div.cir-dash", { "aria-hidden": "true" });
  const spd = h("b.cir-spd", "0"), unit = h("span.cir-unit", "km/h"), gear = h("span.cir-gear", "1"), revs = h("i.cir-revs"), slide = h("span.cir-slide", "");
  const dlap = h("div.cir-dlap"); // (on a phone the lap clock rides in the dash: the top is the minimap's)
  dash.append(h("div.cir-spdrow", {}, spd, unit, gear), h("div.cir-revbar", {}, revs), slide, dlap);
  const lapEl = h("div.cir-lap", { "aria-live": "off" });
  const raceEl = h("div.cir-race", { "aria-live": "polite" });
  const lights = h("div.cir-lights", { "aria-hidden": "true" }, ...[0, 1, 2, 3, 4].map(() => h("i")));
  const goEl = h("div.cir-go", { "aria-hidden": "true" }, "GO!");
  const pop = h("div.cir-pop", { role: "status", "aria-live": "polite" });
  const countEl = h("div.cir-count", { "aria-live": "assertive" });
  const npcEl = h("div.cir-race.cir-npc", { role: "dialog", "aria-label": "Race the NPCs" });
  layer.append(dash, lapEl, raceEl, npcEl, lights, goEl, pop, countEl);
  const S = { dashKey: "", lapKey: "", popT: 0, goT: 0, lights: -1, raceKey: "" };

  function flash(text, kind = "good", ms = 2600) {
    pop.className = `cir-pop on ${kind}`;
    pop.textContent = text;
    S.popT = performance.now() + ms;
  }
  /** The dash: { kmh, gear, rpm 0..1, slide (deg), boost } while you drive; null hides it. */
  function drive(d) {
    if (!d) {
      if (S.dashKey) (S.dashKey = ""), dash.classList.remove("on");
      return;
    }
    const k = `${Math.round(d.kmh)}|${d.gear}|${Math.round(d.rpm * 40)}|${Math.round(d.slide / 5)}`;
    if (k === S.dashKey) return;
    S.dashKey = k;
    dash.classList.add("on");
    spd.textContent = String(Math.round(d.kmh));
    gear.textContent = d.gear < 0 ? "R" : String(d.gear);
    revs.style.width = `${Math.round(Math.min(1, d.rpm) * 100)}%`;
    dash.classList.toggle("redline", d.rpm > 0.93);
    slide.textContent = d.slide > 12 ? `↯ ${Math.round(d.slide)}°` : "";
  }
  /** The lap clock: { ms (this lap, or null before the line), last, best, sector delta, lap n/of, pos/of } or null. */
  function lap(l) {
    if (!l) {
      if (S.lapKey) (S.lapKey = ""), lapEl.classList.remove("on"), dlap.replaceChildren();
      return;
    }
    const parts = [];
    if (l.lap) parts.push(h("b", `Lap ${Math.min(l.lap, l.of)}/${l.of}`));
    if (l.pos) parts.push(h("b.cir-pos", `P${l.pos}/${l.cars}`));
    parts.push(h("span.cir-now", l.ms == null ? "⏱ cross the line" : `⏱ ${fmt(l.ms)}`));
    if (l.delta != null) parts.push(h(`span.cir-delta.${l.delta <= 0 ? "up" : "down"}`, `${l.delta <= 0 ? "−" : "+"}${(Math.abs(l.delta) / 1000).toFixed(2)}`));
    if (l.last) parts.push(h("span", `last ${fmt(l.last)}`));
    if (l.best) parts.push(h("span", `best ${fmt(l.best)}`));
    const k = `${l.lap}|${l.pos}|${l.ms == null ? "-" : Math.floor(l.ms / 100)}|${l.delta == null ? "" : Math.round(l.delta / 10)}|${l.last}|${l.best}`;
    if (k === S.lapKey) return;
    S.lapKey = k;
    lapEl.replaceChildren(...parts);
    lapEl.classList.add("on");
    dlap.replaceChildren(...[l.lap ? h("b", `L${Math.min(l.lap, l.of)}/${l.of}`) : null, l.pos ? h("b.cir-pos", `P${l.pos}`) : null, h("span", l.ms == null ? "⏱ –" : `⏱ ${fmt(l.ms)}`), l.best ? h("span.cir-dim", `best ${fmt(l.best)}`) : null].filter(Boolean));
  }
  /** A race's card (the server's circuitRace), yours or the instance's; null hides it. */
  function race(m, mineId) {
    if (!m || (m.state === "done" && performance.now() > (S.doneUntil ?? 0) && S.raceN === m.n)) {
      if (S.raceKey) (S.raceKey = ""), raceEl.classList.remove("on");
      return;
    }
    const left = m.left;
    const me = m.racers.find((r) => r.id === mineId), mine = Boolean(me);
    const who = (r) => (r.npc ? `🤖 ${r.name}` : r.name), vs = m.vsNpcs ? ` · vs NPCs (${NPC_LEVELS[m.level]?.name ?? "Normal"})` : "";
    let body;
    if (m.state === "grid") {
      const ready = m.racers.filter((r) => r.go).length;
      body = [
        h("b", `🏁 On the grid · ${ready}/${m.racers.length} ready${vs}`),
        h("span", m.racers.map((r) => `${r.go ? "✓ " : ""}${who(r)}`).join(" · ")),
        mine
          ? me.go
            ? h("span.cir-dim", `Waiting for everyone to hit Go${left != null ? ` · ${left} s` : ""}`)
            : h("div.cir-go-row", {}, h("button.cir-btn.big", { type: "button", "data-tip": "Start the race now (F)", onclick: () => onGo() }, "Go! (F)"), m.offer ? h("button.cir-btn", { type: "button", "data-tip": "Race against NPC drivers", onclick: () => onNpcs() }, m.vsNpcs ? "🤖 NPCs…" : "🤖 Race the NPCs") : null, h("button.cir-btn.ghost", { type: "button", "data-tip": "Leave this race", onclick: () => onLeave() }, "Leave race"))
          : h("span.cir-dim", `Drive up to the start line and press F to take a box${left != null ? ` · ${left} s` : ""}`),
        mine && m.offer && !m.vsNpcs && !me.go ? h("span.cir-dim", "Nobody's joined yet: race the NPCs, or keep waiting") : null,
      ].filter(Boolean);
    } else if (m.state === "count") body = [h("b", `🏁 3, 2, 1…${vs}`), h("span.cir-dim", "Send It on the count")];
    else if (m.state === "go") body = [h("b", `🏁 ${m.laps} laps${vs}${m.winner != null ? ` · 🏆 ${who(m.racers.find((r) => r.id === m.winner) ?? { name: "" })}` : ""}`), h("span", m.racers.map((r) => `${who(r)}${r.result ? (r.result.dnf ? " ✗" : " 🏁") : ` ${Math.min(m.laps, r.laps + 1)}/${m.laps}`}`).join(" · "))];
    else {
      const rows = m.results ?? [];
      body = [h("b", `🏁 Results${vs}`), ...rows.slice(0, 8).map((r, i) => h("span", `${i + 1}. ${who(r)} ${r.ms != null ? `${r.est ? "~" : ""}${fmt(r.ms)}` : `(${r.dnf})`}${r.best ? ` · best ${fmt(r.best)}` : ""}${r.jump ? " · jump start +5 s" : ""}`))];
      if (m.vsNpcs) body.push(h("span.cir-dim", "A race against NPCs: your laps count on the board as ever, theirs never do (~ an NPC placed by its pace)"));
      if (S.raceN !== m.n) (S.raceN = m.n), (S.doneUntil = performance.now() + 12000);
    }
    const k = JSON.stringify([m.n, m.state, left, m.winner, m.offer, m.racers.map((r) => [r.id, r.laps, r.go, r.result?.ms, r.result?.dnf])]);
    if (k === S.raceKey) return;
    S.raceKey = k;
    raceEl.replaceChildren(...body);
    raceEl.classList.add("on");
  }
  /**
   * The NPC racers' pick (how many, how hard): { n, level, onStart(n, level), onClose(), people() (others about: a grid
   * for them too) } or null hides it. Enter starts, Esc closes.
   */
  let npcFree = null;
  function npcPick(o) {
    if (!o) {
      if (S.npc) (S.npc = null), npcEl.classList.remove("on"), raceEl.classList.remove("under"), npcFree?.(), (npcFree = null);
      return;
    }
    if (S.npc) return;
    S.npc = { ...o };
    const draw = () => {
      const P = S.npc;
      if (!P) return;
      const chips = (vals, cur, label, set) => h("div.cir-chips", { role: "radiogroup", "aria-label": label }, ...vals.map(([v, t]) => h("button.cir-chip", { type: "button", "data-tip": `${label}: ${t}`, role: "radio", "aria-checked": String(v === cur), onclick: () => (set(v), draw()) }, t)));
      const back = holdFocus(npcEl); // (a chip pressed redraws the card: the keyboard stays on it)
      npcEl.replaceChildren(
        h("b", "🤖 Race the NPCs"),
        h("span.cir-dim", "Nobody else is here to race: line up against NPC drivers in Send cars. Their laps never go on the board."),
        h("div.cir-opt", {}, h("span.cir-opt-l", "Drivers"), chips(Array.from({ length: NPC_MAX }, (_, i) => [i + 1, String(i + 1)]), P.n, "How many NPC drivers", (v) => (P.n = v))),
        h("div.cir-opt", {}, h("span.cir-opt-l", "Level"), chips(NPC_LEVEL_IDS.map((id) => [id, NPC_LEVELS[id].name]), P.level, "How hard they drive", (v) => (P.level = v))),
        h("div.cir-go-row", {}, h("button.cir-btn.big", { type: "button", "data-tip": "Line up on the grid for the race (Enter)", onclick: start }, "🏁 Line up (Enter)"), P.onGrid ? h("button.cir-btn", { type: "button", "data-tip": "Line up and wait for other people to join", onclick: () => (npcPick(null), P.onGrid()) }, "Wait for people") : null, h("button.cir-btn.ghost", { type: "button", "data-tip": "Close this without racing (Esc)", onclick: close }, "Not now")),
        h("span.cir-dim", "Then Go (F) on the grid: 3, 2, 1, Send It. Someone who drives up before the start takes an NPC's place."),
      );
      back();
    };
    const start = () => {
      const P = S.npc;
      if (!P) return;
      npcPick(null);
      P.onStart(P.n, P.level);
    };
    const close = () => {
      const P = S.npc;
      npcPick(null);
      P?.onClose?.();
    };
    S.npc.keys = (e) => {
      if (!S.npc || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target?.tagName ?? "")) return;
      if (e.key === "Enter") e.preventDefault(), start();
      else if (e.key === "Escape") close();
    };
    draw();
    npcEl.classList.add("on");
    raceEl.classList.add("under");
    // a window beside the drive (engine/focus.js, not modal: the car keeps its keys): focus on the card itself, so a
    // handbrake held presses nothing; Tab is its first chip, Enter lines up, focus goes back on close
    npcFree = trapFocus(npcEl, { modal: false, initial: npcEl, onEscape: close });
  }
  addEventListener("keydown", (e) => S.npc?.keys?.(e));
  /** The lights: n red (0–5), or `go` (GO! flashes), or -1 (none). */
  function startLights(n, go = false) {
    if (go) {
      if (S.lights !== 6) (S.lights = 6), (S.goT = performance.now() + 1400), Chip.play("cirGo"), goEl.classList.add("on");
      lights.classList.remove("on");
      return;
    }
    if (n === S.lights) return;
    if (n > S.lights && n > 0) Chip.play("cirLight");
    S.lights = n;
    lights.classList.toggle("on", n >= 0);
    [...lights.children].forEach((b, i) => b.classList.toggle("lit", i < n));
  }
  /** The count: "3", "2", "1", then "Send It!" (send: true); null hides it. */
  function count(text, send = false) {
    if (text === S.count) return;
    S.count = text;
    countEl.classList.remove("on");
    if (!text) return;
    void countEl.offsetWidth; // (the pop again for each number)
    countEl.textContent = text;
    countEl.classList.toggle("send", send);
    countEl.classList.add("on");
    Chip.play(send ? "cirGo" : "cirLight");
  }
  function tick() {
    const now = performance.now();
    if (S.popT && now > S.popT) (S.popT = 0), pop.classList.remove("on");
    if (S.goT && now > S.goT) (S.goT = 0), goEl.classList.remove("on");
  }

  // --- the sheet -------------------------------------------------------------------------------------------------
  let sheet = null;
  async function openSheet(tab = "cars", focus = null) {
    const tabs = [["cars", "🔧 Pit Stop"], ["board", "🏆 Fastest laps"], ["race", "🏁 Race"], ["how", "🎮 How to drive"]];
    const body = h("div.cir-sheet");
    const bar = h("div.cir-tabs", { role: "tablist" });
    const pane = h("div.cir-pane");
    const show = async (t) => {
      for (const b of bar.children) b.setAttribute("aria-selected", String(b.dataset.t === t));
      pane.replaceChildren(h("p.cir-dim", "…"));
      pane.replaceChildren(...(await render(t)));
    };
    for (const [t, label] of tabs) bar.append(h("button.cir-tab", { type: "button", "data-tip": `Show the ${label.replace(/^\S+\s/, "")} tab`, role: "tab", "data-t": t, onclick: () => show(t) }, label));
    body.append(h("p.cir-intro", "A neon track all the way round the world, out over the sea. Seventeen Send cars to build up at the Pit Stop, a fastest-lap board, races of up to eight. Step onto the track and drive."), bar, pane);
    sheet = Menu.panel({ id: "circuit", title: "🏁 Send Sky Circuit", body, wide: true, onClose: () => ((sheet = null), preview?.dispose(), (preview = null)) });
    pitFocus = focus;
    await show(tab);
  }
  async function render(t) {
    if (t === "how") return [h("dl.cir-how", {}, ...HOWTO.flatMap(([k, v]) => [h("dt", k), h("dd", v)]))];
    if (t === "race")
      return [
        h("p", "Races are for Send IDs (the server times them). Drive up to the start line on the main straight and press F to take a box on the grid; when everyone in a box has hit Go: 3, 2, 1, Send It! Nobody else about: F there races the NPCs (1–7, easy to hard). E is always out of the car."),
        h("button.cir-btn.big", { type: "button", "data-tip": "Take a car and go to the start line", onclick: () => (Menu.close?.(), sheet?.close(), onRace()) }, "🏁 Take a box (at the start line)"),
        h("p.cir-dim", "3 laps · up to 8 cars · first home wins · boost pads and Send crates on the track (Q uses your item) · a jump start adds 5 s · a lap that leaves the track is a DNF"),
      ];
    if (t === "board") {
      const b = await board().catch(() => null), mine = local();
      const rows = (list) => (list?.length ? h("ol.cir-board", {}, ...list.map((r) => h("li", {}, h("span", r.name), h("span.cir-dim", carById(r.car)?.name ?? ""), h("b", fmt(r.ms))))) : h("p.cir-dim", "No laps yet: be the first."));
      const out = [h("h4", "All time"), rows(b?.all), h("h4", "This week (from Monday, UTC)"), rows(b?.week), h("h4", "Today (UTC)"), rows(b?.today)];
      const me = b?.me;
      out.push(h("h4", "Yours"), h("p", me ? `Best ${fmt(me.best)}${me.rank ? ` · #${me.rank} all time` : ""} · ${me.laps} laps · today ${fmt(me.today)}` : mine.best ? `Best ${fmt(mine.best)} (a guest's, kept in this browser: sign in to go on the board)` : "Drive a lap: your best shows here."));
      for (const c of CARS) {
        const list = b?.cars?.[c.id];
        if (list?.length) out.push(h("h4", c.name), rows(list));
      }
      return out;
    }
    return pitStop();
  }

  // --- the Pit Stop: choose the car, paint it, kit it out, on a turntable -----------------------------------------------
  let preview = null, pitFocus = null;
  function pitStop() {
    preview?.dispose();
    const cur = current();
    const startId = pitFocus ?? cur?.id ?? CARS[0].id;
    let sel = cleanCar(cur?.id === startId ? cur : config(startId) ?? { id: startId });
    const view = h("div.cir-pit-view"), canvas = h("canvas.cir-pit-canvas"), plate = h("div.cir-pit-name"), opts = h("div.cir-pit-opts");
    view.append(canvas, plate);
    preview = turntable(canvas);
    const set = (k, v) => ((sel = cleanCar({ ...sel, mods: { ...sel.mods, [k]: v } })), draw());
    const chips = (label, list, value, on) =>
      h("div.cir-opt", {}, h("span.cir-opt-l", label), h("div.cir-chips", { role: "radiogroup", "aria-label": label }, ...list.map((name, i) => h("button.cir-chip", { type: "button", "data-tip": `${label}: ${name}`, role: "radio", "aria-checked": String(i === value), onclick: () => on(i) }, name))));
    const swatches = (label, colors, value, on, names = []) =>
      h("div.cir-opt", {}, h("span.cir-opt-l", label), h("div.cir-paints", { role: "radiogroup", "aria-label": label }, ...colors.map((c, i) => h(c ? "button.cir-paint" : "button.cir-paint.cir-off", { type: "button", role: "radio", "aria-checked": String(i === value), title: names[i] ?? "", "aria-label": names[i] ?? label, style: `--c:${c ?? "transparent"}`, onclick: () => on(i) }))));
    // your own paint: any colour by the wheel or a hex code (colorpick.js), shown on the turntable as you pick it
    function ownPaint() {
      const pick = colorInput({ value: typeof sel.paint === "string" ? sel.paint : PAINTS[sel.paint]?.c ?? "#9ee81f", label: "Your own paint", tip: "Any color: the wheel or a hex code (#RGB or #RRGGBB)" });
      pick.addEventListener("input", () => ((sel = cleanCar({ ...sel, paint: pick.value })), preview.show(sel.id, sel.paint, sel.mods)));
      return h("div.cir-opt", {}, h("span.cir-opt-l", "Your own"), pick);
    }
    function draw() {
      const c = carById(sel.id), n = numbers(c), md = sel.mods;
      preview.show(sel.id, sel.paint, md);
      plate.replaceChildren(h("b", c.name), h("span.cir-cls", c.cls), h("span.cir-dim", `${n.hp} hp · ${n.kg.toLocaleString("en-US")} kg · 0–100 ${n.t100.toFixed(1)} s · ${c.top} km/h · ${n.drive}`));
      const mine = cur?.id === sel.id;
      opts.replaceChildren(
        h("div.cir-opt", {}, h("span.cir-opt-l", "Car"), h("div.cir-carpick", {}, ...CARS.map((k) => h("button.cir-chip", { type: "button", "data-tip": `Pick the ${k.name}`, "aria-pressed": String(k.id === sel.id), style: `--k:${k.accent}`, onclick: () => ((sel = cleanCar(config(k.id) ?? { id: k.id })), draw()) }, k.name.replace(/^Send /, ""))))),
        swatches("Paint", PAINTS.map((p) => p.c), sel.paint, (i) => ((sel = cleanCar({ ...sel, paint: i })), draw()), PAINTS.map((p) => p.name)),
        ownPaint(),
        chips("Finish", MODS.finish, md.finish, (i) => set("finish", i)),
        chips("Wheels", MODS.wheels, md.wheels, (i) => set("wheels", i)),
        swatches("Rims", RIM_COLORS.map((x) => x ?? c.accent), md.rimColor, (i) => set("rimColor", i), MODS.rimColor),
        chips("Body kit", MODS.kit, md.kit, (i) => set("kit", i)),
        chips("Wing", MODS.wing, md.wing, (i) => set("wing", i)),
        h("div.cir-opt", {}, h("span.cir-opt-l", "Extras"), h("div.cir-chips", {}, ...[["canards", "Canards"], ["scoop", "Scoop"], ["flames", "Exhaust flames"]].map(([k, name]) => h("button.cir-chip", { type: "button", "data-tip": `Turn ${name.toLowerCase()} on or off`, "aria-pressed": String(Boolean(md[k])), onclick: () => set(k, md[k] ? 0 : 1) }, name)))),
        swatches("Underglow", GLOWS, md.glow, (i) => set("glow", i), MODS.glow),
        chips("Windows", MODS.tint, md.tint, (i) => set("tint", i)),
        chips("Livery", MODS.livery, md.livery, (i) => set("livery", i)),
        h("div.cir-opt", {}, h("span.cir-opt-l", "Race number"), h("div.cir-chips", {}, h("button.cir-chip", { type: "button", "data-tip": "Lower your race number", onclick: () => set("number", (md.number + 99) % 100) }, "−"), h("b.cir-num", String(md.number).padStart(2, "0")), h("button.cir-chip", { type: "button", "data-tip": "Raise your race number", onclick: () => set("number", (md.number + 1) % 100) }, "+"))),
        h("div.cir-pit-go", {}, h("button.cir-btn.big", { type: "button", "data-tip": "Get in and drive this car", onclick: () => (sheet?.close(), onDrive(sel.id, sel.paint, sel.mods)) }, mine && cur.driving ? "Done: drive it" : "🏎️ Drive it"), h("button.cir-btn.ghost", { type: "button", "data-tip": "Remove all upgrades from this car", onclick: () => ((sel = cleanCar({ id: sel.id, paint: sel.paint })), draw()) }, "Factory kit"), mine && cur.driving ? h("button.cir-btn.ghost", { type: "button", "data-tip": "Get out of the car (E)", onclick: () => (sheet?.close(), onGetOut()) }, "Get out") : null),
      );
    }
    draw();
    return [h("div.cir-pit", {}, view, opts)];
  }

  return { drive, lap, race, npcPick, startLights, count, flash, tick, openSheet, get open() { return Boolean(sheet); }, get picking() { return Boolean(S.npc); } };
}

/** A live turntable of a car in the Pit Stop: its own small renderer on the sheet's canvas, stopped when it closes. */
function turntable(canvas) {
  let r = null, scene, camera, car = null, raf = 0, key = "", alive = true, mod = null;
  const ready = Promise.all([import("three"), import("./model.js")]).then(([THREE, M]) => {
    if (!alive) return;
    mod = M;
    r = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    r.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    r.toneMapping = THREE.NeutralToneMapping;
    scene = new THREE.Scene();
    scene.add(new THREE.HemisphereLight("#f4f0ff", "#1d2719", 1.6));
    const sun = new THREE.DirectionalLight("#ffffff", 2.6);
    sun.position.set(4, 6, 5);
    const rim = new THREE.DirectionalLight("#d8ffb0", 1.4);
    rim.position.set(-5, 2, -4);
    scene.add(sun, rim);
    const floor = new THREE.Mesh(new THREE.CircleGeometry(3.6, 48).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: "#1a1230", roughness: 0.4, metalness: 0.3 }));
    const ring = new THREE.Mesh(new THREE.TorusGeometry(3.6, 0.03, 6, 64).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: new THREE.Color("#00e5ff").multiplyScalar(2) }));
    scene.add(floor, ring);
    camera = new THREE.PerspectiveCamera(30, 2, 0.1, 50);
    camera.position.set(5.4, 2.1, 6.4);
    camera.lookAt(0, 0.45, 0);
    let last = performance.now();
    const loop = (now) => {
      if (!alive) return;
      raf = requestAnimationFrame(loop);
      const { w, h } = sizeOf(canvas);
      if (w && h && (canvas.width !== Math.floor(w * r.getPixelRatio()) || canvas.height !== Math.floor(h * r.getPixelRatio()))) {
        r.setSize(w, h, false);
        camera.aspect = w / h;
        const back = camera.aspect < 1.4 ? 1.45 : 1; // (a narrow screen: further back, the whole car in)
        camera.position.set(5.4 * back, 2.1 * back, 6.4 * back);
        camera.lookAt(0, 0.45, 0);
        camera.updateProjectionMatrix();
      }
      if (car && !document.documentElement.classList.contains("motion-off")) car.rotation.y += Math.min(0.05, (now - last) / 1000) * 0.45;
      last = now;
      r.render(scene, camera);
    };
    raf = requestAnimationFrame(loop);
  });
  return {
    show(id, paint, mods) {
      const k = JSON.stringify([id, paint, mods]);
      if (k === key) return;
      key = k;
      ready.then(() => {
        if (!alive || key !== k) return;
        const yaw = car?.rotation.y ?? 0.7;
        if (car) scene.remove(car);
        car = mod.carModel(id, paint, mods);
        car.rotation.y = yaw;
        const b = car.userData.beam;
        if (b) b.visible = false;
        scene.add(car);
      });
    },
    dispose() {
      alive = false;
      cancelAnimationFrame(raf);
      r?.dispose();
    },
  };
}
