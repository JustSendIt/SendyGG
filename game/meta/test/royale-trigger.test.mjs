// Send Royale's trigger and healing (owner, 2026-12-23): aim and shoot at the same time on every device
// (royale/trigger.js), and one press to heal or shield up (royale/heal.js, the server's use and stop).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { catalogueOf } from "../../public/js/meta/royale/map.js";
import { GUNS, ITEMS } from "../../public/js/meta/royale/arsenal.js";
import { ITEM_KEYS, bestFor, nextFor, quick, usable, whyNot } from "../../public/js/meta/royale/heal.js";
import { createMatch } from "../royale-match.mjs";

const GAME = path.join(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (f) => JSON.parse(readFileSync(path.join(GAME, "public/models/meta", f), "utf8"));
const CAT = catalogueOf(read("manifest.json").landmarks, read("rooms.json"), read("royale-shells.json"));

// ---- a page small enough for the trigger: events, a canvas, the touch buttons, a gamepad ----
class El extends EventTarget {
  constructor() {
    super();
    Object.assign(this, { dataset: {}, style: {}, hidden: false, attrs: {}, kids: [] });
    const set = new Set();
    this.classList = { add: (c) => set.add(c), remove: (c) => set.delete(c), contains: (c) => set.has(c), toggle: (c, on = !set.has(c)) => (on ? set.add(c) : set.delete(c), on) };
  }
  setAttribute(k, v) { this.attrs[k] = v; }
  append(...k) { this.kids.push(...k); }
  remove() {}
  setPointerCapture() {}
  getBoundingClientRect() { return { left: 0, top: 0, width: 112, height: 112 }; }
  querySelector() { return new El(); }
}
const win = new EventTarget(), store = new Map();
let coarse = false;
Object.assign(globalThis, {
  addEventListener: win.addEventListener.bind(win),
  removeEventListener: win.removeEventListener.bind(win),
  matchMedia: () => ({ get matches() { return coarse; } }),
  document: { createElement: () => new El(), querySelector: () => null, pointerLockElement: null, body: new El(), activeElement: null },
  localStorage: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) },
});
const { autoFires, createTrigger, onFoe } = await import("../../public/js/meta/royale/trigger.js");
const ev = (type, o = {}) => Object.assign(new Event(type, { cancelable: true }), o);

/** A fight: a gun in hand, foes, and every shot asked for. */
function fight({ gun = "assault", foes = [], touch = false } = {}) {
  coarse = touch;
  store.clear();
  const canvas = new El(), shots = [], calls = [], state = { touch, pad: false, padB: null };
  const S = { trigger: false, ads: false, burstLeft: 0, nextShot: 0, mags: [30, 0, 0, 0, 0], me: { alive: true, cur: 0, using: null, reload: 0, slots: [{ id: gun }] } };
  let up = true;
  const meta = {
    engine: { renderer: { domElement: canvas } },
    cam: { aiming: true, aim: () => ({ origin: { x: 0, y: 1.6, z: 0 }, dir: { x: 0, y: 0, z: -1 } }) },
    player: { pos: { x: 0, y: 0, z: 0 } },
    interact: { current: null },
    controls: { state, live: true, modeButtons: (list) => ({ buttons: list.map((d) => { const b = new El(); b.addEventListener("pointerdown", (e) => d.down?.(e)); b.addEventListener("pointerup", () => d.up?.()); return b; }), off() {} }) },
  };
  const fire = (t) => { if (S.me.using || t < S.nextShot) return; const G = GUNS[gun]; shots.push({ ads: S.ads }); S.nextShot = t + 60 / G.rpm; if (!G.auto) S.trigger = false; };
  const trig = createTrigger({
    meta, S, W: { clear: (a, b) => !foes.some((f) => f.wall && f.x === b.x) }, layer: new El(), fight: () => up, gun: () => GUNS[gun], foes: () => foes, fire,
    press: () => calls.push("press"), reload: () => calls.push("reload"), cycle: (n) => calls.push(`cycle${n}`), pads: { left: () => calls.push("heal"), right: () => calls.push("shield") },
  });
  trig.update(0.016);
  return {
    S, trig, shots, calls, state, meta, canvas,
    mouse: (type, button, buttons = 0) => (type === "mousedown" ? canvas : win).dispatchEvent(ev(type, { button, buttons })),
    key: (type, code) => win.dispatchEvent(ev(type, { code })),
    pad: (...on) => { state.padB = Array.from({ length: 17 }, (_, i) => on.includes(i)); trig.update(0.016); },
    out: () => ((up = false), trig.update(0.016)),
  };
}

test("royale trigger: a mouse aims and shoots at once: the left button counts under a held right, and lets go under it too", () => {
  const f = fight();
  f.mouse("mousedown", 2, 2);
  assert.ok(f.S.ads, "right held: the sights are up");
  f.mouse("mousedown", 0, 3); // (no pointerdown comes for this one in a browser)
  assert.ok(f.S.trigger && f.shots.length === 1 && f.shots[0].ads, "the left fires, down the sights");
  f.mouse("mouseup", 0, 2);
  assert.ok(!f.S.trigger && f.S.ads, "left up: the firing stops, the sights stay");
  f.mouse("mouseup", 2, 0);
  assert.ok(!f.S.ads);
  // let go outside the window: the next move says so
  f.mouse("mousedown", 0, 1);
  f.mouse("mousemove", 0, 0);
  assert.ok(!f.S.trigger, "no button down any more: it stops");
  f.trig.dispose();
});

test("royale trigger: a trackpad: F shoots while held, Q brings the sights up and down; leaving the window lets go", () => {
  const f = fight();
  f.key("keydown", "KeyQ");
  assert.ok(f.S.ads);
  f.key("keydown", "KeyF");
  assert.ok(f.S.trigger && f.shots[0].ads, "aimed and firing, no mouse button touched");
  f.key("keyup", "KeyF");
  assert.ok(!f.S.trigger && f.S.ads);
  f.key("keydown", "KeyQ");
  assert.ok(!f.S.ads);
  f.key("keydown", "KeyF");
  win.dispatchEvent(ev("blur"));
  assert.ok(!f.S.trigger, "nothing is left held");
  // a menu over the world: its keys aren't shots
  f.meta.controls.live = false;
  f.key("keydown", "KeyF");
  assert.ok(!f.S.trigger);
  f.trig.dispose();
});

test("royale trigger: a gamepad: LT aims, RT shoots, Y and LB change weapon, X reloads with nothing here, the D-pad heals", () => {
  const f = fight();
  f.pad(6);
  assert.ok(f.S.ads);
  f.pad(6, 7);
  assert.ok(f.S.trigger && f.S.ads && f.shots.length === 1);
  f.pad(6);
  assert.ok(!f.S.trigger && f.S.ads, "RT up: still aimed");
  f.pad();
  assert.ok(!f.S.ads);
  for (const b of [3, 4, 14, 15, 2]) f.pad(b), f.pad();
  assert.deepEqual(f.calls.filter((c) => c !== "press"), ["cycle1", "cycle-1", "heal", "shield", "reload"]);
  f.meta.interact.current = { id: "chest" };
  f.pad(2);
  assert.equal(f.calls.filter((c) => c === "reload").length, 1, "something here: X is its prompt, not a reload");
  f.trig.dispose();
});

test("royale trigger: an automatic held through a reload goes on firing; going out lets everything go", () => {
  const f = fight();
  f.mouse("mousedown", 0, 1);
  f.S.trigger = false; // (an empty magazine: the mode stops it and reloads)
  f.S.mags[0] = 0;
  f.S.me.reload = 1;
  f.trig.update(0.016);
  assert.ok(!f.S.trigger, "not while it reloads");
  f.S.me.reload = 0;
  f.S.mags[0] = 30;
  f.trig.update(0.016);
  assert.ok(f.S.trigger, "the finger never left it");
  f.out();
  assert.ok(!f.S.trigger && !f.trig.firing);
  f.trig.dispose();
});

test("royale trigger: AUTO fires by touch while the crosshair is on a foe in plain sight and in range, and only then", async () => {
  const on = { x: 0, y: 1.1, z: -20 }, aside = { x: 3, y: 1.1, z: -20 }, far = { x: 0, y: 1.1, z: -200 };
  const cam = { origin: { x: 0, y: 1.6, z: 0 }, dir: { x: 0, y: 0, z: -1 } }, me = { x: 0, y: 0, z: 0 };
  assert.ok(onFoe(cam, [on], GUNS.assault, me));
  assert.ok(!onFoe(cam, [aside], GUNS.assault, me), "beside the crosshair");
  assert.ok(!onFoe(cam, [far], GUNS.smg ?? GUNS.pump, me), "past the gun's range");
  assert.ok(!onFoe(cam, [on], GUNS.assault, me, () => false), "behind a wall");
  assert.ok(autoFires(GUNS.assault, false) && !autoFires(GUNS.bolt, false) && autoFires(GUNS.bolt, true), "a sniper's only with the scope up");
  const launcher = Object.values(GUNS).find((G) => G.cls === "launcher");
  assert.ok(!autoFires(launcher, true), "never a launcher");

  const run = async (o, ms = 260, before = () => {}) => {
    const f = fight(o);
    before(f);
    for (const t0 = performance.now(); performance.now() - t0 < ms; ) f.trig.update(0.016), await new Promise((r) => setTimeout(r, 16));
    f.trig.dispose();
    return f;
  };
  assert.ok((await run({ foes: [on], touch: true })).S.trigger, "on a foe: the gun's going");
  assert.ok(!(await run({ foes: [aside], touch: true })).S.trigger);
  assert.ok(!(await run({ foes: [on], touch: false })).S.trigger, "a mouse shoots for itself");
  assert.ok(!(await run({ foes: [on], touch: true }, 260, (f) => (f.S.me.using = { id: "bandage" }))).S.trigger, "never while you heal");
  assert.ok(!(await run({ foes: [on], touch: true }, 260, (f) => (f.trig.auto = false))).S.trigger, "turned off, it's off");
  const semi = await run({ gun: "service", foes: [on], touch: true }, 1000);
  assert.ok(semi.shots.length >= 2 && semi.shots.length <= 6, `a pistol, a person's finger on it (${semi.shots.length} in a second)`);
  // off the foe: it stops
  const foes = [on], f = fight({ foes, touch: true });
  for (let k = 0; k < 10; k++) f.trig.update(0.016);
  assert.ok(f.S.trigger);
  foes.length = 0;
  for (let k = 0; k < 10; k++) f.trig.update(0.016);
  assert.ok(!f.S.trigger, "they've gone from under it");
  f.trig.dispose();
});

test("royale heal: one key picks your best, says why when it can't, and shows how many you have", () => {
  const me = (hp, sh, items = {}) => ({ hp, sh, items });
  assert.equal(bestFor("hp", me(30, 0, { bandage: 3, medkit: 1 })), "medkit", "badly hurt: the big one");
  assert.equal(bestFor("hp", me(60, 0, { bandage: 3, medkit: 1 })), "bandage");
  assert.equal(bestFor("hp", me(80, 0, { bandage: 3, medkit: 1 })), "medkit", "past what a bandage can do");
  assert.equal(bestFor("hp", me(100, 0, { crystalbrew: 1 })), null, "full health: the brew isn't spent on the shield");
  assert.equal(bestFor("sh", me(100, 0, { shieldcell: 2, shieldjar: 1 })), "shieldcell");
  assert.equal(bestFor("sh", me(100, 50, { shieldcell: 2, shieldjar: 1 })), "shieldjar");
  // one press goes on to full: cells to 50, then the big one; a thing's own key only more of itself; a brew never by itself
  assert.equal(nextFor("sh", "shieldcell", me(100, 25, { shieldcell: 1, shieldjar: 1 })), "shieldcell");
  assert.equal(nextFor("sh", "shieldcell", me(100, 50, { shieldcell: 1, shieldjar: 1 })), "shieldjar");
  assert.equal(nextFor(null, "shieldcell", me(100, 50, { shieldcell: 1, shieldjar: 1 })), null);
  assert.equal(nextFor("hp", "bandage", me(75, 0, { crystalbrew: 1 })), null);
  assert.equal(nextFor("hp", "medkit", me(100, 0, { medkit: 1, bandage: 2 })), null, "full: it stops");
  assert.equal(whyNot("hp", me(100, 0, { bandage: 1 })), "Your health is full");
  assert.equal(whyNot("hp", me(80, 0, { bandage: 1 })), "Bandages heal up to 75");
  assert.equal(whyNot("hp", me(40, 0)), "Nothing to heal with yet");
  assert.equal(whyNot("sh", me(100, 50, { shieldcell: 1 })), "Shield Cells fill up to 50");
  assert.match(whyNot("medkit", me(40, 0)), /^No /);
  assert.deepEqual(quick("hp", me(30, 0, { bandage: 3 })), { id: "bandage", n: 3, ready: true, want: true });
  assert.equal(quick("hp", me(30, 0, { bandage: 3, medkit: 1, shieldcell: 2 })).n, 4, "every press you have, not only the first kind");
  assert.deepEqual(quick("sh", me(30, 0, {})), { id: null, n: 0, ready: false, want: false });
  // each thing its own key, none of them a weapon's
  const keys = Object.values(ITEM_KEYS);
  assert.equal(new Set(keys).size, keys.length);
  assert.ok(keys.every((k) => !"12345".includes(k)) && Object.keys(ITEM_KEYS).every((id) => ITEMS[id]));
  // the page's "can I" is the server's
  const M = createMatch({ id: "heal", seed: 4242, catalogue: CAT, people: [{ pid: "me", name: "Me" }] }), p = M.players.get("me");
  p.state = "ground";
  for (const id of Object.keys(ITEM_KEYS)) for (const [hp, sh] of [[100, 100], [100, 0], [75, 50], [40, 20], [80, 60]]) {
    Object.assign(p, { hp, sh, using: null });
    p.items = { [id]: 1 };
    M.input("me", { t: "use", id });
    assert.equal(Boolean(p.using), usable(id, p), `${id} at ${hp} + ${sh}`);
  }
});

test("royale heal: the server gives a runner a moment to slow down, puts it away when asked, and a shot goes straight after", () => {
  const M = createMatch({ id: "heal2", seed: 4242, catalogue: CAT, people: [{ pid: "me", name: "Me" }] }), me = M.players.get("me");
  const city = M.map.places.find((p) => p.kind === "city"), y = M.map.heightAt(city.x, city.z);
  const stand = (spd) => Object.assign(me, { state: "ground", x: city.x, y, z: city.z, spd, hp: 40, safe: M.t + 60 });
  stand(8.8);
  me.items.bandage = 3;
  me.slots[0] = { id: "assault", rarity: 0, mag: 30 };
  M.input("me", { t: "use", id: "bandage" });
  for (let k = 0; k < 9; k++) stand(8.8), M.tick(1 / 30);
  assert.ok(me.using, "0.3 s in, still slowing down: it holds");
  for (let k = 0; k < 20; k++) stand(8.8), M.tick(1 / 30);
  assert.equal(me.using, null, "still running after that: put away");
  assert.equal(me.items.bandage, 3, "and not spent");
  stand(0);
  M.input("me", { t: "use", id: "bandage" });
  assert.ok(me.using);
  M.input("me", { t: "shot", o: [me.x, me.y + 1.5, me.z], d: [1, 0, 0] });
  assert.equal(me.slots[0].mag, 30, "no shot with your hands full");
  M.input("me", { t: "stop" });
  assert.equal(me.using, null);
  M.input("me", { t: "shot", o: [me.x, me.y + 1.5, me.z], d: [1, 0, 0] });
  assert.equal(me.slots[0].mag, 29, "put away: the shot goes at once");
  M.input("me", { t: "stop" }); // (nothing to stop: nothing happens)
  M.input("me", { t: "use", id: "bandage" });
  for (let k = 0; k < 95; k++) stand(0), (me.hp = 40), M.tick(1 / 30);
  assert.equal(me.items.bandage, 2, "left alone, it's used");
});

test("royale: every word a match answers is let through to it, and every word the page says has someone to hear it", () => {
  const read = (f) => readFileSync(new URL(`../../${f}`, import.meta.url), "utf8");
  const cases = (src) => [...src.matchAll(/case "([a-z]+)"/g)].map((m) => m[1]);
  const server = read("meta/royale.mjs");
  const ops = new Set([...server.match(/const MATCH_OPS = new Set\(\[(.*?)\]\)/s)[1].matchAll(/"([a-z]+)"/g)].map((m) => m[1]));
  for (const f of ["meta/royale-match.mjs", "meta/arena-match.mjs"]) {
    const src = read(f), at = src.indexOf("switch (msg.t)"), said = cases(src.slice(at, src.indexOf("tick(dt)", at)));
    assert.ok(said.length >= 5, f);
    for (const t of said) assert.ok(ops.has(t), `${f} answers "${t}", and royale.mjs drops it`);
  }
  const heard = new Set([...ops, ...cases(server)]);
  for (const f of ["game.js", "arena-game.js", "hud.js"]) {
    for (const [, t] of read(`public/js/meta/royale/${f}`).matchAll(/net\.send\(\{ t: "([a-z]+)"/g)) assert.ok(heard.has(t), `${f} says "${t}" to nobody`);
  }
});
