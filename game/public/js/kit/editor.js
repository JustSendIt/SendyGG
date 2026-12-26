// The Sendy World Kit's no-code editor, inside the world it edits (install.js's hooks, so what you see is what
// visitors get): add any piece from the catalogue, tap one to pick it, move it (tap the ground, or nudge), turn,
// size, recolour, label it and say what it does (a sign to read, a link out, a portal, a character's lines); add,
// size and bridge islands and give each its plants; write the quest; set the world's colours and sky; undo, redo,
// save. A side panel on a wide screen, a bottom sheet on a phone (css/kit.css).
// While it's open the camera is up over the whole world (overview.js): click something in the palette (each shows a
// picture of the real piece: thumbs.js) and every click or tap on the ground places one there, until you click it
// again, press Esc or right-click; its see-through ghost, footprint and the half-metre grid it snaps to follow the
// pointer, red where it can't go (off the land, or into another piece). Tap a piece to pick it, drag the picked one to
// move it, drag anywhere else to pan, the wheel or a pinch zooms, ⤢ shows the whole world again.
// Done (or Esc) eases back down behind your Sendling, where it stood, or the nearest free spot if something's there now.
import * as THREE from "three";
import { AFLOAT, GROUNDED, SEA_LIFE, BIOMES, BIOME_NAMES, BUILDINGS, CREATURES, KITS, MUSIC, NATURE, NPC_LOOKS, PROPS, QUIRKS, VEHICLES, nameOf, sizeOf } from "./catalogue.js";
import { ACTS, DOES, LIMITS, PICTURED, SKIES, SOUNDS, STYLES, WEATHERS, imageUrl, normalise } from "./format.js";
import { SURVEY, createSurvey, stepPieces, wallCount } from "./survey.js";
import { isFresh, openStart, started } from "./start.js";
import { BOARD_LOOKS } from "./build.js";
import { saveSandbox } from "./land.js";
import { el } from "./ui.js";
import { NET } from "../net.js";
import { neon } from "../meta/mats.js";
import { startTogether } from "./together.js";
import { createOverview, freeSpot, footprint } from "./overview.js";
import { createThumbs } from "./thumbs.js";
import { createUndo } from "./undo.js";
import { verifyStep } from "./verify.js";
import { colorInput } from "../colorpick.js";
import { toast } from "../ui.js";

const D2R = Math.PI / 180;
const q = () => (NET.testnet ? "&net=testnet" : "");
const TABS = [
  ["add", "➕ Add"],
  ["piece", "✋ Piece"],
  ["islands", "🏝 Islands"],
  ["quest", "🧭 Quest"],
  ["world", "🎨 World"],
  ["diamond", "💎 Diamond"],
];
// (the Playground's portal for @send alone: it's theirs alone on the public game, NET.playground)
const PORTAL_TO = [["world", "Sendy Universe"], ["playground", "Playground"], ["worlds", "Worlds page"], ["citadel", "The Sendlands"], ["golf", "Send Golf"], ["racing", "Send Racing"], ["skiing", "Send Skiing"], ["surfing", "Send Surfing"], ["climbing", "Send Climbing"], ["robinhoodworld", "Robinhood World"], ["arbitrumworld", "Arbitrum World"]].filter(([w]) => (w !== "playground" || NET.playground) && (w !== "citadel" || NET.ownerLands)); // (and the Sendlands: @send's alone too, the owner 2026-12-15)
const newId = (taken) => {
  for (;;) {
    const id = Math.random().toString(36).slice(2, 8);
    if (/^[a-z]/.test(id) && !taken.has(id)) return id;
  }
};
const clone = (o) => JSON.parse(JSON.stringify(o));

/** Saves a world: the server's (a Send ID's own) or this browser's (the sandbox). → { ok, doc?, problems?, error? } */
export async function saveWorld(spec, doc) {
  if (spec.sandbox) return saveSandbox(doc) ? { ok: true, doc } : { ok: false, error: "This browser wouldn't keep it (storage full or blocked)." };
  const r = await fetch(`/api/rh/meta/kit?op=save${q()}`, { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify({ op: "save", slug: spec.slug, doc }) }).catch(() => null);
  const j = r ? await r.json().catch(() => ({})) : {};
  return r?.ok ? { ok: true, doc: j.doc, problems: j.problems } : { ok: false, error: j.error ?? "Couldn't reach the server: try again." };
}
export async function kitPost(body) {
  const r = await fetch(`/api/rh/meta/kit?op=${body.op}${q()}`, { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
  const j = r ? await r.json().catch(() => ({})) : {};
  return { ok: Boolean(r?.ok), status: r?.status ?? 0, ...j };
}

export function startEditor({ meta, layer, kit, spec }) {
  if (kit.editor) return kit.editor;
  const { player } = meta;
  const canvas = meta.engine.renderer.domElement;
  // where your Sendling stood: it waits there (frozen) while you build, and comes back there (or near) when you're done
  const startAt = { x: player.pos.x, y: player.pos.y, z: player.pos.z, yaw: player.yaw };
  const frozeWas = player.state.frozen;
  player.state.frozen = true;
  let doc = clone(kit.doc);
  const U = createUndo(60); // (undo.js)
  let tab = "add";
  let sel = null; // { type: "piece" | "npc", id }
  let moving = false;
  let state = "saved"; // saved | dirty | saving | error
  let saveTimer = 0;
  let filter = "";
  let cat = "kit";

  // --- the panel --------------------------------------------------------------------------------------------------
  const root = el("div.kit-editor");
  const bar = el("div.kit-ed-bar");
  const tabs = el("div.kit-ed-tabs");
  tabs.setAttribute("role", "tablist");
  const body = el("div.kit-ed-body");
  const fold = el("button.kit-ed-fold", "▾");
  fold.type = "button";
  fold.setAttribute("aria-label", "Fold the editor");
  fold.onclick = () => {
    root.classList.toggle("is-folded");
    fold.textContent = root.classList.contains("is-folded") ? "▴" : "▾";
    if (ov.atHome) requestAnimationFrame(() => ov.reset()); // (more of the screen free, or less: the world framed again)
  };
  root.append(el("div.kit-ed-head", null, [bar, fold]), tabs, body);
  kit.ui.root.append(root);
  document.documentElement.classList.add("kit-editing");
  const status = el("small.kit-ed-status");
  const btn = (label, run, { title = null, primary = false, disabled = false } = {}) => {
    const b = el("button.kit-ed-btn", label);
    b.type = "button";
    if (title) (b.title = title), b.setAttribute("aria-label", title);
    if (primary) b.classList.add("is-primary");
    b.disabled = disabled;
    b.onclick = run;
    return b;
  };
  // (a community world: ↶ undoes your own last change on the server, never what others built since; no redo)
  const undoBtn = btn("↶", () => (together ? together.undoMine() : step("undo")), { title: spec.community ? "Undo your last change" : "Undo" });
  const redoBtn = btn("↷", () => step("redo"), { title: "Redo" });
  if (spec.community) redoBtn.hidden = true;
  const saveBtn = btn("Save", () => save(), { primary: true });
  const shared = Boolean(spec.community); // a community world: built together (together.js)
  const canPublish = !shared || Boolean(spec.role?.admin);
  bar.append(...[el("b.kit-ed-name", doc.name), status, undoBtn, redoBtn, saveBtn, canPublish ? btn(spec.sandbox ? "Keep it" : "Publish", () => publish(), { title: spec.sandbox ? "Save this sandbox as a world of your own (a verified SendRH account)" : "Publish so everyone can visit" }) : null, btn("💬", () => askSendy(), { title: "Ask Sendy, your building helper" }), btn("⤢", () => ov.reset(), { title: "Show the whole world" }), btn("Done", () => stop(), { title: "Stop editing" })].filter(Boolean));
  const presence = el("small.kit-ed-presence");
  bar.append(presence);
  const armNote = el("div.kit-ed-arm");
  armNote.hidden = true;
  root.insertBefore(armNote, tabs);
  // a note over the tabs (a draft made, a blank start, the walkthrough done): its words and a button or two
  const noteBox = el("div.kit-ed-notice");
  noteBox.hidden = true;
  noteBox.setAttribute("role", "status");
  root.insertBefore(noteBox, tabs);
  function notice({ title = null, text = "", buttons = [] } = {}) {
    noteBox.replaceChildren(...[title ? el("b", title) : null, el("p", text), el("div.kit-ed-row", null, [...buttons.map((b) => btn(b.label, () => ((noteBox.hidden = true), b.run()), { primary: Boolean(b.primary) })), btn("✕", () => (noteBox.hidden = true), { title: "Close this note" })])].filter(Boolean));
    noteBox.hidden = false;
  }
  const askSendy = () => import("./helper.js").then((m) => m.toggleHelper({ kit, editor: api })).catch(() => toast("Sendy's helper couldn't open: try again.", { kind: "bad", ms: 3000 }));
  for (const [id, label] of shared ? [...TABS.filter(([t]) => t !== "diamond"), ["history", "🕘 History"]] : TABS) {
    const t = btn(label, () => (pauseSurvey(), (tab = id), draw()));
    t.setAttribute("role", "tab");
    t.dataset.tab = id;
    tabs.append(t);
  }
  const setStatus = (s, text = null) => {
    state = s;
    status.textContent = text ?? { saved: "Saved ✓", dirty: "Not saved yet", saving: "Saving…", error: "Not saved" }[s];
    status.dataset.state = s;
    undoBtn.disabled = !spec.community && !U.canUndo;
    redoBtn.disabled = !U.canRedo;
  };
  setStatus("saved", spec.sandbox ? "Sandbox: kept in this browser" : "Saved ✓");

  // --- changes, undo and redo -------------------------------------------------------------------------------------
  // (the ground is built again when its islands, bridges or colours change, or its hills and flower and grass patches)
  const groundKey = (d) => JSON.stringify([d.islands, d.bridges, d.theme, d.objects.filter((o) => o.kind === "nature" && GROUNDED(o.ref))]);
  let version = 0; // every change counts up; a save says which it kept
  let queue = Promise.resolve(); // the world takes the changes in order
  /** A change: the editor's own document at once (the next change builds on it), then the world, in turn. */
  function apply(next, { record = true } = {}) {
    const prev = doc;
    if (record) U.record(prev);
    doc = clone(normalise(next).doc);
    version++;
    const target = doc, ground = groundKey(prev) !== groundKey(target);
    queue = queue.then(() => kit.setDoc(target, { ground })).catch((e) => console.error("the world couldn't take that change", e));
    if (sel && !find(sel)) sel = null;
    if (together) together.queue(prev, target);
    else {
      setStatus("dirty");
      clearTimeout(saveTimer);
      saveTimer = setTimeout(() => save(true), 2500);
    }
    mark();
    draw();
    return queue;
  }
  async function step(way) {
    const next = way === "undo" ? U.undo(doc) : U.redo(doc);
    if (!next) return;
    // undo and redo never touch the world's diamond: that lives on a chain, not in the editor's history
    if (doc.diamond) next.diamond = doc.diamond;
    else delete next.diamond;
    await apply(next, { record: false });
  }
  const find = (s) => (s?.type === "npc" ? doc.npcs.find((n) => n.id === s.id) : s ? doc.objects.find((o) => o.id === s.id) : null);
  const ids = () => new Set([...doc.objects.map((o) => o.id), ...doc.npcs.map((n) => n.id)]);
  /** A change to the selected piece or character: `fn` edits a copy of it. */
  function edit(fn) {
    const next = clone(doc);
    const list = sel.type === "npc" ? next.npcs : next.objects;
    const it = list.find((x) => x.id === sel.id);
    if (!it) return;
    fn(it, next);
    apply(next);
  }

  let saving = null;
  async function save(auto = false) {
    if (together) return together.flush();
    clearTimeout(saveTimer);
    if (saving) {
      await saving;
      if (state === "saved") return;
    }
    const v = version;
    setStatus("saving");
    saving = saveWorld(spec, doc);
    const r = await saving;
    saving = null;
    if (r.ok) {
      // "saved" only when nothing newer came in meanwhile (that one is saved next)
      if (version === v) setStatus("saved", spec.sandbox ? "Kept in this browser ✓" : "Saved ✓");
      else (setStatus("dirty"), (saveTimer = setTimeout(() => save(true), 800)));
      if (r.problems?.length && !auto) toast(`Saved. Left out: ${r.problems.join("; ")}`, { kind: "bad", ms: 6000 });
    } else {
      setStatus("error");
      if (!auto || r.error) toast(r.error, { kind: "bad", ms: 5000 });
    }
  }
  async function publish() {
    await save();
    if (state !== "saved") return;
    if (spec.sandbox) return keepSandbox();
    const r = await kitPost({ op: spec.status === "published" ? "unpublish" : "publish", slug: spec.slug });
    if (r.needVerify) return void askVerify(r.needVerify, publish);
    if (!r.ok) return void toast(r.error ?? "Couldn't publish: try again.", { kind: "bad", ms: 6000 });
    spec.status = r.status;
    kit.ui.sheet({
      kicker: doc.name,
      title: r.status === "published" ? "Published! 🚀" : "Private again",
      text: r.status === "published" ? `Anyone can visit it now at sendy.gg/${spec.word}, and find it on the Worlds page.` : "Only you can see it now. Publish again any time.",
      buttons: [{ label: "OK", primary: true }],
    });
  }
  /** Worlds of your own are for verified SendRH.com members (verify.js): what's next, and nothing built is lost. */
  function askVerify(standing, again) {
    const s = kit.ui.sheet({ title: spec.sandbox ? "Keep your world" : "Publish your world", buttons: [] });
    s.body.append(verifyStep(standing, () => (s.close(), again())), el("p.kit-ed-hint", spec.sandbox ? "Your sandbox stays in this browser." : "Your world is saved."));
  }
  /** The sandbox becomes a world of your own: a new world, then this one saved into it. */
  async function keepSandbox() {
    const made = await kitPost({ op: "create", name: doc.name });
    if (!made.ok) {
      if (made.needAccount || made.needVerify) return void askVerify(made.needVerify ?? "guest", keepSandbox);
      return void toast(made.error ?? "Couldn't make the world: try again.", { kind: "bad", ms: 6000 });
    }
    const r = await saveWorld({ slug: made.slug }, { ...doc, slug: made.slug });
    if (!r.ok) return void toast(r.error, { kind: "bad", ms: 6000 });
    history.replaceState({ kitEdit: true }, "", `/${made.slug}world`);
    location.reload();
  }

  // --- from above: picking, placing and moving (overview.js) ----------------------------------------------------------
  /** The part of the world's canvas the panel leaves free, in the canvas's NDC (the top bar is above the canvas). */
  function freeRect() {
    const c = canvas.getBoundingClientRect(), r = root.getBoundingClientRect();
    const side = r.width < c.width * 0.6; // a side panel (wide screens), else a bottom sheet
    const right = side ? Math.max(c.left + c.width * 0.3, Math.min(c.right, r.left - 8)) : c.right;
    const bottom = side ? c.bottom - 8 : Math.max(c.top + 80, Math.min(c.bottom, r.top - 6));
    const nx = (x) => ((x - c.left) / c.width) * 2 - 1, ny = (y) => 1 - ((y - c.top) / c.height) * 2;
    return { x0: -1, x1: nx(right), y0: ny(bottom), y1: ny(c.top + 6) };
  }
  const ov = createOverview({ meta, kit, freeRect });
  ov.open();
  const onResize = () => ov.atHome && requestAnimationFrame(() => ov.reset()); // (after the canvas has its new size)
  addEventListener("resize", onResize);
  const ringMat = neon(doc.theme.accent, 2.4, { transparent: true, opacity: 0.85, depthWrite: false, side: THREE.DoubleSide, name: "Neon_kitsel" });
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.92, 1, 48).rotateX(-Math.PI / 2), ringMat);
  ring.visible = false;
  ring.name = "kit-selected";
  kit.root.add(ring);
  let arm = null; // what a tap on the ground places: { kind, ref, name } (again and again) | { island: id, name } | { spawn: true } (once)
  /** Whether (x, z) is inside a footprint's corners (convex, either way round). */
  const within = (c, x, z) => [1, -1].some((sg) => c.every((p, i) => { const q = c[(i + 1) % 4]; return sg * ((q[0] - p[0]) * (z - p[1]) - (q[1] - p[1]) * (x - p[0])) >= 0; }));
  /**
   * Why `o` can't stand where it says (null: it can): past the world's edge, off the land, or into another piece (one
   * inside the other's footprint, their heights overlapping; side by side and one on top of another are fine).
   */
  function whyNot(o, except = null) {
    if (Math.abs(o.x) > LIMITS.coord || Math.abs(o.z) > LIMITS.coord) return "That's past the edge of the world.";
    const land = Boolean(kit.layout.islandAt(o.x, o.z));
    if (SEA_LIFE(o.kind, o.ref)) return land ? "Sea life lives in the water: put it off the shore." : null;
    if (!land && !AFLOAT.has(`${o.kind}:${o.ref}`)) return "That's off the land."; // (a lily pad, a jet ski: on the water too)
    if (!o.kind || o.kind === "npc") return null; // (a character can stand anywhere on the land)
    const y0 = o.y ?? 0, y1 = y0 + sizeOf(o.kind, o.ref)[2] * (o.s ?? 1), mine = footprint(o, -0.3);
    for (const p of doc.objects) {
      if (p.id === except) continue;
      const py0 = p.y ?? 0, py1 = py0 + sizeOf(p.kind, p.ref)[2] * (p.s ?? 1);
      if (Math.min(y1, py1) - Math.max(y0, py0) < 0.5) continue;
      if (within(footprint(p, -0.3), o.x, o.z) || within(mine, p.x, p.z)) return `${p.label || nameOf(p.kind, p.ref)} is there.`;
    }
    return null;
  }
  /** What an armed item would be at (x, z). */
  const probe = (a, at) => (a.kind === "npc" ? { kind: "npc", x: at.x, z: at.z } : { kind: a.kind, ref: a.kind === "portal" ? "ring" : a.ref, x: at.x, z: at.z, y: 0, ry: 0, s: 1 });
  // the pieces themselves, for the ghost (one each, kept while you edit)
  const bodies = new Map();
  const own = (kind) => kind === "kit" || kind === "portal"; // (built here: their geometry is theirs to let go)
  const bodyOf = (a) => {
    const id = `${a.kind}.${a.kind === "portal" ? "ring" : a.ref}`;
    if (!bodies.has(id)) bodies.set(id, kit.model({ kind: a.kind, ref: a.ref }).catch(() => null));
    return bodies.get(id);
  };
  let ghostTurn = 0;
  /** The armed item's ghost at (x, z): see-through, red where it can't go. */
  async function ghostAt(x, z) {
    const a = arm, turn = ++ghostTurn;
    if (!a?.kind) return;
    const o = probe(a, { x: snap(x), z: snap(z) });
    const b = await bodyOf(a);
    if (arm !== a || turn !== ghostTurn) return; // (a newer one, or none now)
    ov.showGhost(a.kind === "npc" ? { x: o.x, z: o.z } : o, null, { body: b, no: Boolean(whyNot(o)) });
  }
  // the palette's pictures, in this world's colours (a new set if those change)
  let pics = null, picsKey = null;
  const thumbs = () => {
    const key = [...JSON.stringify(doc.theme)].reduce((h, c) => (Math.imul(h, 31) + c.charCodeAt(0)) | 0, 7).toString(36);
    if (key !== picsKey) {
      pics?.dispose();
      pics = createThumbs({ renderer: meta.engine.renderer, model: (kind, ref) => kit.model({ kind, ref }), free: (kind, m) => own(kind) && m.traverse((o) => o.geometry?.dispose()), key });
      picsKey = key;
    }
    return pics;
  };
  let drag = null; // the picked piece on its way somewhere: { x, z } where it would land
  function mark() {
    const it = find(sel);
    kit.focus(it && !arm ? sel : null); // (the one you're working on, see-through until you let it go)
    ring.visible = Boolean(it);
    ov.redraw(doc, sel);
    if (drag) return;
    if (it) ov.showGhost(sel.type === "npc" ? { x: it.x, z: it.z } : it, null, { body: null });
    else if (!arm) ov.hideGhost();
    if (!it) return;
    const r = sel.type === "npc" ? 1.6 : Math.max(1.2, Math.max(...sizeOf(it.kind, it.ref).slice(0, 2)) * 0.55 * (it.s ?? 1));
    ring.scale.setScalar(r);
    ring.position.set(it.x, (it.y ?? 0) + 0.08, it.z);
  }
  function setArm(a) {
    arm = a;
    moving = false;
    armNote.hidden = !a;
    armNote.replaceChildren();
    if (a) {
      if (a.kind) (sel = null), (ring.visible = false), ov.redraw(doc, null);
      const touch = matchMedia("(pointer: coarse)").matches;
      armNote.append(el("span", a.spawn ? "Tap the ground where visitors arrive" : a.island ? `Tap the ground to put ${a.name} there` : touch ? `Tap the world: a ${a.name} each tap` : `Click the world to place ${a.name}, as many as you like (Esc or right-click stops)`), btn(a.kind ? "Stop" : "Cancel", () => setArm(null)));
      if (a.kind) {
        const g = middle();
        ghostAt(g.x, g.z);
      }
    } else mark();
    if (tab === "add") draw();
  }
  const snap = (v) => Math.round(v * 2) / 2;
  /** The ground in the middle of the free part of the screen. */
  function middle() {
    const f = freeRect(), c = canvas.getBoundingClientRect();
    const g = ov.groundAt(c.left + (((f.x0 + f.x1) / 2 + 1) / 2) * c.width, c.top + ((1 - (f.y0 + f.y1) / 2) / 2) * c.height);
    return g ? { x: snap(g.x), z: snap(g.z) } : { x: snap(player.pos.x), z: snap(player.pos.z) };
  }
  /** A piece (its group) or a character (its entity) under (clientX, clientY). */
  function pickAt(cx, cy) {
    const ray = ov.rayAt(cx, cy);
    const targets = [...kit.pieces.values()].map((p) => p.group);
    for (const n of doc.npcs) {
      const o = meta.scene.getObjectByName(`entity-kitn:${n.id}`);
      if (o) targets.push(o);
    }
    for (const h of ray.intersectObjects(targets, true)) {
      if (!h.object.visible) continue;
      for (let o = h.object; o; o = o.parent) {
        const m = /^piece-(.+)$/.exec(o.name) ?? /^entity-kitn:(.+)$/.exec(o.name);
        if (m) return { type: o.name.startsWith("entity") ? "npc" : "piece", id: m[1] };
      }
    }
    // (or its footprint on the ground: a flat piece, or one whose walls the ray slipped past)
    const g = ov.groundAt(cx, cy);
    if (!g) return null;
    const inside = (c) => c.every((p, i) => { const q = c[(i + 1) % 4]; return (q[0] - p[0]) * (g.z - p[1]) - (q[1] - p[1]) * (g.x - p[0]) >= 0; }) || c.every((p, i) => { const q = c[(i + 1) % 4]; return (q[0] - p[0]) * (g.z - p[1]) - (q[1] - p[1]) * (g.x - p[0]) <= 0; });
    const n = doc.npcs.find((n) => Math.hypot(n.x - g.x, n.z - g.z) < 1.2);
    if (n) return { type: "npc", id: n.id };
    const o = [...doc.objects].reverse().find((o) => inside(footprint(o)));
    return o ? { type: "piece", id: o.id } : null;
  }
  /** A piece moved to (x, z): one that stood on the ground (or a hill) stands on it there too; one raised stays raised. */
  function restand(it, x, z) {
    const h = (px, pz) => (it.kind === "nature" && GROUNDED(it.ref) ? 0 : kit.heightAt?.(px, pz) ?? 0);
    const onGround = Math.abs((it.y ?? 0) - h(it.x, it.z)) < 0.15;
    it.x = x;
    it.z = z;
    if (onGround && "y" in it) it.y = Math.round(h(x, z) * 10) / 10;
  }
  /** A tap on the world from above. */
  function tap(cx, cy, touch = false) {
    const g = ov.groundAt(cx, cy);
    if (arm) {
      if (!g) return;
      const a = arm;
      if (a.spawn || a.island) setArm(null); // (those go once)
      if (a.spawn) return void apply({ ...clone(doc), spawn: { ...doc.spawn, x: Math.round(g.x), z: Math.round(g.z) } });
      if (a.island) return void apply({ ...clone(doc), islands: doc.islands.map((i) => (i.id === a.island ? { ...i, x: Math.round(g.x), z: Math.round(g.z) } : i)) });
      // a piece: one more here, and it stays in hand for the next
      const at = { x: snap(g.x), z: snap(g.z) };
      const why = whyNot(probe(a, at));
      if (why) return void toast(why, { kind: "bad", ms: 2200 });
      add(a.kind, a.ref, a.name, at, { pick: false });
      if (touch) ov.hideGhost(); // (no pointer to follow: it shows again where you tap next)
      return;
    }
    if (moving && sel) {
      if (!g) return;
      moving = false;
      return void edit((it) => restand(it, snap(g.x), snap(g.z)));
    }
    const s = pickAt(cx, cy);
    if (s) {
      sel = s;
      // (in the walkthrough, a piece of this step stays in it; any other piece is the Piece tab's)
      if (survey && !stepPieces(doc, survey.step).some((p) => p.id === s.id && p.type === s.type)) pauseSurvey();
      if (tab !== "survey") tab = "piece";
    } else sel = null; // (the ground: nothing picked)
    mark();
    draw();
  }
  // the pointer over the world, before the world's own controls see it (they'd orbit, zoom or walk you there)
  const ptrs = new Map();
  let gesture = null; // { type: "pan", a } | { type: "drag", g0, x, z } | { type: "pinch", d }
  const mine = (e) => e.target === canvas && ov.on && !ov.busy && kit.editor === api;
  const spread = () => {
    const [a, b] = [...ptrs.values()];
    return { d: Math.hypot(a.x - b.x, a.y - b.y), x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  };
  function onDown(e) {
    if (!mine(e)) return;
    e.stopPropagation();
    e.preventDefault();
    try {
      canvas.setPointerCapture(e.pointerId);
    } catch {}
    if (e.button === 2) return void (arm && setArm(null)); // (a right-click puts down what's in hand)
    if (e.isPrimary) ptrs.clear(); // (a first finger or the mouse: any pointer whose let-go never came is gone)
    ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, t: performance.now(), far: false, touch: e.pointerType !== "mouse" });
    if (ptrs.size === 2) return void ((gesture = { type: "pinch", d: spread().d }), (drag = null));
    if (ptrs.size > 2) return;
    const it = find(sel);
    const s = it && !arm && !moving ? pickAt(e.clientX, e.clientY) : null;
    gesture = s && s.type === sel.type && s.id === sel.id ? { type: "drag", g0: ov.groundAt(e.clientX, e.clientY), x: it.x, z: it.z } : { type: "pan", a: ov.groundAt(e.clientX, e.clientY) };
  }
  function onMove(e) {
    if (e.target !== canvas || !ov.on) return;
    e.stopPropagation();
    const p = ptrs.get(e.pointerId);
    if (!p) {
      // a mouse over the world, nothing pressed: what you're about to place follows it
      if (arm?.kind && e.pointerType === "mouse" && !ov.busy) {
        const g = ov.groundAt(e.clientX, e.clientY);
        if (g) ghostAt(g.x, g.z);
      }
      return;
    }
    p.x = e.clientX;
    p.y = e.clientY;
    if (Math.hypot(p.x - p.x0, p.y - p.y0) > 8) p.far = true;
    if (!gesture) return;
    if (gesture.type === "pinch" && ptrs.size === 2) {
      const s = spread();
      if (s.d > 0 && gesture.d > 0) ov.zoomAt(gesture.d / s.d, s.x, s.y);
      gesture.d = s.d;
    } else if (gesture.type === "pan" && p.far && gesture.a) ov.panTo(gesture.a, p.x, p.y);
    else if (gesture.type === "drag" && p.far && gesture.g0) {
      const g = ov.groundAt(p.x, p.y);
      if (!g) return;
      const it = find(sel);
      drag = { x: snap(gesture.x + g.x - gesture.g0.x), z: snap(gesture.z + g.z - gesture.g0.z) };
      const there = sel.type === "npc" ? { kind: "npc", x: drag.x, z: drag.z } : { ...it, x: drag.x, z: drag.z };
      drag.why = whyNot(there, it.id);
      ov.showGhost(sel.type === "npc" ? { x: drag.x, z: drag.z } : there, null, { body: null, no: Boolean(drag.why) });
    }
  }
  function onUp(e) {
    const p = ptrs.get(e.pointerId);
    if (!p) return;
    e.stopPropagation();
    ptrs.delete(e.pointerId);
    const g = gesture;
    if (ptrs.size) return; // (the other finger of a pinch is still down)
    gesture = null;
    if (g?.type === "drag" && drag) {
      const to = drag;
      drag = null;
      if (to.why) return void (toast(to.why, { kind: "bad", ms: 2200 }), mark()); // (it stays where it was)
      if (to.x !== g.x || to.z !== g.z) return void edit((it) => restand(it, to.x, to.z));
      return void mark();
    }
    drag = null;
    if (e.type === "pointerup" && g?.type !== "pinch" && !p.far && performance.now() - p.t < 450) tap(e.clientX, e.clientY, p.touch);
  }
  function onWheel(e) {
    if (!mine(e)) return;
    e.stopPropagation();
    e.preventDefault();
    ov.zoomAt(Math.pow(1.0015, Math.max(-300, Math.min(300, e.deltaY))), e.clientX, e.clientY);
  }
  const grab = { capture: true, passive: false };
  addEventListener("pointerdown", onDown, grab);
  addEventListener("pointermove", onMove, grab);
  addEventListener("pointerup", onUp, grab);
  addEventListener("pointercancel", onUp, grab);
  addEventListener("wheel", onWheel, grab);

  // --- what to draw in the panel ------------------------------------------------------------------------------------
  const field = (label, input, hint = null) => el("label.kit-ed-field", null, [el("span", label), input, hint ? el("small", hint) : null]);
  const input = (value, onChange, { type = "text", max = LIMITS.label, attrs = {} } = {}) => {
    const i = el(type === "textarea" ? "textarea" : "input");
    if (type !== "textarea") i.type = type;
    i.value = value ?? "";
    if (max) i.maxLength = max;
    for (const [k, v] of Object.entries(attrs)) i.setAttribute(k, v);
    i.addEventListener("change", () => onChange(type === "number" || type === "range" ? Number(i.value) : i.value));
    return i;
  };
  const select = (value, options, onChange) => {
    const s = el("select");
    for (const [v, l] of options) {
      const o = el("option", l);
      o.value = v;
      if (v === value) o.selected = true;
      s.append(o);
    }
    s.addEventListener("change", () => onChange(s.value));
    return s;
  };
  /**
   * The game's colour wheel (colorpick.js): `live(v)` while you turn it (the world shows it at once, nothing recorded),
   * `onChange(v)` when a pick is done (one change: undo takes it back).
   */
  const colour = (value, onChange, live = null, label = "Color") => {
    const pick = colorInput({ value, label, compact: true });
    if (live) pick.addEventListener("input", () => live(pick.value));
    pick.addEventListener("change", () => onChange(pick.value));
    return pick;
  };
  // (a colour wheel in a <label> would hand every click on the wheel to its swatch: a plain box instead)
  const cfield = (label, pick) => el("div.kit-ed-field", null, [el("span", label), pick]);
  // the world showing a change before it's made (a colour as the wheel turns): the latest only, one build at a time
  let shown = null, showing = false;
  function show(next) {
    shown = next;
    if (showing) return;
    showing = true;
    const go = () => {
      const n = shown;
      shown = null;
      if (!n) return void (showing = false);
      const target = clone(normalise(n).doc);
      queue = queue.then(() => kit.setDoc(target, { ground: groundKey(doc) !== groundKey(target) })).catch(() => {}).then(() => requestAnimationFrame(go));
    };
    go();
  }
  /** The picked piece as it would be, shown (not made). */
  const showEdit = (fn) => {
    const next = clone(doc), it = (sel?.type === "npc" ? next.npcs : next.objects).find((x) => x.id === sel?.id);
    if (it) (fn(it), show(next));
  };
  const showTheme = (fn) => {
    const next = clone(doc);
    fn(next.theme);
    show(next);
  };
  const row = (...kids) => el("div.kit-ed-row", null, kids);

  function drawAdd() {
    const cats = [["kit", "Kit buildings"], ["building", "Landmarks"], ["nature", "Nature"], ["quirk", "Quirks"], ["vehicle", "Vehicles"], ["prop", "Props"], ["npc", "Characters"], ["creature", "Glitchlings"], ["portal", "Portals"]];
    body.append(row(select(cat, cats, (v) => ((cat = v), draw())), input(filter, (v) => ((filter = v.toLowerCase()), draw()), { attrs: { placeholder: "Search", "aria-label": "Search the catalog" } })));
    const items =
      cat === "kit" ? KITS.map((k) => [k[0], k[1]]) : cat === "nature" ? NATURE.map((k) => [k[0], k[1]]) : cat === "quirk" ? QUIRKS.map((k) => [k[0], k[1]]) : cat === "vehicle" ? VEHICLES.map((k) => [k[0], k[1]]) : cat === "building" ? BUILDINGS.map((b) => [b[0], b[1]]) : cat === "prop" ? PROPS.map((p) => [p[0], p[1]]) : cat === "npc" ? NPC_LOOKS.map((n) => [n, nameOf("npc", n)]) : cat === "creature" ? CREATURES.map((c) => [c, nameOf("creature", c)]) : PORTAL_TO.map(([w, l]) => [w, `Portal to ${l}`]);
    const grid = el("div.kit-ed-grid");
    for (const [ref, name] of items.filter(([r, n]) => !filter || n.toLowerCase().includes(filter) || r.toLowerCase().includes(filter))) {
      const b = el("button.kit-ed-item");
      b.type = "button";
      const on = arm?.kind === cat && arm.ref === ref;
      b.classList.toggle("is-armed", on);
      b.setAttribute("aria-pressed", String(on));
      // a picture of the real piece: a landmark's own, the rest drawn here (thumbs.js) and kept
      const img = el("img.kit-ed-pic");
      img.alt = "";
      img.loading = "lazy";
      if (cat === "building") img.src = `/img/meta/places/${ref}.png`;
      else {
        b.classList.add("is-drawing");
        thumbs()
          .url(cat, cat === "portal" ? "ring" : ref)
          .then((u) => (u ? (img.src = u) : img.remove()), () => img.remove())
          .finally(() => b.classList.remove("is-drawing"));
      }
      b.append(img, el("span", name));
      b.onclick = () => setArm(on ? null : { kind: cat, ref, name }); // (again: put it down)
      grid.append(b);
    }
    body.append(grid, el("p.kit-ed-hint", "Click one, then click the world to place it, as many as you like. Click it again (or Esc) to stop. Tap a piece in the world to pick it; drag it to move it."));
  }
  /** A new piece or character at `at` ({ x, z }: the middle of the view if not said), facing south (the view's way). */
  function add(kind, ref, name, at = middle(), { pick = true } = {}) {
    const next = clone(doc);
    const id = newId(ids());
    if (kind === "npc") {
      next.npcs.push({ id, name: nameOf("npc", ref), look: ref, x: at.x, z: at.z, ry: 0, lines: ["gm!"] });
      if (pick) sel = { type: "npc", id };
    } else {
      const lift = kind === "nature" && GROUNDED(ref) ? 0 : Math.round((kit.heightAt?.(at.x, at.z) ?? 0) * 10) / 10; // (on a hill: on top of it)
      const o = { id, kind, ref: kind === "portal" ? "ring" : ref, x: at.x, z: at.z, y: lift, ry: 0, s: 1 };
      if (kind === "portal") (o.act = { type: "portal", to: ref }), (o.label = name.replace(/^Portal to /, ""));
      else if (ref === "welcomeboard") (o.look = 1), (o.label = "Welcome"), (o.act = { type: "screen", title: "Welcome", text: "Write what visitors read first here." });
      else if (kind === "kit" || kind === "building") o.label = name;
      next.objects.push(o);
      if (pick) sel = { type: "piece", id };
    }
    if (pick && tab !== "survey") tab = "piece";
    apply(next);
  }

  function drawPiece() {
    const it = find(sel);
    if (!it) {
      body.append(el("p.kit-ed-hint", "Tap a piece or a character in the world to pick it, or pick one here:"));
      const list = el("div.kit-ed-list");
      for (const o of doc.objects) list.append(pickRow({ type: "piece", id: o.id }, o.label || nameOf(o.kind, o.ref), nameOf(o.kind, o.ref)));
      for (const n of doc.npcs) list.append(pickRow({ type: "npc", id: n.id }, n.name, nameOf("npc", n.look)));
      body.append(list);
      return;
    }
    const npc = sel.type === "npc";
    body.append(el("div.kit-ed-title", null, [el("b", npc ? it.name : it.label || nameOf(it.kind, it.ref)), el("small", npc ? `Character · ${nameOf("npc", it.look)}` : nameOf(it.kind, it.ref))]));
    // where it stands
    const nudge = (dx, dz) => edit((o) => ((o.x += dx), (o.z += dz)));
    const turn = (d) => edit((o) => (o.ry = (((o.ry + d) % 360) + 540) % 360 - 180));
    body.append(
      el("div.kit-ed-pad", null, [
        btn(moving ? "Tap the ground…" : "📍 Move: tap the ground (or drag it)", () => ((arm = null), (armNote.hidden = true), (moving = !moving), draw()), { primary: moving }),
        row(btn("←", () => nudge(-1, 0), { title: "West 1 m" }), btn("↑", () => nudge(0, -1), { title: "North 1 m" }), btn("↓", () => nudge(0, 1), { title: "South 1 m" }), btn("→", () => nudge(1, 0), { title: "East 1 m" })),
        row(btn("⟲ 15°", () => turn(15)), btn("⟳ 15°", () => turn(-15)), btn("⟲ 90°", () => turn(90))),
        npc ? null : row(btn("Smaller", () => edit((o) => (o.s = Math.max(0.25, Math.round((o.s - 0.1) * 100) / 100)))), el("span.kit-ed-val", `×${it.s}`), btn("Bigger", () => edit((o) => (o.s = Math.min(4, Math.round((o.s + 0.1) * 100) / 100))))),
        npc ? null : row(btn("Lower", () => edit((o) => (o.y = Math.max(-10, o.y - 0.5)))), el("span.kit-ed-val", `${it.y} m up`), btn("Higher", () => edit((o) => (o.y = Math.min(60, o.y + 0.5))))),
      ]),
    );
    if (npc) {
      body.append(
        field("Name", input(it.name, (v) => edit((o) => (o.name = v)))),
        field("Looks like", select(it.look, NPC_LOOKS.map((n) => [n, nameOf("npc", n)]), (v) => edit((o) => (o.look = v)))),
        field("What they say (one line each)", input(it.lines.join("\n"), (v) => edit((o) => (o.lines = v.split("\n").filter((l) => l.trim()))), { type: "textarea", max: LIMITS.text * LIMITS.lines })),
      );
    } else {
      body.append(field("Name over it", input(it.label ?? "", (v) => edit((o) => (o.label = v)))));
      if (it.kind === "kit" || it.kind === "prop" || it.kind === "building") {
        if (it.ref === "welcomeboard") {
          // the board: one of ten looks, its frame, face and writing each any colour
          const L = BOARD_LOOKS[(it.look ?? 1) - 1];
          body.append(
            field("Look", select(String(it.look ?? 1), BOARD_LOOKS.map((b, i) => [String(i + 1), b.name]), (v) => edit((o) => (o.look = Number(v))))),
            row(
              cfield("Frame", colour(it.tint ?? L.frame, (v) => edit((o) => (o.tint = v)), (v) => showEdit((o) => (o.tint = v)), "Frame")),
              cfield("Face", colour(it.tint2 ?? L.face, (v) => edit((o) => (o.tint2 = v)), (v) => showEdit((o) => (o.tint2 = v)), "Face")),
              cfield("Writing", colour(it.ink ?? L.ink, (v) => edit((o) => (o.ink = v)), (v) => showEdit((o) => (o.ink = v)), "Writing")),
            ),
            btn("The look's own colors", () => edit((o) => (delete o.tint, delete o.tint2, delete o.ink))),
            el("p.kit-ed-hint", "Its title, words, pictures and buttons are below: visitors see the start on the board and read it all when they walk up."),
          );
        }
        if (PICTURED.has(it.ref)) {
          const now = el("div.kit-ed-pics");
          if (it.img) {
            const img = el("img");
            img.src = imageUrl(it.img);
            img.alt = "";
            now.append(el("div.kit-ed-pic-in", null, [img]));
          }
          body.append(field("Picture", now), btn(it.img ? "🖼 Another picture" : "🖼 Choose a picture (or upload one)", () => pickImage((id) => edit((o) => (o.img = id)))));
        }
        if (it.ref !== "welcomeboard") body.append(row(cfield("Color", colour(it.tint ?? (it.kind === "kit" ? doc.theme.building : doc.theme.trim), (v) => edit((o) => (o.tint = v)), (v) => showEdit((o) => (o.tint = v)), "Color")), it.kind === "kit" ? cfield("Roof & trim", colour(it.tint2 ?? doc.theme.roof, (v) => edit((o) => (o.tint2 = v)), (v) => showEdit((o) => (o.tint2 = v)), "Roof & trim")) : null, btn("World's colors", () => edit((o) => (delete o.tint, delete o.tint2)))));
      }
      if (it.kind === "portal") body.append(field("Leads to", select(it.act?.url ? "own" : it.act?.to ?? "world", [...PORTAL_TO, ["own", "A site of my own (https://)"]], (v) => edit((o) => (o.act = v === "own" ? { type: "portal", url: o.act?.url ?? "https://" } : { type: "portal", to: v })))), it.act?.url !== undefined ? field("Its address (https:// only)", input(it.act.url, (v) => edit((o) => (o.act = { type: "portal", url: v })), { type: "url", max: LIMITS.url }), "Visitors walking through see where it goes and a warning first; it opens in a new tab.") : null, row(cfield("Ring color", colour(it.tint ?? doc.theme.trim, (v) => edit((o) => (o.tint = v)), (v) => showEdit((o) => (o.tint = v)), "Ring color")), btn("World's color", () => edit((o) => delete o.tint))));
      else {
        const a = it.act ?? { type: "none" };
        body.append(field("When someone presses E here", select(a.type, ACTS.filter((t) => t !== "portal").map((t) => [t, { none: "Nothing", read: "Show a sign to read", link: "Open a link (after a warning)", talk: "Say something", diamond: "Show the world's diamond (a Diamond Hall)", screen: "Show a screen I write (words, pictures, buttons)" }[t]]), (v) => edit((o) => (o.act = v === "none" ? undefined : { type: v, title: o.act?.title ?? o.label ?? "", text: o.act?.text ?? "", ...(v === "link" ? { url: o.act?.url ?? "https://" } : {}), ...(v === "screen" ? { buttons: o.act?.buttons ?? [] } : {}) })))));
        if (a.type !== "none") {
          body.append(field("Title", input(a.title ?? "", (v) => edit((o) => (o.act.title = v)))));
          if (a.type === "link") body.append(field("Link (https:// only)", input(a.url ?? "", (v) => edit((o) => (o.act.url = v)), { type: "url", max: LIMITS.url }), "Visitors see where it goes and a warning first. Links that aren't https:// are left out."));
          body.append(field(a.type === "link" ? "A line about it" : "Text", input(a.text ?? "", (v) => edit((o) => (o.act.text = v)), { type: "textarea", max: a.type === "screen" ? LIMITS.screen : LIMITS.text })));
          if (a.type === "screen") drawScreen(a);
        }
      }
    }
    body.append(
      row(
        btn("Duplicate", () => {
          const next = clone(doc);
          const id = newId(ids());
          if (npc) next.npcs.push({ ...clone(it), id, x: it.x + 3 });
          else next.objects.push({ ...clone(it), id, x: it.x + Math.max(...sizeOf(it.kind, it.ref).slice(0, 2)) * it.s + 2 });
          sel = { type: sel.type, id };
          apply(next);
        }),
        btn("🔍 Zoom to it", () => ov.focus(it.x, it.z, Math.max(24, (npc ? 2 : Math.max(...sizeOf(it.kind, it.ref).slice(0, 2)) * it.s) * 2.2))),
        btn("🗑 Delete", () => {
          const next = clone(doc);
          if (npc) next.npcs = next.npcs.filter((n) => n.id !== it.id);
          else next.objects = next.objects.filter((o) => o.id !== it.id);
          next.loop.steps = next.loop.steps.filter((s) => s.target !== it.id);
          sel = null;
          apply(next);
        }),
        btn("Done", () => ((sel = null), mark(), draw())),
      ),
    );
  }
  /** A building's own screen: its pictures (from the world's uploads) and its buttons (link, the quest step, a sound). */
  function drawScreen(a) {
    body.append(el("h4", "Pictures"));
    const pics = el("div.kit-ed-pics");
    for (const id of a.pics ?? []) {
      const img = el("img");
      img.src = imageUrl(id);
      img.alt = "";
      pics.append(el("div.kit-ed-pic-in", null, [img, btn("✕", () => edit((o) => (o.act.pics = o.act.pics.filter((p) => p !== id))), { title: "Take this picture off" })]));
    }
    if ((a.pics?.length ?? 0) < LIMITS.pics) pics.append(btn("➕ A picture", () => pickImage((id) => edit((o) => (o.act.pics = [...(o.act.pics ?? []), id])))));
    body.append(pics);
    body.append(el("h4", "Buttons"));
    (a.buttons ?? []).forEach((b, i) => {
      const setB = (fn) => edit((o) => fn(o.act.buttons[i]));
      body.append(
        el("div.kit-ed-card", null, [
          row(input(b.label, (v) => setB((x) => (x.label = v)), { attrs: { "aria-label": `Button ${i + 1} label`, placeholder: "What it says" } }), btn("🗑", () => edit((o) => o.act.buttons.splice(i, 1)), { title: "Take this button off" })),
          field("It", select(b.do, [["link", "Opens a link (after a warning)"], ["step", "Counts this place's quest step"], ["sound", "Plays a sound"]], (v) => setB((x) => ((x.do = v), v === "link" ? (x.url ??= "https://") : v === "sound" ? (x.sound ??= "region") : null)))),
          b.do === "link" ? field("Link (https:// only)", input(b.url ?? "https://", (v) => setB((x) => (x.url = v)), { type: "url", max: LIMITS.url })) : null,
          b.do === "sound" ? field("Sound", select(b.sound ?? "region", Object.entries(SOUNDS), (v) => setB((x) => (x.sound = v)))) : null,
        ]),
      );
    });
    if ((a.buttons?.length ?? 0) < LIMITS.buttons) body.append(btn("➕ A button", () => edit((o) => (o.act.buttons = [...(o.act.buttons ?? []), { label: "Visit my site", do: "link", url: "https://" }]))));
    body.append(el("p.kit-ed-hint", "Visitors read it as plain text. A link opens only after a step that says where it goes, in a new tab."));
  }
  /** Picks one of the world's pictures (or uploads one): `done(id)`. (The uploads come with kitimages: pictures.js.) */
  function pickImage(done) {
    import("./pictures.js").then((m) => m.pickPicture({ kit, spec, done })).catch(() => toast("Pictures couldn't open: try again.", { kind: "bad", ms: 3000 }));
  }
  const pickRow = (s, name, kind) => {
    const b = el("button.kit-ed-pick", null, [el("b", name), el("small", kind)]);
    b.type = "button";
    b.onclick = () => ((sel = s), mark(), draw());
    return b;
  };

  function drawIslands() {
    const setIsl = (id, fn) => {
      const next = clone(doc);
      fn(next.islands.find((i) => i.id === id), next);
      apply(next);
    };
    for (const i of doc.islands) {
      body.append(
        el("div.kit-ed-card", null, [
          row(input(i.name, (v) => setIsl(i.id, (x) => (x.name = v)), { attrs: { "aria-label": "Island name" } }), doc.islands.length > 1 ? btn("🗑", () => apply({ ...clone(doc), islands: doc.islands.filter((x) => x.id !== i.id), bridges: doc.bridges.filter((b) => !b.includes(i.id)) }), { title: `Delete ${i.name}` }) : null),
          row(field("Plants", select(i.biome, BIOMES.map((b) => [b, BIOME_NAMES[b]]), (v) => setIsl(i.id, (x) => (x.biome = v)))), field("How many", select(i.plants, [["lush", "Lush"], ["some", "Some"], ["none", "None"]], (v) => setIsl(i.id, (x) => (x.plants = v))))),
          field(`Size: ${i.r} m across ${i.r * 2}`, input(i.r, (v) => setIsl(i.id, (x) => (x.r = v)), { type: "range", max: null, attrs: { min: LIMITS.island[0], max: LIMITS.island[1], step: 1 } })),
          row(field("East (x)", input(i.x, (v) => setIsl(i.id, (x) => (x.x = v)), { type: "number", max: null, attrs: { step: 1 } })), field("South (z)", input(i.z, (v) => setIsl(i.id, (x) => (x.z = v)), { type: "number", max: null, attrs: { step: 1 } })), btn("📍", () => setArm({ island: i.id, name: i.name }), { title: `Move ${i.name}: tap the ground` })),
        ]),
      );
    }
    body.append(
      btn("➕ Add an island", () => {
        const far = Math.max(...doc.islands.map((i) => i.x + i.r));
        const next = clone(doc);
        const id = newId(new Set(doc.islands.map((i) => i.id)));
        next.islands.push({ id, name: `Island ${doc.islands.length + 1}`, x: Math.min(LIMITS.coord - 30, far + 60), z: doc.islands[0].z, r: 28, biome: "commons", plants: "some" });
        next.bridges.push([doc.islands[doc.islands.length - 1].id, id]);
        apply(next);
      }),
    );
    // bridges
    body.append(el("h4", "Bridges"));
    const nameI = (id) => doc.islands.find((i) => i.id === id)?.name ?? id;
    for (const [a, b] of doc.bridges) body.append(row(el("span", `${nameI(a)} ↔ ${nameI(b)}`), btn("🗑", () => apply({ ...clone(doc), bridges: doc.bridges.filter((x) => !(x[0] === a && x[1] === b)) }), { title: "Take this bridge away" })));
    if (doc.islands.length > 1) {
      const opts = doc.islands.map((i) => [i.id, i.name]);
      let A = opts[0][0], B = opts[1][0];
      body.append(row(select(A, opts, (v) => (A = v)), el("span", "↔"), select(B, opts, (v) => (B = v)), btn("Bridge", () => A !== B && apply({ ...clone(doc), bridges: [...doc.bridges, [A, B]] }))));
    }
    body.append(el("p.kit-ed-hint", "Islands that touch become one island. A bridge spans up to 95 m of water."));
  }

  function drawQuest() {
    const L = doc.loop;
    const setLoop = (fn) => {
      const next = clone(doc);
      fn(next.loop, next);
      apply(next);
    };
    const targets = [...doc.objects.filter((o) => o.kind !== "prop").map((o) => [o.id, o.label || nameOf(o.kind, o.ref)]), ...doc.npcs.map((n) => [n.id, `${n.name} (character)`])];
    body.append(
      field("Quest name", input(L.title, (v) => setLoop((l) => (l.title = v)))),
      field("What visitors read first", input(L.intro, (v) => setLoop((l) => (l.intro = v)), { type: "textarea", max: LIMITS.text })),
      field("When they finish", input(L.done, (v) => setLoop((l) => (l.done = v)), { type: "textarea", max: LIMITS.text })),
    );
    L.steps.forEach((s, i) => {
      const setStep = (fn) => setLoop((l) => fn(l.steps[i], l));
      body.append(
        el("div.kit-ed-card", null, [
          row(el("b", `${i + 1}.`), input(s.title, (v) => setStep((x) => (x.title = v)), { attrs: { "aria-label": `Step ${i + 1} title` } })),
          row(field("At", select(s.target, targets, (v) => setStep((x) => (x.target = v)))), field("They", select(s.do, DOES.map((d) => [d, { visit: "Go there", read: "Read it", link: "Open its link", talk: "Talk" }[d]]), (v) => setStep((x) => (x.do = v))))),
          field("Hint", input(s.text, (v) => setStep((x) => (x.text = v)), { type: "textarea", max: LIMITS.text })),
          row(
            btn("↑", () => i && setLoop((l) => l.steps.splice(i - 1, 0, l.steps.splice(i, 1)[0])), { title: "Earlier" }),
            btn("↓", () => i < L.steps.length - 1 && setLoop((l) => l.steps.splice(i + 1, 0, l.steps.splice(i, 1)[0])), { title: "Later" }),
            btn("🗑", () => setLoop((l) => l.steps.splice(i, 1)), { title: "Delete this step" }),
          ),
        ]),
      );
    });
    if (targets.length)
      body.append(
        btn("➕ Add a step", () =>
          setLoop((l) => {
            const t = find(sel) && sel.type === "piece" && targets.some(([id]) => id === sel.id) ? sel.id : targets[0][0];
            l.steps.push({ id: newId(new Set(l.steps.map((s) => s.id))), title: `Visit ${targets.find(([id]) => id === t)[1]}`, text: "", target: t, do: "visit" });
          }),
        ),
        btn("▶ Play it from the start", () => (kit.progress.reset(), save(), toast("The quest starts again: try it!", { ms: 2500 }))),
      );
    else body.append(el("p.kit-ed-hint", "Add a building or a character first: every step is at one."));
  }

  // the world's own settings, in rows the World tab and the walkthrough share
  const setTheme = (k, v) => apply({ ...clone(doc), theme: { ...doc.theme, [k]: v } });
  const WEATHER_NAMES = { none: "None (the plain sky)", drizzle: "Drizzle", rain: "Rain", storm: "Storm (thunder)", snow: "Snow", fog: "Fog", windy: "Windy", overcast: "Overcast" };
  function skyRows() {
    const T = doc.theme;
    return [
      row(field("Sky", select(T.sky, SKIES.map((s) => [s, { auto: "Real time", day: "Always day", dusk: "Always dusk", night: "Always night" }[s]]), (v) => setTheme("sky", v))), field("Weather", select(T.weather ?? "none", WEATHERS.map((w) => [w, WEATHER_NAMES[w]]), (v) => setTheme("weather", v)))),
      field("Music", select(T.music, MUSIC.map((m) => [m, m[0].toUpperCase() + m.slice(1)]), (v) => setTheme("music", v))),
      row(cfield("Sky color", colour(T.skyColor ?? "#6fb4ff", (v) => setTheme("skyColor", v), (v) => showTheme((th) => (th.skyColor = v)), "Sky color")), btn(T.skyColor ? "The day's own sky" : "Keep the day's own sky", () => apply({ ...clone(doc), theme: { ...Object.fromEntries(Object.entries(T).filter(([k]) => k !== "skyColor")) } }), { disabled: !T.skyColor })),
    ];
  }
  function groundRows() {
    const T = doc.theme;
    return [
      row(
        cfield("Ground", colour(T.ground?.top ?? "#3a4434", (v) => apply({ ...clone(doc), theme: { ...T, ground: { ...(T.ground ?? {}), top: v } } }), (v) => showTheme((th) => (th.ground = { ...(th.ground ?? {}), top: v })), "Ground")),
        cfield("Sea", colour(T.water ?? "#2a6f8f", (v) => setTheme("water", v), (v) => showTheme((th) => (th.water = v)), "Sea")),
        btn(T.water ? "No sea" : "A sea", () => setTheme("water", T.water ? null : "#2a6f8f")),
      ),
    ];
  }
  function colourRows() {
    const T = doc.theme;
    return [
      row(field("Style", select(T.style, STYLES.map((s) => [s, s === "rounded" ? "Rounded" : "Ribbon"]), (v) => setTheme("style", v)))),
      row(...[["accent", "Accent"], ["trim", "Neon trim"], ["building", "Walls"], ["roof", "Roofs"], ["stone", "Stone"], ["slate", "Slate"]].map(([k, l]) => cfield(l, colour(T[k], (v) => setTheme(k, v), (v) => showTheme((th) => (th[k] = v)), l)))),
    ];
  }
  function drawWorld() {
    body.append(
      ...(shared ? [] : [row(btn("✨ Describe it again", () => openStart({ kit, editor: api, spec, again: true }), { title: "Sendy drafts the whole world again from a few words (Undo brings this one back)" }), btn("🧭 Walk me through it", () => startSurvey(), { title: "Every part of your world, one at a time" }))]),
      field("World name", input(doc.name, (v) => apply({ ...clone(doc), name: v }))),
      field("About it", input(doc.about, (v) => apply({ ...clone(doc), about: v }), { type: "textarea", max: LIMITS.text })),
      ...skyRows(),
      ...colourRows(),
      ...groundRows(),
      btn("📍 Where visitors arrive: tap the ground", () => setArm({ spawn: true })),
      el("p.kit-ed-hint", spec.sandbox ? "This sandbox is kept in this browser. “Keep it” saves it as a world of your own, with a verified SendRH account." : `Its address: sendy.gg/${spec.word}. ${spec.status === "published" ? "Published: anyone can visit." : "Private: only you can see it."}`),
    );
  }

  // --- the walkthrough (survey.js): one part of the world at a time, with every option the editor has for it ---------
  const SURVEY_KEY = `kit.survey.${spec.slug ?? "sandbox"}`;
  let survey = null;
  let surveyAdd = false; // the step's palette, open
  function startSurvey(at = null) {
    let saved = null;
    try {
      saved = JSON.parse(sessionStorage.getItem(SURVEY_KEY) ?? "null");
    } catch {}
    survey = createSurvey(at === null ? saved ?? {} : { at, seen: saved?.seen ?? [] });
    noteBox.hidden = true;
    root.classList.remove("is-folded");
    enterStep();
  }
  const keepSurvey = () => {
    try {
      sessionStorage.setItem(SURVEY_KEY, JSON.stringify(survey.save()));
    } catch {}
  };
  /** A step begun: its first piece picked (see-through, ringed), the camera on what it's about. */
  function enterStep() {
    const st = survey.step;
    tab = "survey";
    keepSurvey();
    surveyAdd = false;
    filter = "";
    if (st.cat) cat = st.cat;
    if (arm) setArm(null);
    moving = false;
    const list = stepPieces(doc, st);
    sel = list.length && st.tab === "piece" && st.id !== "colours" ? { type: list[0].type, id: list[0].id } : null;
    const pts = (st.id === "buildings" ? list.slice(0, list.length - wallCount(doc)) : list).map(find).filter(Boolean);
    if (!pts.length || st.tab !== "piece") ov.reset();
    else {
      const xs = pts.map((o) => o.x), zs = pts.map((o) => o.z);
      const span = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...zs) - Math.min(...zs));
      ov.focus((Math.max(...xs) + Math.min(...xs)) / 2, (Math.max(...zs) + Math.min(...zs)) / 2, Math.max(30, span * 1.25 + 24));
    }
    mark();
    draw();
  }
  /** Out of the walkthrough without a word (another tab, a piece of another part): where you were is kept. */
  function pauseSurvey() {
    if (!survey) return;
    keepSurvey();
    survey = null;
    if (tab === "survey") tab = "add";
  }
  function leaveSurvey(done = false) {
    if (done) {
      try {
        sessionStorage.removeItem(SURVEY_KEY);
      } catch {}
    } else keepSurvey();
    survey = null;
    tab = "add";
    sel = null;
    mark();
    draw();
    if (done) notice({ title: "That's every part of your world!", text: "Change anything any time from the tabs, ask Sendy, or publish it when you're happy.", buttons: [{ label: "💬 Ask Sendy", run: () => askSendy() }] });
  }
  function drawSurvey() {
    const st = survey.step;
    const dots = el("div.kit-sv-dots");
    SURVEY.forEach((x, i) => {
      const d = btn(String(i + 1), () => (survey.go(i), enterStep()), { title: x.title });
      if (i === survey.at) d.classList.add("is-on"), d.setAttribute("aria-current", "step");
      else if (survey.seen.includes(x.id)) d.classList.add("is-seen");
      dots.append(d);
    });
    body.append(
      el("div.kit-sv-head", null, [el("small", `🧭 Step ${survey.at + 1} of ${SURVEY.length}`), el("h3", st.title), el("p", st.what)]),
      dots,
      el("div.kit-ed-row.kit-sv-nav", null, [btn("← Back", () => (survey.back(), enterStep()), { disabled: survey.first }), btn("Skip", () => (survey.skip(), enterStep()), { disabled: survey.last, title: "On to the next part (nothing here changes)" }), btn(survey.last ? "✓ Finish" : "Next →", () => (survey.last ? leaveSurvey(true) : (survey.next(), enterStep())), { primary: true })]),
    );
    if (st.id === "land") {
      drawIslands();
      body.append(el("h4", "Sea and ground"), ...groundRows(), el("p.kit-ed-hint", "Hills and flower and grass patches are in the Nature step (and the Add tab, under Nature)."));
    } else if (st.id === "sky") body.append(...skyRows());
    else if (st.id === "quest") drawQuest();
    else {
      if (st.id === "colours") body.append(...colourRows(), el("h4", "Pictures"), el("p.kit-ed-hint", "Pictures of your own go on a Picture on a stand, a Poster or a Picture banner (Kit buildings), on a building's screen (the Screens step) and on the welcome board."));
      surveyPieces(st);
    }
    body.append(btn("✕ Leave the walkthrough (what you changed stays)", () => leaveSurvey(false)));
  }
  /** A step about pieces: each one to pick (and edit, with the Piece tab's every option), and the palette to add more. */
  function surveyPieces(st) {
    const list = stepPieces(doc, st);
    if (list.length) {
      const chips = el("div.kit-sv-chips");
      for (const p of list.slice(0, 60)) {
        const on = sel?.id === p.id;
        const c = btn(p.name, () => {
          sel = { type: p.type, id: p.id };
          const it = find(sel);
          if (it) ov.focus(it.x, it.z, Math.max(24, (p.type === "npc" ? 2 : Math.max(...sizeOf(it.kind, it.ref).slice(0, 2)) * (it.s ?? 1)) * 2.4));
          mark();
          draw();
        }, { title: p.sub, primary: on });
        c.setAttribute("aria-pressed", String(on));
        chips.append(c);
      }
      body.append(chips);
      if (st.id === "buildings" && wallCount(doc)) body.append(el("p.kit-ed-hint", `The castle's ${wallCount(doc)} walls and towers are listed last.`));
    } else body.append(el("p.kit-ed-hint", st.id === "board" ? "This world has no welcome board: add one (Kit buildings → Welcome board)." : "None yet: add some from the palette below."));
    if (sel && list.some((p) => p.id === sel.id && p.type === sel.type)) drawPiece();
    if (st.cat || !list.length) {
      body.append(btn(surveyAdd ? "▾ Hide the palette" : "➕ Add more", () => ((surveyAdd = !surveyAdd), draw())));
      if (surveyAdd) drawAdd();
    }
  }

  let redrawLater = false;
  const typingHere = () => body.contains(document.activeElement) && /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName);
  body.addEventListener("focusout", () => setTimeout(() => redrawLater && !typingHere() && ((redrawLater = false), draw()), 0));
  function draw({ soft = false } = {}) {
    if (soft && typingHere()) return void (redrawLater = true); // (others' edits never wipe what you're typing)
    if (shown || showing) (shown = clone(doc)), show(shown); // (a colour shown but never picked: the world as it's made)
    body.replaceChildren();
    for (const t of tabs.children) t.setAttribute("aria-selected", String(t.dataset.tab === tab));
    if (tab === "history") {
      const mine = body;
      together?.drawHistory(body, () => body === mine && tab === "history" && draw());
      return;
    }
    if (tab === "diamond") {
      const mine = body;
      import("./diamond.js")
        .then((m) => body === mine && tab === "diamond" && m.drawDiamond(body, { kit, spec, apply: (next) => apply(next, { record: false }), get doc() { return doc; } })) // (on-chain steps aren't undone)
        .catch((e) => body.append(el("p.kit-ed-hint", `The diamond tools couldn't load: ${e.message}`)));
      return;
    }
    if (tab === "survey" && survey) return drawSurvey();
    ({ add: drawAdd, piece: drawPiece, islands: drawIslands, quest: drawQuest, world: drawWorld })[tab === "survey" ? "add" : tab]();
  }
  draw();

  // --- stopping ---------------------------------------------------------------------------------------------------
  let stopping = null;
  function stop() {
    return (stopping ??= stopNow());
  }
  async function stopNow() {
    await queue;
    await together?.stop();
    clearInterval(presenceTimer);
    if (state !== "saved") await save();
    removeEventListener("pointerdown", onDown, grab);
    removeEventListener("pointermove", onMove, grab);
    removeEventListener("pointerup", onUp, grab);
    removeEventListener("pointercancel", onUp, grab);
    removeEventListener("wheel", onWheel, grab);
    removeEventListener("resize", onResize);
    kit.focus(null);
    kit.ui.root.querySelector(".kit-helper")?.remove();
    if (survey) keepSurvey();
    kit.root.remove(ring);
    ring.geometry.dispose();
    pics?.dispose();
    for (const [id, p] of bodies) p.then((m) => m && own(id.split(".")[0]) && m.traverse((o) => o.geometry?.dispose()));
    root.remove();
    document.documentElement.classList.remove("kit-editing");
    kit.editor = null;
    // your Sendling where it stood, or the nearest spot free now (something built there, the ground gone); then down to it
    const spot = freeSpot(meta.colliders, startAt) ?? freeSpot(meta.colliders, { x: doc.spawn.x, y: 0, z: doc.spawn.z });
    player.state.frozen = frozeWas;
    // (moved off its spot: facing what was built there, so the camera behind it is out in the open)
    const moved = spot && Math.hypot(spot.x - startAt.x, spot.z - startAt.z) > 0.25;
    if (spot) player.place(spot.x, spot.y + 0.05, spot.z, moved ? Math.atan2(startAt.x - spot.x, startAt.z - spot.z) : startAt.yaw);
    meta.cam?.snap?.(player);
    await ov.close();
    history.replaceState({ ...(history.state ?? {}), kitEdit: false }, "", location.pathname + location.search);
    kit.onEditorStop?.();
  }
  // a community world: changes go out as edits, everyone else's come in (together.js)
  const together = shared
    ? startTogether({
        spec,
        getDoc: () => doc,
        onRemote(next, { ground }) {
          doc = clone(next);
          const target = doc;
          queue = queue.then(() => kit.setDoc(target, { ground })).catch((e) => console.error("the world couldn't take others' edits", e));
          if (sel && !find(sel)) sel = null;
          mark();
          draw({ soft: true });
        },
        onStatus: (st, text) => setStatus(st, text ?? undefined),
        selected: () => (sel ? `${sel.type === "npc" ? "npc" : "object"}:${sel.id}` : null),
      })
    : null;
  const presenceTimer = shared ? setInterval(() => (presence.textContent = together.editing.length ? `👥 Building now: ${together.editing.join(", ")}` : ""), 2000) : 0;
  if (shared) setStatus("saved", "Built together: every change is saved for everyone");
  const api = {
    get doc() {
      return doc;
    },
    escape() {
      if (typingHere()) return document.activeElement.blur(), true; // (Esc in a field: out of the field, not the editor)
      if (arm) return setArm(null), true;
      if (moving) return (moving = false), draw(), true;
      if (sel) return (sel = null), mark(), draw(), true;
      if (survey) return leaveSurvey(false), true;
      stop(); // (Esc with nothing else to let go of: done editing)
      return true;
    },
    stop,
    save,
    add,
    select: (s) => ((sel = s), tab !== "survey" && (tab = "piece"), mark(), draw()),
    /** Opens a tab, or finds a piece ("quirk:gong") in the palette: what Ask Sendy's buttons do (nothing is placed). */
    open({ tab: t = null, piece = null } = {}) {
      const i = piece ? piece.indexOf(":") : -1;
      if (i > 0) {
        const kind = piece.slice(0, i), ref = piece.slice(i + 1);
        pauseSurvey();
        (cat = kind), (filter = nameOf(kind, ref).toLowerCase()), (tab = "add");
      } else if (t === "survey") return startSurvey();
      else if (t && t !== "none") {
        pauseSurvey();
        tab = t === "diamond" && shared ? "add" : t;
      }
      root.classList.remove("is-folded");
      draw();
    },
    /** The walkthrough, from step `at` (or where it was left). */
    survey: (at = null) => startSurvey(at),
    get surveying() {
      return survey ? { at: survey.at, id: survey.step.id, seen: survey.seen } : null;
    },
    notice,
    ask: () => askSendy(),
    reset: () => ov.reset(),
    /** What's under (clientX, clientY) from above: { type, id } | null. */
    pick: (cx, cy) => pickAt(cx, cy),
    get selected() {
      return sel;
    },
    apply,
  };
  kit.editor = api;
  // the game's side sheet (the daily check-in pops up on a day's first visit) sits where the editor does: one at a time
  import("../engine/hud.js").then((m) => m.closeSheet(true)).catch(() => {});
  // a new world: "Describe it" or "Start blank" (start.js), once
  if (!shared && isFresh(doc) && !started(spec.slug ?? "sandbox")) setTimeout(() => kit.editor === api && openStart({ kit, editor: api, spec }), 300);
  addEventListener("beforeunload", (e) => {
    if (kit.editor && state === "dirty") e.preventDefault();
  });
  return api;
}
