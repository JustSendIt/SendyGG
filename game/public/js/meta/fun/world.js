// The fun on the way, in the 3D world (UNIVERSE.md §4): puts the Send Blocks,
// shards, save crystals and Glitchling grass into the mounted world, runs them
// each frame (a frame loop of its own that rests whenever the world does),
// talks to the server (progress.js), and plays the beats: shards flying to the
// HUD, a star popping over your head, the "!" before a battle, waking up at
// your save crystal after fainting, Sendy's word to a guest that nothing saves
// without a Send ID. Retro mode's CRT pass sits on the world's composer.
import * as THREE from "three";
import { NET } from "../../chain.js";
import { P, save } from "../../state.js";
import { REGIONS } from "../../engine/locations.js";
import { getSendId, isGuest } from "../../engine/guest.js";
import { reducedMotion } from "../../engine/loop.js";
import { curtain } from "../../engine/breath.js";
import { fileUrl, getManifest, instantiate, loadGLB } from "../assets.js";
import { Menu, panelIsOpen } from "../menu.js";
import { openSeasonPass, readSeason, seasonWords } from "./clock.js";
import { buildGrass } from "./grass.js";
import { createFunHud } from "./hud.js";
import { openShards } from "./panels.js";
import { ST, encounter, hitBlock, markSeen, onProgress, refresh, starName, takeShard, worldItems, dayRolled } from "./progress.js";
import { attachCubes } from "./cubes.js";
import { attachRetro } from "./retro.js";
import { play } from "./sounds.js";
import { buildThings, toScreen } from "./things.js";
import { round2 as round } from "../../helpers.js";

const respawnKey = () => `meta.fun.respawn.${NET.id}`;
const music = () => import("../../engine/music.js").then((m) => m.Music).catch(() => null);

/** Attaches the fun to a mounted world. Returns its API (also window.metaFun, for tests and the console). */
export async function attachFun(world, { retroOn = false } = {}) {
  const items = await worldItems();
  await refresh().catch(() => null);
  const layer = world.host.querySelector(".meta-layer");
  const hud = createFunHud(layer, { onSeason: openSeasonPass, onShards: openShards, onStars: openShards });
  const S = { battling: false, noticed: false, bonkAt: 0, seasonAt: 0, starObj: null, starT: 0 };

  const things = await buildThings(world, items, { onBlock, onShard, onCrystal });
  const avoid = [...things.shards.map((s) => ({ x: s.x, z: s.z, r: 2 })), ...things.crystals.map((c) => ({ x: c.x, z: c.z, r: 3.5 })), ...things.blocks.map((b) => ({ x: b.x, z: b.z, r: 2.5 }))];
  // the quirks (quirks.js) are planned first, so the grass keeps clear of their ground
  const quirkPlan = await import("./quirks.js").then((m) => m.planFor(world, things)).catch(() => null);
  if (quirkPlan?.ground) avoid.push(...quirkPlan.ground);
  // and of the launch pads (public/meta/sky.json `pads`): tall grass stood over Send Town's
  const sky = await fetch("/meta/sky.json", { cache: "no-store" }).then((r) => r.json()).catch(() => null);
  for (const q of sky?.pads?.list ?? []) avoid.push({ x: q.p[0], z: q.p[2], r: (sky.pads.r ?? 3.2) + 1.5 });
  // and of the sports' stadiums (sports/arenas-draw.js): no tall grass on a pitch or through the stands
  for (const q of world.layout.arenas ?? []) avoid.push({ x: q.x, z: q.z, r: q.r + 2 });
  const sync = () => {
    things.sync(ST);
    hud.setCounts({ shards: ST.shards, stars: ST.stars.length });
  };
  sync();
  await curtain(); // (nobody sees the tall grass and the quirks from behind the loading screen: engine/breath.js)
  const grass = await buildGrass(world, items, { avoid, onStir: (patch) => stir(patch) });
  const cubes = attachCubes(world, { things, hud, layer, floatAt });
  const retro = attachRetro(world);
  retro.set(retroOn);

  const offProgress = onProgress(sync);
  sync();

  // --- the season pill -------------------------------------------------------------------------------------
  async function season() {
    S.seasonAt = performance.now();
    const w = seasonWords(await readSeason());
    hud.setSeason(w);
    if (w) Menu.register("season", { open: openSeasonPass, label: "Season Pass", sub: w.label });
  }
  season();

  // --- beats ---------------------------------------------------------------------------------------------------
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  /** A word to the screen at a spot in the world (Saved!, +3, Back tomorrow). */
  function floatAt(x, y, z, text, kind = "") {
    const pt = toScreen(world, x, y, z), r = layer.getBoundingClientRect();
    const el = document.createElement("span");
    el.className = `fun-float${kind ? ` fun-float-${kind}` : ""}`;
    el.textContent = text;
    el._at = { x, y, z }; // (right there, in VR: vr/floats.js)
    el.style.left = `${pt.x - r.left}px`;
    el.style.top = `${pt.y - r.top}px`;
    layer.append(el);
    setTimeout(() => el.remove(), 1500);
  }
  /** Once a session: a guest's progress stays in this browser. */
  function guestNotice() {
    if (S.noticed) return;
    if (cubes.out || performance.now() - cubes.gaveAt < 8000) return void setTimeout(guestNotice, 3000); // (never over a chase or its prize)
    S.noticed = true;
    try {
      if (sessionStorage.getItem("meta.fun.guestNote")) return;
      sessionStorage.setItem("meta.fun.guestNote", "1");
    } catch {}
    hud.say(`Nice one! Heads up: you're playing as a guest, so your shards and catches stay in this browser. ${isGuest() ? "Sign up free" : "Get a Send ID"} and you can bring them along.`, { ms: 9000, actions: [[isGuest() ? "🆔 Sign up free" : "🆔 Get a Send ID", () => getSendId(), isGuest() ? "Make your free account and Send ID: one screen, no wallet needed" : "The Send ID Office, where your Send ID is made"]] });
  }
  /** A star: a gold star pops over your head with a fanfare, and flies to the HUD. */
  let starGlb = null;
  async function starPop(star) {
    play("star");
    const pp = world.player.pos;
    world.fx.sparks(pp.x, pp.y + 2.4, pp.z, "#ffb340", 30);
    const e = getManifest().props?.star;
    starGlb ??= e?.file ? await loadGLB(fileUrl(e.file)) : null;
    hud.starBanner("A star!", starName(star), { drawn: !starGlb || reducedMotion() });
    if (starGlb) {
      S.starObj?.removeFromParent();
      S.starObj = instantiate(starGlb, { shadows: false });
      S.starObj.scale.setScalar(0.01);
      world.scene.add(S.starObj);
      S.starT = 1.8;
    }
    setTimeout(() => hud.fly("star", toScreen(world, pp.x, pp.y + 2.6, pp.z), 1), 900);
  }

  // --- Send Blocks ---------------------------------------------------------------------------------------------
  async function onBlock(b) {
    const top = { x: b.x, y: b.y + 1.3, z: b.z };
    dayRolled();
    // an item with a power every time (cubes.js); shards the first time each day
    const popped = cubes.pop(b);
    if (b.spent || b.busy) {
      if (!popped) play("bonk");
      if (!popped && performance.now() - S.bonkAt > 4000) {
        S.bonkAt = performance.now();
        floatAt(top.x, top.y + 0.4, top.z, cubes.out ? "Catch the one that's out first!" : "Give it a moment", "info");
      }
      return;
    }
    b.busy = true;
    play("bling");
    world.fx.sparks(top.x, top.y, top.z, "#c6f000", 18);
    try {
      const r = await hitBlock(b.id);
      if (r.already) {
        play("bonk");
        floatAt(top.x, top.y + 0.4, top.z, "Already bopped today", "info");
        return;
      }
      play("spill", { n: r.shards });
      world.fx.sparks(top.x, top.y + 0.2, top.z, "#9fe0ff", 14 + r.shards * 4);
      floatAt(top.x, top.y + 0.6, top.z, r.shards >= 5 ? `+${r.shards} Jackpot!` : `+${r.shards}`, r.shards >= 5 ? "gold" : "gem");
      hud.fly("shard", toScreen(world, top.x, top.y, top.z), r.shards);
      if (!r.saved) guestNotice();
    } catch (e) {
      floatAt(top.x, top.y + 0.4, top.z, e?.status === 429 ? "Easy there: give it a sec" : e?.body?.notHere ? "Walk a few steps, then bop it again" : "The block didn't answer", "info");
    } finally {
      b.busy = false;
    }
  }

  // --- shards -----------------------------------------------------------------------------------------------------
  async function onShard(sh) {
    sh.busy = true;
    try {
      const r = await takeShard(sh.id);
      things.take(sh);
      if (r.already) return;
      play(sh.hidden ? "secret" : "shard");
      world.fx.sparks(sh.x, sh.y, sh.z, "#9fe0ff", 20);
      world.fx.sparks(sh.x, sh.y, sh.z, "#ffffff", 6);
      floatAt(sh.x, sh.y + 0.8, sh.z, sh.hidden ? "Secret shard!" : "+1", sh.hidden ? "gold" : "gem");
      hud.fly("shard", toScreen(world, sh.x, sh.y, sh.z), 1);
      if (r.star) setTimeout(() => starPop(r.star), 700);
      if (!r.saved) guestNotice();
    } catch (e) {
      sh.retryAt = performance.now() + 4000;
      // (the server counts a find only once the world has seen you walk here: itemspots.mjs)
      if (e?.body?.notHere) floatAt(sh.x, sh.y + 0.8, sh.z, "Walk a few steps, then touch it again", "info");
    } finally {
      sh.busy = false;
    }
  }

  // --- save crystals ------------------------------------------------------------------------------------------------
  function onCrystal(c, pressed) {
    things.saved(c);
    play("save");
    world.fx.sparks(c.x, c.y + 2.2, c.z, "#c6f000", 24);
    world.fx.sparks(c.x, c.y + 2.2, c.z, "#9fe0ff", 16);
    // you wake up here after fainting: a step toward you from the crystal
    const pp = world.player.pos;
    const dx = pp.x - c.x, dz = pp.z - c.z, d = Math.hypot(dx, dz) || 1;
    const spot = { x: c.x + (dx / d) * 2.2, z: c.z + (dz / d) * 2.2, ry: Math.atan2(-dx, -dz), crystal: c.id, region: c.region };
    try {
      localStorage.setItem(respawnKey(), JSON.stringify(spot));
    } catch {}
    // the game's own save, with your spot by the crystal
    P.meta3d = { ...(P.meta3d ?? {}), p: [round(spot.x), 0, round(spot.z)], ry: round(spot.ry), at: Date.now(), crystal: c.id };
    save();
    floatAt(c.x, c.y + 3.4, c.z, "Saved ✓", "save");
    if (pressed) hud.say("Game saved. If a battle knocks you out, you'll wake up right here.", { ms: 3500 });
  }
  function respawnSpot() {
    try {
      const s = JSON.parse(localStorage.getItem(respawnKey()) || "null");
      if (s && world.colliders.ground(s.x, s.z, 1, 2) > -Infinity) return s;
    } catch {}
    return { ...world.layout.launchpad.spawn };
  }
  function wakeUp() {
    const s = respawnSpot();
    const from = world.player.pos.clone();
    world.player.place(s.x, 0.6, s.z, s.ry ?? 0);
    world.bus.emit("respawn", { from, p: world.player.pos });
  }

  // --- the grass stirs: "!", a signed encounter, the battle ------------------------------------------------------------
  async function stir(patch) {
    if (S.battling) return;
    S.battling = true;
    grass.paused = true;
    world.controls.hold("battle");
    world.player.stop();
    play("alert");
    const pp = world.player.pos;
    const bang = document.createElement("span");
    bang.className = "fun-bang";
    bang.textContent = "!";
    const tag = world.labels.add({ anchor: new THREE.Vector3(pp.x, pp.y + 2.5, pp.z), el: bang, far: 1e4, priority: 9 });
    tag.force = true;
    let enc = null;
    try {
      [enc] = await Promise.all([encounter(patch.region), wait(reducedMotion() ? 150 : 650)]);
    } catch (e) {
      hud.say(e?.status === 429 ? "The grass needs a moment to settle. Give it a little while." : "Whatever it was slipped away. Try again in a moment.", { ms: 4000 });
      grass.rest(e?.status === 429 ? 25 : 8);
    }
    tag.remove();
    if (!enc) {
      world.controls.release("battle");
      grass.paused = false;
      S.battling = false;
      return;
    }
    const species = items.species.get(enc.species) ?? { id: enc.species, name: enc.name, type: enc.type, rarity: enc.rarity, regions: [patch.region] };
    markSeen(species.id);
    const M = await music();
    M?.play("battle", { intensity: 1.3, fadeMs: 400 });
    let out = { result: "error" };
    try {
      const { openBattle } = await import("./battle.js");
      out = await openBattle({ enc, species, colors: tintsOf(world.avatar), look: world.avatar, retro: retro.on, guest: ST.guest, name: P.name || "You" });
    } catch (e) {
      console.warn("the battle could not open", e);
      Menu.closePanel();
    } finally {
      M?.play(world.layout?.regions?.[world.region]?.music ?? REGIONS[world.region]?.music ?? "title", { intensity: 0.2, fadeMs: 900 });
      world.controls.release("battle");
      grass.paused = false;
      grass.rest(out.result === "ran" ? 4 : 7);
      S.battling = false;
    }
    world.host.focus({ preventScroll: true });
    if (out.result === "fainted") wakeUp();
    if (out.caught && !out.saved) guestNotice();
    if (out.star) setTimeout(() => starPop(out.star), 400);
    if (out.result === "caught" && !Menu.isOpen()) hud.say(`${species.name} joined your Glitchdex!`, { ms: 3500, face: `/img/meta/portraits/${species.id}-happy.png`, who: species.name });
  }

  // --- each frame (resting whenever the world is) ----------------------------------------------------------------------
  let raf = 0, last = 0, t = 0;
  function frame(now) {
    raf = requestAnimationFrame(frame);
    const f = world.flags;
    const dt = last ? Math.min(0.05, (now - last) / 1000) : 1 / 60;
    last = now;
    if (!f.visible || !f.running || f.under || Menu.isOpen() || panelIsOpen()) return;
    t += dt;
    const reduced = reducedMotion();
    things.update(dt, t, reduced);
    cubes.update(dt, t, reduced);
    grass.update(dt, t, reduced);
    retro.tick(t);
    if (S.starObj) {
      S.starT -= dt;
      const k = 1 - Math.max(0, S.starT) / 1.8, pp = world.player.pos;
      S.starObj.position.set(pp.x, pp.y + 2.25 + k * 0.9, pp.z);
      S.starObj.rotation.y = reduced ? 0 : k * 14;
      S.starObj.scale.setScalar(Math.max(0.01, (k < 0.2 ? k / 0.2 : k > 0.8 ? (1 - k) / 0.2 : 1) * 1.8));
      if (S.starT <= 0) (S.starObj.removeFromParent(), (S.starObj = null));
    }
    if (performance.now() - S.seasonAt > 60_000) season();
    if (dayRolled()) sync();
  }
  raf = requestAnimationFrame(frame);

  const api = {
    hud,
    things,
    cubes,
    grass,
    retro,
    ST,
    stir: (i = 0) => stir(grass.patches[i] ?? grass.patches[0]),
    wakeUp,
    respawnSpot,
    starPop,
    season,
    dispose() {
      cancelAnimationFrame(raf);
      offProgress();
      cubes.dispose();
      things.dispose();
      grass.dispose();
      hud.dispose();
    },
  };
  window.metaFun = api;
  return api;
}

/** The colours on your Sendling right now (its Tint_ materials), for the battle's copy of you. */
function tintsOf(avatar) {
  const out = {};
  avatar.model?.traverse((o) => {
    if (!o.isMesh) return;
    for (const m of [o.material].flat()) {
      if (m.name === "Tint_Primary") out.primary = `#${m.color.getHexString()}`;
      if (m.name === "Tint_Secondary") out.secondary = `#${m.color.getHexString()}`;
      if (m.name === "Tint_Accent") out.accent = `#${m.color.getHexString()}`;
    }
  });
  return out.primary ? out : (P.meta3d?.colors ?? null);
}
