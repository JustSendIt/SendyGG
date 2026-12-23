// playtest.mjs steps for the button audit (meta/bindings.js): as a guest in the 3D world, walks every mode the page can
// reach (on foot, by a door, flying, swimming, each ride, skis, a surfboard, a car, the wall, the Menu, a sheet, a
// conversation), and in each one reads every visible control's box: two controls whose boxes overlap, a control another
// one covers, and a control over the HUD's readouts (the prompt, the speed, the minimap) all fail. It also reads what E
// does on a ride (it must be the ride's own way off, never something nearby) and screenshots each mode.
//
//   node game/tools/playtest.mjs --url http://127.0.0.1:PORT/world --script game/tools/buttons-steps.js --shots DIR
//                                --width 1280 --height 800   (and 390 844, and --phone for 844×390)
//
// Returns { size, modes: [{ mode, ok, overlaps, covered, overHud, prompt, ... }], bad } ; bad lists every failure.
// ?only=climb,dive in --url: just those modes (a quick look at one)
const ONLY = new URLSearchParams(location.search).get("only")?.split(",") ?? null;
// (a land is a page of its own: run this again there with --then /citadel --then-script game/tools/buttons-steps.js)
const LAND = location.pathname !== "/world" && location.pathname !== "/";
const guest = () => [...document.querySelectorAll("button,a")].find((b) => /Explore as a guest/.test(b.textContent));
await until(() => guest() || window.meta?.player, 30000);
if (!window.meta?.player) guest()?.click(), await sleep(3000);
if (!LAND && location.pathname !== "/world") (await import("/js/nav.js")).go("world");
const ready = await until(() => window.meta && window.meta.player && (LAND || window.meta.skiReady), 120000);
if (!ready) return { noWorld: true, path: location.pathname };
if (!LAND) await window.meta.skiReady, await window.meta.circuitReady;
await sleep(2500);
const skipDialogues = async () => {
  for (let i = 0; i < 8; i++) {
    const b = [...document.querySelectorAll(".dlg button, button")].find((x) => /^\s*Skip\s*$/.test(x.textContent) && x.offsetParent);
    if (!b) break;
    b.click();
    await sleep(400);
  }
};
await skipDialogues();
const W = window.meta, PL = W.player, out = { size: `${innerWidth}×${innerHeight}`, modes: [], bad: [] };
const frames = (n) => new Promise((r) => { let k = 0; const f = () => (++k >= n ? r() : requestAnimationFrame(f)); requestAnimationFrame(f); });
const key = (code, type = "keydown") => dispatchEvent(new KeyboardEvent(type, { code, key: code, bubbles: true }));
const tapKey = async (code) => (key(code), await frames(3), key(code, "keyup"), await frames(2));
// a mode's own keys must reach its own handler (a listener on the window, after the world's controls): the ones the
// world's controls swallow instead
function lost(codes) {
  const got = new Set(), hear = (e) => got.add(e.code);
  addEventListener("keydown", hear);
  for (const code of codes) {
    document.body.dispatchEvent(new KeyboardEvent("keydown", { code, key: code, bubbles: true, cancelable: true }));
    document.body.dispatchEvent(new KeyboardEvent("keyup", { code, key: code, bubbles: true, cancelable: true }));
  }
  removeEventListener("keydown", hear);
  return codes.filter((c) => !got.has(c));
}

// --- the boxes ------------------------------------------------------------------------------------------------------
// a control: anything you press. The HUD's readouts: what a control must never sit over.
const CONTROL = "button, a[href], [role=button], input:not([type=hidden]), select, textarea, summary";
const READOUT = ".meta-prompt, .meta-minimap, .cir-speed, .cir-dash, .ski-speed, .peak-meter, .meta-air";
// a layer over the world (the Menu, a sheet, a conversation): what's under it is out of play while it's up
const LAYER = ".meta-menu.open, .meta-sheet.open, .sheet.open, .dlg.open, .meta-talk.open, .modal, [role=dialog]";
// on purpose, one inside the other: the minimap's zoom buttons sit on its left edge (its own press skips them: hud3d.js)
const INSET = [[".meta-minimap", ".meta-minimap-zoom-btn"]];
const inset = (a, b) => INSET.some(([x, y]) => (a.matches(x) && b.matches(y)) || (a.matches(y) && b.matches(x)));
const label = (el) => {
  const c = typeof el.className === "string" ? el.className.trim().split(/\s+/).slice(0, 2).join(".") : "";
  const t = (el.getAttribute("aria-label") || el.textContent || "").trim().replace(/\s+/g, " ").slice(0, 24);
  return `${el.tagName.toLowerCase()}${c ? `.${c}` : ""}${t ? ` "${t}"` : ""}`;
};
// the part of el on screen: its box cut by every ancestor that clips (a scrolling sheet, a hidden overflow) and the window
function shown(el) {
  const cs = getComputedStyle(el);
  if (cs.visibility !== "visible" || cs.display === "none") return null;
  let r = el.getBoundingClientRect();
  if (r.width < 4 || r.height < 4) return null;
  let o = 1;
  let box = { l: r.left, t: r.top, r: r.right, b: r.bottom };
  for (let a = el; a && a !== document.documentElement; a = a.parentElement) {
    const s = getComputedStyle(a);
    o *= Number(s.opacity);
    if (a !== el && /(hidden|auto|scroll|clip)/.test(s.overflow + s.overflowX + s.overflowY)) {
      const q = a.getBoundingClientRect();
      box = { l: Math.max(box.l, q.left), t: Math.max(box.t, q.top), r: Math.min(box.r, q.right), b: Math.min(box.b, q.bottom) };
    }
  }
  if (o < 0.08) return null;
  box = { l: Math.max(box.l, 0), t: Math.max(box.t, 0), r: Math.min(box.r, innerWidth), b: Math.min(box.b, innerHeight) };
  return box.r - box.l >= 4 && box.b - box.t >= 4 ? box : null;
}
const meet = (a, b) => {
  const w = Math.min(a.r, b.r) - Math.max(a.l, b.l), h = Math.min(a.b, b.b) - Math.max(a.t, b.t);
  return w > 2 && h > 2 ? Math.round(w * h) : 0;
};
// the topmost thing at a box's middle (hit testing): another control there covers it; a sheet or the Menu there means it's
// behind them (not on screen for this mode)
function onTop(el, box) {
  const x = (box.l + box.r) / 2, y = (box.t + box.b) / 2;
  const top = document.elementFromPoint(x, y);
  if (!top || el.contains(top) || top.contains(el)) return { ok: true };
  const layer = top.closest(LAYER);
  if (layer && !layer.contains(el)) return { behind: top }; // under the Menu, a sheet or a conversation
  const ctl = top.closest(CONTROL);
  if (ctl && !ctl.contains(el) && !el.contains(ctl)) return inset(el, ctl) ? { ok: true } : { by: ctl };
  return { behind: top };
}
// a control you can't see that still takes the taps there (faded out, but pointer events on)
function ghosts() {
  const out = [];
  for (const el of document.querySelectorAll(CONTROL)) {
    const r = el.getBoundingClientRect();
    if (r.width < 4 || r.height < 4 || r.right < 0 || r.bottom < 0 || r.left > innerWidth || r.top > innerHeight) continue;
    let o = 1;
    for (let a = el; a && a !== document.documentElement; a = a.parentElement) o *= Number(getComputedStyle(a).opacity);
    if (o >= 0.08) continue;
    const top = document.elementFromPoint(Math.min(innerWidth - 1, Math.max(0, (r.left + r.right) / 2)), Math.min(innerHeight - 1, Math.max(0, (r.top + r.bottom) / 2)));
    if (top && (top === el || el.contains(top))) out.push(label(el));
  }
  return out;
}
function audit(mode, extra = {}) {
  const els = [...document.querySelectorAll(CONTROL)].filter((e) => !e.closest("[inert], .meta-label, .meta-labels"));
  const boxes = [];
  for (const el of els) {
    const b = shown(el);
    if (!b) continue;
    const top = onTop(el, b);
    if (top.behind && !top.behind.closest(".meta-host canvas, canvas")) continue; // under a sheet or panel: not in play now
    boxes.push({ el, b, top });
  }
  const overlaps = [], covered = [], overHud = [];
  for (let i = 0; i < boxes.length; i++) {
    const A = boxes[i];
    if (A.top.by) covered.push(`${label(A.el)} under ${label(A.top.by)}`);
    for (let j = i + 1; j < boxes.length; j++) {
      const B = boxes[j];
      if (A.el.contains(B.el) || B.el.contains(A.el) || inset(A.el, B.el)) continue;
      const m = meet(A.b, B.b);
      if (m) overlaps.push(`${label(A.el)} × ${label(B.el)} (${m} px²)`);
    }
  }
  for (const r of document.querySelectorAll(READOUT)) {
    const rb = shown(r);
    if (!rb || onTop(r, rb).behind) continue; // (a readout under the Menu or a sheet isn't on screen)
    for (const A of boxes) if (!r.contains(A.el) && !A.el.contains(r) && !inset(A.el, r) && meet(A.b, rb) > 24) overHud.push(`${label(A.el)} over ${label(r)}`);
  }
  const it = window.meta.interact.current, alt = window.meta.interact.alt;
  const row = { mode, controls: boxes.length, overlaps, covered: [...new Set(covered)], overHud, ghosts: ghosts(), prompt: it ? `${it.verb} ${it.label}`.trim() : null, alt: alt ? `${alt.verb} ${alt.label}`.trim() : null, ...extra };
  row.ok = !overlaps.length && !row.covered.length && !overHud.length && !row.ghosts.length && row.wrongE == null && row.wrongF == null && !row.lost?.length;
  out.modes.push(row);
  if (!row.ok) out.bad.push({ mode, overlaps, covered: row.covered, overHud, ghosts: row.ghosts, wrongE: row.wrongE, wrongF: row.wrongF, lost: row.lost });
  return row;
}
// each mode: in, a moment to settle, the boxes and a picture, out again (a mode that throws is a failure too)
async function mode(name, enter, leave, check, settle = 1500) {
  if (ONLY && !ONLY.some((o) => name.startsWith(o))) return;
  try {
    const r = await enter();
    if (r === false) return out.modes.push({ mode: name, skipped: true });
    await sleep(settle);
    await frames(10);
    const extra = (await check?.()) ?? {};
    audit(name, extra);
    await shot(`${out.size.replace("×", "x")}-${name}`);
  } catch (e) {
    out.bad.push({ mode: name, error: String(e?.stack ?? e).slice(0, 300) });
  }
  try {
    await leave?.();
    await sleep(600);
  } catch (e) {
    out.bad.push({ mode: `${name}:leave`, error: String(e?.message ?? e) });
  }
}
if (LAND) {
  // the land's own keys reach it (Z your best potion, B your bag), and its fight buttons keep clear of the cluster
  await mode(`land-${location.pathname.slice(1)}`, () => sleep(1500), null, () => ({ lost: lost(location.pathname === "/citadel" ? [] : ["KeyZ"]), where: location.pathname, fight: Boolean(W.controls.state.fight) }));
  out.ok = !out.bad.length;
  return out;
}
const home = async () => (W.warp({ launchpad: true }), await sleep(1500));
// on a ride, E is its way off: the prompt says so, and E takes you off (known: still one key for two things in another
// session's code, as bindings.test.mjs KNOWN: reported, not failed)
const rideE = (word, known = false) => async () => {
  const it = W.interact.current;
  const said = it ? `${it.verb} ${it.label}` : null;
  const wrong = said && new RegExp(word, "i").test(said) ? undefined : said ?? "(nothing)";
  return known ? { knownE: wrong } : { wrongE: wrong };
};

await mode("foot", () => home());
await mode("door", () => (W.standAt("memes"), sleep(1200)), home);
await mode("fly", async () => (PL.fly(true), await sleep(400)), () => PL.fly(false));
await mode(
  "swim",
  async () => {
    const m = W.jetskis?.list?.()[0]?.mooring;
    if (!m) return false;
    PL.place(m.x + 6, 0.2, m.z + 6, 0);
    await sleep(800);
  },
  home,
);
await mode(
  "dive",
  async () => {
    const m = W.jetskis?.list?.()[0]?.mooring;
    if (!m) return false;
    PL.place(m.x + 8, -7, m.z + 8, 0);
    await sleep(1500);
  },
  home,
  () => ({ lost: lost(["KeyL"]) }),
);
for (const [name, get] of [["bike", () => W.bikes], ["moto", () => W.motos], ["atv", () => W.atvs], ["sled", () => window.metaSki?.sleds], ["jetski", () => W.jetskis]]) {
  await mode(
    name,
    async () => {
      const R = get();
      if (!R?.board) return false;
      const i = R.list().findIndex((k) => !k.own);
      if (i < 0) return false;
      const k = R.list()[i];
      PL.place(k.x, (k.y ?? 0) + 1, k.z, 0);
      await sleep(400);
      R.board(i);
      await sleep(600);
    },
    async () => (await tapKey("KeyE"), await sleep(400), (out[`${name}Off`] = !get()?.list?.().some((k) => k.ridden)), await home()),
    rideE("Step off"),
  );
}
// a bike at a lift's loading spot: E still steps off, F takes you and the bike up (interact.js's second slot)
await mode(
  "bike-at-lift",
  async () => {
    // (a bike only goes up a summer mountain's lift; one whose loading spot a bike can't get down to is noted)
    const sk = window.metaSki, lifts = sk?.M?.lifts?.filter((l) => sk.M.summerAt?.(l.board.x, l.board.z)) ?? [];
    if (!lifts.length || !W.bikes?.mount) return false;
    out.bikeCantReach = [];
    for (const L of lifts) {
      await home();
      PL.place(L.board.x, L.board.y + 0.5, L.board.z, 0);
      await sleep(300);
      W.bikes.mount(L.board.x, L.board.z, 0, 0, { quiet: true });
      await sleep(800);
      if (Math.abs(PL.pos.y - L.board.y) < 3) return;
      out.bikeCantReach.push(`${L.id}: the bike's ${(PL.pos.y - L.board.y).toFixed(1)} m off its loading spot`);
    }
  },
  home,
  async () => {
    const e = (await rideE("Step off")()).wrongE, a = W.interact.alt;
    const r = { wrongE: e, wrongF: a && /^Ride/.test(a.verb) ? undefined : a ? `${a.verb} ${a.label}` : "(nothing)" };
    await tapKey("KeyF"); // F: up the lift, the bike on the hook (the audit then reads the chair)
    await sleep(400);
    r.liftByF = window.metaSki?.S?.mode;
    if (r.liftByF !== "lift") r.wrongF = `F left it at ${r.liftByF}`;
    return r;
  },
  100, // (before the bike rolls off the loading spot)
);
await mode(
  "ski",
  async () => {
    const sk = window.metaSki;
    const trail = sk?.M?.trails?.[0]?.id ?? [...(sk?.M?.byId?.keys?.() ?? [])][0];
    if (!trail) return false;
    sk.goTo(trail);
    await until(() => sk.S.mode === "ski", 6000);
  },
  home,
  () => ({ skiing: window.metaSki.S.mode }),
);
await mode("surf", async () => (W.surf?.start ? (W.surf.start(0), await sleep(1500)) : false), async () => (W.surf?.putDown?.(), await home()));
await mode(
  "car",
  async () => (W.circuit?.drive ? (W.circuit.drive(), await sleep(1500)) : false),
  async () => (W.circuit?.getOut?.({ quiet: true }), await home()),
  rideE("Get out"),
);
await mode(
  "climb",
  async () => {
    const pk = window.metaPeak;
    if (!pk?.startClimb) return false;
    for (let i = 0; i < 3 && pk.mode !== "climb"; i++) {
      pk.toRoute("send-slab");
      await sleep(2500);
      pk.startClimb("send-slab");
      await until(() => pk.mode === "climb", 3000);
    }
  },
  async () => (window.metaPeak?.stopAll?.(), await home()),
  async () => ({ lost: lost(["KeyZ", "KeyX"]), wrongE: window.metaPeak.mode === "climb" ? undefined : `not on the wall (${window.metaPeak.mode})` }),
);
await mode("menu", async () => (await import("/js/meta/menu.js")).open(), async () => (await import("/js/meta/menu.js")).close());
await mode("sheet", async () => (await import("/js/meta/menu.js")).toggle("places"), async () => (await import("/js/meta/menu.js")).close());
out.ok = !out.bad.length;
return out;
