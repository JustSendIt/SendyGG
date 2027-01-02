// Sendy's Universe, the social layer (client phase 2a): the shared world over
// the 3D client. world.js starts it once the world is mounted:
//
//   link.js      the world socket (hello, moves, regions, pings, reconnects)
//   players.js   other players as Sendlings in their colours and items; you, dressed
//   where.js     where somebody is, in words
//   looks.js     season item ids → keys → models; nameplate text
//   trails.js    the trail slot's particles, one style per trail, richer by week
//   chat.js      the chat dock, the guest banner, the world's notices
//   emotes.js    keys 1–6 and the 😀 wheel
//   npcs.js      the NPCs at their posts, wandering, barking (speech bubbles, never chat), facing you
//   talk.js      the JRPG dialogue box (streamed replies, memory, Forget)
//   panels.js    the Menu's "Chat, Frens & NPCs" and "My Send ID"
//   wardrobe.js  the turntable, the colours, your items and seasonEquip
//   watch.js     looks that change on the chain (season items are ledger tokens: sold, bought, sent)
//
// UNIVERSE.md §2, §4, §6 and §7 are the contract; README.md in js/meta/ the engine's hooks.
import { WORLDS, isBorder, worldOfRegion } from "../worlds.js";
import { P } from "../../state.js";
import { isGuest, signInSendrh, signUp } from "../../engine/guest.js";
import { NET } from "../../net.js";
import { RH, onRh, rhSignedIn } from "../../sendrh/rh.js";
import { myRhPicture, rhPictureSrc } from "../../sendrh/face.js";
import { Menu, panelIsOpen } from "../menu.js";
import { Chip } from "../sounds.js";
import { createChat } from "./chat.js";
import { createEmotes } from "./emotes.js";
import { createLink } from "./link.js";
import { landingBeside, landingNote } from "./landing.js";
import { createNpcs } from "./npcs.js";
import { registerPanels } from "./panels.js";
import { REPORT_DONE, createReports } from "./report.js";
import { createPlayers } from "./players.js";
import { createTalk } from "./talk.js";
import { createTrails } from "./trails.js";
import { watchLooks } from "./watch.js";
import { go } from "../../nav.js";
import { noteUxp } from "../uxp.js";
import { pieceArrived } from "../sendlings/arrived.js";
import { serverRegion } from "../region.js";
import { listName, regionName } from "./where.js";

let started = null;

/** Starts the social layer on a mounted world (once per page). */
export function startSocial(meta) {
  if (started) return started;
  if (!document.querySelector('link[href="/css/meta-social.css"]')) {
    const css = document.createElement("link");
    css.rel = "stylesheet";
    css.href = "/css/meta-social.css";
    document.head.append(css);
  }
  const layer = meta.host.querySelector(".meta-layer");
  const trails = createTrails(meta.scene, { meta });
  const players = createPlayers({ meta, trails });

  const toIdOffice = () => meta.warp({ place: "idoffice" });
  const signIn = () => import("../../sendrh/shell.js").then((m) => m.signIn()).catch((e) => chat.add("err", `Signing in didn't work: ${e.message ?? e}`));
  const who = () => {
    const y = link.you;
    return {
      connecting: !y,
      guest: y ? Boolean(y.guest) : !(RH.account > 0 && rhSignedIn()),
      readOnly: Boolean(y?.readOnly),
      moderator: Boolean(y?.moderator),
      account: y && !y.guest ? y.account : 0,
      hasId: RH.account > 0,
      signedIn: rhSignedIn(),
      noAccount: isGuest(), // exploring with no account at all (the title's "Explore as a guest")
      signUp,
      sendrh: NET.sendrh,
      signInSendrh,
      signIn,
      toIdOffice,
    };
  };

  // --- the link and what it brings -----------------------------------------------------------------
  const playerListeners = new Set();
  let panels = null; // the Menu's entries (registered below)
  const LABELS = meta.labels.max; // the engine's own; more while players are around, so their nameplates show
  const playersChanged = () => {
    const n = link.open ? players.size : null;
    meta.labels.max = LABELS + Math.min(12, players.size);
    chat.setHere(n, link.open ? listName(link.region_) : null);
    panels?.setCount(n);
    for (const fn of playerListeners) fn();
  };
  let everOpen = false, lastWelcome = null;
  let up = false; // the link's open
  const link = createLink({
    meta,
    onState(state, extra) {
      if (state === "open") {
        const m = extra.welcome;
        players.welcome(m);
        dressMe(m.you);
        if (joining) joined(m); // a warp to a friend: now in their instance, stand beside them
        const others = players.size;
        const where = listName(m.region);
        if (!everOpen || lastWelcome?.where !== where || lastWelcome?.guest !== m.you.guest)
          chat.add("sys", m.you.guest ? `You're in ${where} as a guest: you see everyone, nobody sees you. ${others ? `${others} player${others === 1 ? "" : "s"} here.` : ""}` : `You're in ${where} as ${m.you.name}${others ? ` with ${others} other${others === 1 ? "" : "s"}` : ""}.`);
        everOpen = true;
        lastWelcome = { where, guest: m.you.guest };
        chat.setNotice(null);
        if (!up) meta.bus.emit("worldOpen", { guest: Boolean(m.you.guest) }); // (what you were in the middle of goes on: wait.js; a welcome to another list is no news)
        up = true;
      } else {
        players.clear();
        if (up || state === "replaced") meta.bus.emit("worldShut", { moved: state === "replaced" });
        up = false;
        if (state === "replaced") chat.setNotice("You opened the world in another window, so this one stepped out.", ["Play here", "Bring the world back to this window (the other one steps out)", () => link.reconnect()]);
        else if (state === "full") chat.setNotice("The world is full right now: trying again in a minute.");
        else if (state === "waiting" && everOpen) chat.setNotice(`Lost the link to the world: trying again in ${Math.max(1, Math.round(extra.in / 1000))} s…`, ["Retry now", "Try to reconnect now", () => link.reconnect()]);
      }
      chat.setBanner(who());
      chat.refreshWho();
      playersChanged();
    },
    onMessage(m) {
      if (Number(m.uxp) > 0) noteUxp(m.uxp); // a score the server paid Universe XP for: the level by your name reads it again
      switch (m.t) {
        case "join":
          players.join(m);
          playersChanged();
          break;
        case "leave":
          players.leave(m.id);
          playersChanged();
          break;
        case "where": // (somebody crossed into another part of the world: they're still on the list)
          if (players.where(m)) playersChanged();
          else for (const fn of playerListeners) fn(m.id);
          break;
        case "st":
          players.states(m.s ?? [], m.n, link.clockSet ? link.serverNow() - performance.now() : null);
          break;
        case "chat": {
          players.chat(m);
          const mine = m.id === players.youId;
          const p = players.get(m.id);
          chat.add(m.sys ? "sys" : mine ? "you" : "chat", m.text, m.sys ? null : m.name, m.sys ? 0 : p?.account ?? link.you?.account ?? 0, m.sys ? null : mine ? myRhPicture() : rhPictureSrc(p?.badge?.picture), mine || m.sys ? 0 : m.id);
          if (!mine && !m.sys) meta.hear ? meta.hear.ping(p?.e) : Chip.play("blip"); // (from where they stand: hear.js)
          break;
        }
        case "emote":
          players.emote(m);
          break;
        case "aura":
          players.aura(m);
          break;
        case "look":
          players.look(m);
          if (m.id !== players.youId) playersChanged();
          break;
        case "npc":
          npcs.bark(m.npc, m.text);
          break;
        case "err":
          if (!reports.refused(m)) chat.refusal(m); // (a report that waited says the refusal itself, where it was asked)
          break;
        case "reported":
          if (!reports.heard(m)) chat.add("sys", REPORT_DONE); // (typed as /report: the same words)
          break;
        case "wave": {
          // a friend waved from anywhere in the world (friends only: the server checked)
          const where = m.region && m.region !== link.region_ ? ` from ${m.region === "space" ? "up in space" : regionName(m.region)}` : "";
          chat.add("chat", `👋 waves at you${where}.`, m.name, m.from);
          Chip.play("blip");
          break;
        }
        case "waved":
          chat.add("sys", `👋 You waved at ${m.name}.`);
          break;
        case "ring":
        case "ringWon":
        case "launch":
          meta.bus.emit("worldMsg", m); // the sky race and the launch pads (skyworld.js)
          break;
        case "parties":
        case "partyNews":
        case "drops":
        case "drop":
        case "dropGone":
        case "caught":
        case "credited":
        case "slipped":
          meta.bus.emit("worldMsg", m); // AirDrop Parties (party/index.js)
          break;
        case "quirk":
          meta.bus.emit("worldMsg", m); // someone else's press on a quirk (fun/quirks.js)
          break;
        case "fireworks":
          meta.bus.emit("worldMsg", m); // the New Year fireworks: a show that's on, or that someone started (fireworks/index.js)
          break;
        case "moonFlags":
        case "moonFlagUp":
        case "moonFlagNo":
          meta.bus.emit("worldMsg", m); // flags on the Send Moon: the list, a plant, a plant that can't be (moonflags.js)
          break;
        case "map":
          meta.bus.emit("worldMsg", m); // where everyone in the world is, for the minimap (world.js)
          break;
        case "skiHeat":
        case "skiRun":
        case "skiTrick":
        case "skiBack":
          meta.bus.emit("worldMsg", m); // the ski resort: heats, timed runs, tricks (ski/index.js)
          break;
        case "circuitRace":
        case "circuitLap":
        case "circuitItem":
        case "circuitCrate":
        case "circuitFx":
        case "circuitKit":
        case "circuitNpc":
        case "circuitNpcSt":
        case "circuitBack":
          meta.bus.emit("worldMsg", m); // the Send Sky Circuit: races, timed laps, the crates and items, NPC racers (circuit/index.js)
          break;
        case "gift": {
          // a gift landed in your wardrobe (game/meta/wearables.mjs): say so, with a way to put it on; m.sendmas: the
          // Sendmas Wrap, for opening all 25 presents; m.newyear: the 2027 Firework Wings, for all 14 pieces of the hunt
          const names = (Array.isArray(m.gifts) ? m.gifts : []).map((g) => String(g?.name ?? "").slice(0, 40)).filter(Boolean);
          if (!names.length) break;
          pieceArrived(RH.account, m.gifts.map((g) => g?.typeId));
          const all = names.join(" and the ");
          if (m.newyear) {
            const wear = () => import("../sendlings/arrived.js").then((x) => x.dressWith(Number(m.gifts[0]?.typeId)));
            window.metaFun?.hud?.say?.(`🎆 You found all 14 pieces of the New Year Hunt: the super-rare ${all} are yours, in your wardrobe. Only 100 pairs will ever be made!`, { actions: [["🪽 Put them on", wear, "Your Sendling puts them on (what it wears on its back goes back to your wardrobe)"]], ms: 20000 });
            chat.add("sys", `🎆 The ${all}: yours for finding all 14 pieces of the New Year Hunt.`);
            import("../../engine/celebrate.js").then((x) => x.celebrate({ kind: "find", tier: "big", title: "All 14 found!", sub: all })).catch(() => {});
          } else {
            const open = () => import("../sendlings/index.js").then((x) => x.openSendling("dress", 9));
            const what = m.sendmas ? `🎄 You opened all 25 Sendmas presents: the ${all} is yours, in your wardrobe.` : `🎁 A gift for you: the ${all} is in your wardrobe.`;
            window.metaFun?.hud?.say?.(`${what} Put it in the 🛞 Vehicle wrap slot and everything you ride wears it.`, { actions: [["👕 Put it on", open, "Open your wardrobe at the Vehicle wrap slot"]], ms: 15000 });
            chat.add("sys", m.sendmas ? `🎄 The ${names.join(", ")}: yours for opening all 25 Sendmas presents.` : `🎁 A gift: ${names.join(", ")}, in your wardrobe.`);
          }
          Chip.play("success");
          import("../sendmas.js").then((x) => x.forgetSendmas()).catch(() => {});
          meta.bus.emit("worldMsg", m);
          break;
        }
      }
    },
  });

  /** Your look when you arrive: the server's (a Send ID) or this device's colours and your own items. */
  async function dressMe(you) {
    // (the Sendling you play as: the server's card says, until the Sendlings module's own chain read does)
    if (you && !you.guest) return players.setMine({ loadout: you.loadout ?? {}, colors: you.colors ?? P.meta3d?.colors ?? null, sendling: "sendling" in you ? you.sendling : undefined });
    let loadout = {};
    if (RH.account > 0 && P.world?.modules?.season) {
      try {
        const { view } = await import("../../game.js");
        const lo = await view("SeasonsViewFacet", "seasonLoadout", [BigInt(RH.account)]);
        loadout = { head: Number(lo.head ?? lo[0]), face: Number(lo.face ?? lo[1]), back: Number(lo.back ?? lo[2]), trail: Number(lo.trail ?? lo[3]) };
      } catch {}
    }
    players.setMine({ loadout, colors: P.meta3d?.colors ?? null });
  }

  // a new look on the chain: the server re-reads it (once per 5 s at most) and shows everyone
  let lookAt = -1e9, lookTimer = 0;
  function sendLook() {
    clearTimeout(lookTimer);
    const wait = lookAt + 5200 - performance.now();
    if (wait > 0) return void (lookTimer = setTimeout(sendLook, wait));
    lookAt = performance.now();
    link.send({ t: "look" });
  }
  // your aura off or on (L, Settings: world.js): the others in your instance draw it so (a reconnect's hello says it)
  addEventListener("meta:aura", () => link.send({ t: "aura", on: P.settings.aura !== false }));

  // --- the HUD pieces --------------------------------------------------------------------------------
  // a player reports another to the moderators (report.js): the 🚩 on a chat line and on a player's row
  const reports = createReports({ send: (m) => link.send(m), who, isGuest, signUp });
  const chat = createChat({ meta, layer, send: (m) => link.send(m), who, reports });
  reports.wire(chat.els.log);
  meta.chat = () => chat.toggleKey(); // T: shows or hides the chat (chat.js; / opens the field)
  const emotes = createEmotes({
    meta,
    layer,
    send: (m) => (link.you && !link.you.guest && !link.you.readOnly ? link.send(m) : false),
    onLocalOnly: () => {
      const w = who();
      if (w.guest && !onlyYouSaid) {
        onlyYouSaid = true;
        chat.add("sys", "Only you see that emote: guests are invisible. A Send ID makes you seen.");
      }
    },
  });
  let onlyYouSaid = false;

  // --- NPCs and talking -----------------------------------------------------------------------------
  // (their barks are speech bubbles over their heads: NPCs never write in the chat, which is the players')
  const npcs = createNpcs({
    meta,
    onTalk: (n) => talk.open(n),
  });
  const talk = createTalk({ meta, npcs, who, toIdOffice });

  // --- warps beside someone ----------------------------------------------------------------------------
  // in front of them, facing them; beside someone in the air, on the ground below them (landing.js: a landing in
  // mid-air near a live ring would sit that ring out)
  function warpTo(pos, ry = 0) {
    if (!pos) return;
    const s = landingBeside(pos, ry, { colliders: meta.colliders, layout: meta.layout, ocean: meta.ocean });
    jump({ ...s, side: 0.4 }).then(() => {
      const note = landingNote(s.how);
      if (note) chat.add("sys", note);
    });
  }
  // a friend anywhere in the world: into their instance (the server checks you're friends), then beside them
  let joining = null;
  function warpToFriend(account, region) {
    // (space is flown into: you join a friend up there only in the Holo Moon, the one place a warp may land in it)
    const here = players.list.find((p) => p.account === account && p.e);
    if (here && region === "space" && !meta.space?.clubAt?.(here.e.root.position)) return Promise.resolve(false);
    if (here) return (warpTo(here.e.root.position, here.e.root.rotation.y ?? 0), Promise.resolve(true));
    // in the other world (Sendy Universe, the Playground): to that world (its own page), their spot there isn't one here
    if (worldOfRegion(region) === "playground" && !NET.playground) return Promise.resolve(false); // (@send's alone on the public game)
    const theirs = worldOfRegion(region);
    if (theirs && meta.world && theirs !== meta.world) return (location.assign(`/${WORLDS[theirs].word}`), Promise.resolve(true));
    if (!region || (region === "space" && !meta.space?.hollow) || !link.open) return Promise.resolve(false);
    return new Promise((resolve) => {
      if (joining) joining.done(false);
      const j = { account, region, done: (ok) => (clearTimeout(j.timer), joining === j && (joining = null), resolve(ok)) };
      j.timer = setTimeout(() => j.done(false), 8000);
      joining = j;
      link.region(region, { with: account, ...(region === "space" ? { to: "holomoon" } : {}) });
    });
  }
  function joined(m) {
    const j = joining;
    const card = (m.players ?? []).find((c) => c.account === j.account);
    const spot = Array.isArray(card?.p) ? { x: card.p[0], y: card.p[1], z: card.p[2] } : null;
    if (m.region !== j.region || !spot || (m.region === "space" && !meta.space?.clubAt?.(spot))) {
      // full, gone, or not friends after all: the world hears where you really stand again
      const here = serverRegion(meta);
      if (here !== m.region) link.region(here);
      return j.done(false);
    }
    warpTo({ x: card.p[0], y: card.p[1], z: card.p[2] }, card.ry ?? 0);
    j.done(true);
  }
  function warpToNpc(id) {
    const s = npcs.spotNear(id);
    if (s) jump({ ...s, side: 0.5 }); // the view over your shoulder, so the NPC isn't behind you
  }
  async function jump(s) {
    if (meta.flags.under || !meta.flags.visible) {
      // a place's page is up: back out to the world first (it puts you at that door), then go
      const back = new Promise((r) => {
        const off = meta.bus.on("resume", () => (off(), setTimeout(r, 50)));
        setTimeout(r, 1500);
      });
      go("world");
      await back;
    }
    const from = meta.player.pos;
    meta.fx.warp(from.x, from.y, from.z, "#c6f000");
    Chip.play("warp");
    meta.snapTo([s.x, s.y, s.z], s.ry);
    meta.cam.snap(meta.player);
    if (s.side) meta.cam.face(s.ry + Math.PI + s.side);
    meta.fx.warp(s.x, s.y, s.z, "#c6f000");
    const club = meta.space?.clubAt?.(meta.player.pos); // beside someone in the Holo Moon: the one warp into space there is
    meta.space?.warped?.();
    meta.bus.emit("teleport", { reason: "warp", p: meta.player.pos, ...(club ? { region: "space", to: "holomoon" } : { region: meta.layout.regionAt(s.x, s.z) }) });
  }

  panels = registerPanels({ meta, link, players, npcs, chat, reports, talk, who, toIdOffice, signIn, warpTo, warpToNpc, warpToFriend, sendLook, savedColors: () => P.meta3d?.colors, onPlayers: (fn) => (playerListeners.add(fn), () => playerListeners.delete(fn)) });

  // looks that change on the chain (a season item sold, bought or sent) show sooner than the server's 30 s re-read
  const watch = watchLooks({ link, players, sendLook });

  // --- the bus: teleports and regions go to the server before the next move -------------------------------
  // (up in space, space.js's meta.netRegion() says "space": a part of its own, whatever district is below)
  // (a warp into the Holo Moon says so: `to`, which the server lets land only in the club)
  meta.bus.on("teleport", ({ region, to }) => (to ? link.region(region, { to }) : link.region(meta.netRegion?.() ?? region ?? meta.region ?? link.region_)));
  meta.bus.on("enterRegion", () => {
    const r = serverRegion(meta);
    if (r !== link.region_) link.region(r, { soft: isBorder(link.region_, r) });
  });
  // a place's page opening over the world puts the dialogue and the chat field away
  meta.bus.on("enterPlace", () => {
    talk.close(true);
    chat.close();
    emotes.close();
  });

  // a sign-in, a sign-out or another Send ID: the world hears who you are now
  let whoKey = `${RH.session?.signedIn}:${RH.session?.account}:${RH.account}`;
  onRh(() => {
    const k = `${RH.session?.signedIn}:${RH.session?.account}:${RH.account}`;
    if (k === whoKey) return;
    whoKey = k;
    link.reconnect();
    chat.setBanner(who());
  });

  // --- the frame -------------------------------------------------------------------------------------
  let last = 0;
  function frame(now) {
    requestAnimationFrame(frame);
    const dt = last ? Math.min(0.05, (now - last) / 1000) : 1 / 60;
    last = now;
    link.tick(now);
    if (!meta.flags.running || Menu.isOpen() || panelIsOpen()) return;
    const t = now / 1000;
    npcs.update(dt, t);
    talk.update();
    players.update(dt, document.documentElement.classList.contains("motion-off"));
    trails.update(dt, t, meta.camera, meta.engine.h / (2 * Math.tan((meta.camera.fov * Math.PI) / 360)), document.documentElement.classList.contains("motion-off"));
  }

  npcs.load().then(() => requestAnimationFrame(frame));
  link.start();
  chat.setBanner(who());

  started = { link, players, npcs, talk, chat, trails, emotes, panels, watch, sendLook, warpToNpc, warpToFriend };
  window.metaSocial = started; // for the console and tests
  return started;
}
