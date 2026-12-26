// The meme NPCs (UNIVERSE.md §7) in the 3D world, the sea's among them. The roster comes from
// GET /api/rh/npc; each NPC gets a post near its home place, clear of doors,
// roads, bridges, rings and the Launchpad, and wanders slowly a few metres
// round it (Idle and Walk); a sea NPC (home.sea) swims round its spot in the water instead (ocean.js and
// sealife.js place and move it). Walk (or swim) up and it turns to face you (and waves the
// first time); press E to talk (talk.js). Public barks from the world socket
// show as speech bubbles over their heads, never in the chat (the chat is the players').
// NPCs are made when you come within 120 m of their post
// and put away past 160 m, so only the near ones cost anything.
//
// A land's NPCs (npcs.json `home.land`; in the Sendlands, startLandNpcs below): only that land's show there, and the
// Universe's stay in the Universe. Each is a Sendling dressed for its work (its roster `dress`: tints and wardrobe
// pieces), placed by the land (realm/citadel/land.js npcPost): a keeper homed in a room is made, drawn and walked only
// while you are in that room, on its floor, and never on the surface above; the rest stand on the land's heightfield
// (meta.landGround). Each walks its work path (a room's stations, its counter, its gate, a town round) while nobody
// needs it; one who serves at a spot of the land's own (a keeper, a trader, a tutor, a warden, a merchant: the realm's
// E opens its quests, shop and lessons, and its "💬 Chat" opens talk.js) walks back to its post when you come near and
// turns to face you; the folk stop where they are, face you, and are talked to here (E). They bark from the roster's
// own lines, as speech bubbles.
import { NET } from "../../chain.js";
import { getManifest } from "../assets.js";
import { createAvatar } from "../avatar.js";
import { Menu, panelIsOpen } from "../menu.js";
import { wardrobeManifest } from "../sendlings/look.js";
import { RH } from "../../sendrh/rh.js";

const NEAR = 120, FAR = 160, ANIMATE = 75;
const WANDER = 3.2; // metres round the post
const SPEED = 0.85; // m/s, a stroll
const FACE = 5.5; // a player this close is looked at
const GREET_AGAIN = 90; // s before the same NPC waves at you again
// a land's NPCs (see the top): someone this near a serving NPC's post (or this near it) calls it back there
const CALL = 7, RETURN_SPEED = 1.6;
const LAND_SCALE = 1.25; // a land's folk are grown Sendlings (the land drew its keepers this much bigger too)
const BARK_EVERY = [22, 40], BARK_NEAR = 16; // s between a land's barks; m: only a near NPC barks
/** A wardrobe piece's slot (models/wardrobe/manifest.json) as the avatar's attach point. */
const ATTACH = { head: "head", face: "face", eyes: "face", body: "body", hand: "hand", handLeft: "handL", back: "back" };

// this file's own copy on purpose: a shared one loads slower (js/helpers.js says why)
function segDist(px, pz, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(px - (ax + dx * t), pz - (az + dz * t));
}
const angTo = (a, b) => Math.atan2(Math.sin(b - a), Math.cos(b - a));

/**
 * @param o.land  null in the Universe; in a land: { id (npcs.json home.land), post(home) (land.js npcPost: null when it
 *                names nothing), ground (meta.landGround), inside() (the room you're in, rooms-3d.js), served(n) (true when
 *                the land's own E serves at its post) }
 */
export function createNpcs({ meta, onTalk, land = null }) {
  const L = meta.layout;
  const all = new Map(); // id -> npc
  const bySpot = new Map(); // a land's: the spot it serves at (an anchor's id, a merchant's site) -> npc
  let roster = { brain: "offline", npcs: [] };
  let checkT = 0;
  let wasInside = null, barkT = BARK_EVERY[0];

  // --- where an NPC may stand: clear of doors, roads, bridges, rings, the Launchpad and other NPCs ---------
  function blocked(x, z, r, self = null) {
    for (const pl of meta.places.values()) {
      const p = pl.p;
      if ((p.x - x) ** 2 + (p.z - z) ** 2 < (p.fit + 2.6 + r) ** 2) return true;
      if ((p.front.x - x) ** 2 + (p.front.z - z) ** 2 < (3.6 + r) ** 2) return true;
    }
    for (const segs of Object.values(L.roads)) for (const [ax, az, bx, bz] of segs) if (segDist(x, z, ax, az, bx, bz) < 2.6 + r) return true;
    const lp = L.launchpad;
    if ((lp.x - x) ** 2 + (lp.z - z) ** 2 < (lp.r + 3 + r) ** 2) return true;
    for (const a of Object.values(L.arrivals)) {
      if ((a.x - x) ** 2 + (a.z - z) ** 2 < (3.2 + r) ** 2) return true;
      if (a.ring && (a.ring.x - x) ** 2 + (a.ring.z - z) ** 2 < (3.2 + r) ** 2) return true;
    }
    for (const b of L.bridges) for (const [ex, ez] of [[b.ax, b.az], [b.bx, b.bz]]) if ((ex - x) ** 2 + (ez - z) ** 2 < (7 + r) ** 2) return true;
    for (const n of all.values()) {
      const q = n.yard ?? n.post; // (the host's old yard is still kept clear: the quirks were planned round it, fun/quirk-place.js npcPosts)
      if (n !== self && q && (q.x - x) ** 2 + (q.z - z) ** 2 < (WANDER * 2 + 1.5) ** 2) return true;
    }
    return false;
  }
  const groundAt = (x, z) => (land ? land.ground.groundAt(x, z) : meta.colliders.ground(x, z, 4, 0.35));
  const standable = (x, z, region) => groundAt(x, z) > -Infinity && L.islandAt(x, z) === region;
  // the region its home is in, in this world (npcs.json says the islands'; Sendy Universe's districts are its home's)
  const regionOf = (n) => (L.kind === "spiral" ? L.places.get(n.home.near)?.region ?? L.launchpad.region : n.home.region);

  /** A post near the home place: beside its door (not in front of it), a little out from its walls. */
  function postFor(n) {
    if (n.home.sea && meta.ocean) return meta.ocean.seaPost(n); // a sea NPC: in the water off its home's shore (sealife.js)
    const { near } = n.home, region = regionOf(n);
    let cx, cz, face, rad;
    if (near === "launchpad" || !meta.places.has(near)) {
      const lp = L.launchpad;
      cx = lp.x;
      cz = lp.z;
      face = lp.spawn?.ry ?? Math.PI; // the side arrivals look at
      rad = lp.r + 4.5;
    } else {
      const pl = meta.places.get(near).p;
      cx = pl.x;
      cz = pl.z;
      face = pl.ry;
      rad = pl.fit + 4.2;
    }
    for (const extra of [0, 1.5, 3, 4.5, 6.5]) {
      for (const off of [0.85, -0.85, 1.15, -1.15, 0.55, -0.55, 1.5, -1.5, 1.9, -1.9, 2.4, -2.4, Math.PI]) {
        const a = face + off;
        const x = cx + Math.sin(a) * (rad + extra), z = cz + Math.cos(a) * (rad + extra);
        if (!standable(x, z, region) || blocked(x, z, 1.4, n)) continue;
        // it faces out, toward where people walk
        return { x, z, y: groundAt(x, z), ry: Math.atan2(x - cx, z - cz) };
      }
    }
    // nothing clear: by the door's side, a step back
    const pp = meta.placePos(near);
    const x = (pp?.front.x ?? cx) + Math.cos(face) * 3.5, z = (pp?.front.z ?? cz) - Math.sin(face) * 3.5;
    return { x, z, y: Math.max(0, groundAt(x, z)), ry: face };
  }

  function spawn(n) {
    const man = getManifest().npcs?.[n.id];
    n.e = meta.entities.add(`npc:${n.id}`, { kind: "npc", model: n.id, name: n.name, sub: n.title, p: [n.pos.x, n.pos.y, n.pos.z], ry: n.ry, height: n.land ? 1.8 * LAND_SCALE : man?.height ?? 2.1 });
    n.cur = null;
    if (n.land) dress(n);
    if (n.mark) markPlate(n);
    if (n.served) return; // (the land's own E serves it, at its post: one Use, never two)
    n.off = meta.interact.add({
      id: `npc:${n.id}`,
      at: n.pos,
      radius: 3.3,
      verb: "Talk to",
      label: n.name,
      priority: 0.6,
      enabled: () => Boolean(n.e) && !n.talking,
      onInteract: () => onTalk(n),
    });
  }
  function despawn(n) {
    n.off?.();
    n.off = null;
    n.av?.dispose(); // (a land's keepers come and go with their rooms: each one let go, never piled up)
    meta.entities.remove(`npc:${n.id}`);
    n.e = null;
    n.cur = null;
    n.av = null;
  }

  // --- a land's NPC: a Sendling in its work clothes (the roster's dress: tints and wardrobe pieces) ---------------------
  function dress(n) {
    const holder = n.e.root.children[0]; // (entities.js: the model's holder, a stand-in in it till now)
    const av = createAvatar({ colors: n.dress?.colors ?? null, shadows: false });
    av.root.scale.setScalar(LAND_SCALE);
    holder.clear();
    holder.add(av.root);
    n.e.st?.swapped?.();
    n.av = av;
    const wear = n.dress?.wear ?? [];
    if (wear.length)
      Promise.all([av.ready, wardrobeManifest()])
        .then(([, man]) => {
          if (n.av !== av) return;
          for (const id of wear) {
            const it = man?.items?.[String(id)], at = it && ATTACH[it.slot];
            if (it?.file && at) av.hang(`w${id}`, at, `/${String(it.file).replace(/^\//, "")}`).catch(() => null);
          }
        })
        .catch(() => {});
  }
  /** A quest mark ('!' a quest to give, '?' one waiting on them) on a land NPC's nameplate (the land keeps them: index.js). */
  function markPlate(n) {
    const plate = n.e?._tags?.[0]?.el;
    if (!plate) return;
    let mk = plate.querySelector(".meta-plate-mark");
    if (!mk) {
      mk = document.createElement("span");
      mk.className = "meta-plate-mark";
      mk.style.cssText = "display:inline-block;min-width:1.15em;margin-right:0.3em;padding:0 0.25em;border-radius:0.5em;background:#ffd23a;color:#1a0a20;font-weight:900;text-align:center";
      plate.querySelector("b")?.prepend(mk);
    }
    mk.textContent = n.mark || "";
    mk.hidden = !n.mark;
    if (n.mark === "?") mk.style.background = "#9fe0ff";
    else mk.style.background = "#ffd23a";
  }
  /** A land NPC's one-shot (Wave, Cheer, Talk) on its avatar. */
  const avGesture = (n, name, secs) => n.av?.gesture?.(name, secs);

  // --- clips: crossfaded by hand (the entity's mixer; no snapshots are pushed, so the engine leaves them be) ---
  function clip(n, name) {
    const c = n.e?.clips;
    if (!c) return;
    const a = c[name] ?? c.Idle;
    if (!a || n.cur === a) return;
    a.reset();
    a.setEffectiveWeight(1);
    a.fadeIn(0.25);
    a.play();
    for (const x of Object.values(c)) if (x !== a && x.isRunning()) x.fadeOut(0.25);
    n.cur = a;
  }
  /** A one-shot (Wave, Cheer): the clip for `secs`, then back to what the NPC was doing. */
  function gesture(n, name, secs = 1.8) {
    if (n.av) return avGesture(n, name, secs);
    if (!n.e?.clips?.[name]) return;
    n.shotUntil = performance.now() / 1000 + secs;
    n.cur = null;
    clip(n, name);
  }

  function pickTarget(n) {
    for (let k = 0; k < 8; k++) {
      const a = Math.random() * Math.PI * 2, d = 0.8 + Math.random() * WANDER;
      const x = n.post.x + Math.sin(a) * d, z = n.post.z + Math.cos(a) * d;
      if (standable(x, z, regionOf(n)) && !blocked(x, z, 0.5, n)) return { x, z };
    }
    return { x: n.post.x, z: n.post.z };
  }

  // --- a land's NPC, every frame: its work path, back to its post when someone comes, facing them ---------------------
  function landStep(n, dt, t, me) {
    const dx = me.x - n.pos.x, dz = me.z - n.pos.z, dMe = Math.hypot(dx, dz);
    const post = n.post, atPost = Math.hypot(post.x - n.pos.x, post.z - n.pos.z) < 0.35;
    const called = n.served && (Math.hypot(me.x - post.x, me.z - post.z) < CALL || dMe < FACE);
    let speed = 0;
    const walkTo = (tx, tz, v) => {
      const ux = tx - n.pos.x, uz = tz - n.pos.z, d = Math.hypot(ux, uz);
      if (d < 0.12) return true;
      const step = Math.min(d, v * dt);
      n.pos.x += (ux / d) * step;
      n.pos.z += (uz / d) * step;
      n.ry += angTo(n.ry, Math.atan2(ux, uz)) * Math.min(1, dt * 5);
      speed = step / Math.max(dt, 1e-3);
      return false;
    };
    if (n.talking || (called && atPost) || (!n.served && dMe < FACE)) {
      // look at you; wave the first time you come near (and maybe say a line of its own)
      n.mode = "face";
      n.ry += angTo(n.ry, Math.atan2(dx, dz)) * Math.min(1, dt * 5);
      if (!n.talking && t - n.greetedAt > GREET_AGAIN && dMe < FACE - 0.5) {
        n.greetedAt = t;
        gesture(n, "Wave", 1.8);
        if (n.barks?.length && Math.random() < 0.6) n.e?.say(n.barks[Math.floor(Math.random() * n.barks.length)], 6500);
      }
    } else if (called) {
      n.mode = "return"; // someone's come: back to its post to serve them
      walkTo(post.x, post.z, RETURN_SPEED);
    } else {
      if (n.mode === "face" || n.mode === "return") (n.mode = "idle"), (n.until = t + 1 + Math.random() * 2);
      if (n.mode === "walk") {
        const [tx, tz] = n.path[n.leg];
        if (walkTo(tx, tz, n.land.pace)) (n.mode = "idle"), (n.until = t + n.land.wait[0] + Math.random() * (n.land.wait[1] - n.land.wait[0]));
      } else if (t > n.until && n.path.length > 1) {
        n.leg = (n.leg + 1) % n.path.length;
        n.mode = "walk";
      } else if (n.mode === "idle" && n.leg === 0 && atPost) n.ry += angTo(n.ry, post.ry) * Math.min(1, dt * 2); // (at its post it faces out)
    }
    n.pos.y = n.land.floor ?? (Number.isFinite(groundAt(n.pos.x, n.pos.z)) ? groundAt(n.pos.x, n.pos.z) : n.pos.y);
    return speed;
  }

  // --- every frame ----------------------------------------------------------------------------------
  function update(dt, t) {
    const me = meta.player.pos;
    const here = land ? land.inside() : null; // (in a land: the room you're in, or null)
    if (here !== wasInside) (wasInside = here), (checkT = 0); // (into a room or out of one: who's there changes now)
    checkT -= dt;
    if (checkT <= 0) {
      checkT = 0.5;
      for (const n of all.values()) {
        if (n.land) {
          // a room's own only while you're in it; the surface's only while you're out on it (never through a ceiling)
          const d = Math.hypot(n.pos.x - me.x, n.pos.z - me.z), there = n.land.room ? here === n.land.room : !here;
          if (!n.e && there && d < NEAR) {
            if (n.land.room) Object.assign(n.pos, { x: n.post.x, y: n.post.y, z: n.post.z }), (n.ry = n.post.ry), (n.leg = 0), (n.mode = "idle"), (n.until = t + 2 + Math.random() * 3);
            spawn(n);
          } else if (n.e && (!there || d > FAR)) despawn(n);
          continue;
        }
        const d = Math.hypot(n.post.x - me.x, n.post.z - me.z);
        if (!n.e && d < NEAR) spawn(n);
        else if (n.e && d > FAR && !n.talking) despawn(n);
      }
    }
    const cam = meta.camera.position;
    if (land && (barkT -= dt) <= 0) {
      // now and then the nearest of a land's NPCs says a line of its own (a bubble, never the chat)
      barkT = BARK_EVERY[0] + Math.random() * (BARK_EVERY[1] - BARK_EVERY[0]);
      let best = null, bd = BARK_NEAR;
      for (const n of all.values()) if (n.e && !n.talking && n.barks?.length) { const d = Math.hypot(n.pos.x - me.x, n.pos.z - me.z); if (d < bd) (bd = d), (best = n); }
      if (best) best.e.say(best.barks[Math.floor(Math.random() * best.barks.length)], 7000);
    }
    for (const n of all.values()) {
      if (!n.e) continue;
      if ((n.pos.x - cam.x) ** 2 + (n.pos.z - cam.z) ** 2 > ANIMATE * ANIMATE) continue;
      if (n.land) {
        const speed = landStep(n, dt, t, me);
        if (n.av) {
          const mo = n.av.motion;
          mo.speed = speed;
          mo.grounded = true;
          if (n.speaking && !(n.talkUntil > t)) (n.talkUntil = t + 0.55), avGesture(n, "Talk", 0.6);
          n.av.update(dt, t, document.documentElement.classList.contains("motion-off"));
        }
        n.e.root.position.set(n.pos.x, n.pos.y, n.pos.z);
        n.e.root.rotation.y = n.ry;
        continue;
      }
      const dx = me.x - n.pos.x, dz = me.z - n.pos.z;
      const dMe = Math.hypot(dx, dz);
      const shot = n.shotUntil > t;
      const sea = n.home.sea && n.sea && meta.ocean; // swims round its spot instead of walking (sealife.js)
      let want = "Idle";
      if (n.talking || dMe < FACE) {
        if (sea) meta.ocean.npcMove(n, dt, t, true);
        // look at you; wave the first time you come near
        n.mode = "face";
        n.ry += angTo(n.ry, Math.atan2(dx, dz)) * Math.min(1, dt * 5);
        if (!n.talking && t - n.greetedAt > GREET_AGAIN && dMe < FACE - 0.5) {
          n.greetedAt = t;
          gesture(n, "Wave", 1.8);
        }
        want = n.speaking ? "Talk" : "Idle";
      } else if (sea) {
        want = meta.ocean.npcMove(n, dt, t, false);
      } else if (n.mode === "walk") {
        const tx = n.target.x - n.pos.x, tz = n.target.z - n.pos.z;
        const d = Math.hypot(tx, tz);
        if (d < 0.15) {
          n.mode = "idle";
          n.until = t + 3 + Math.random() * 6;
        } else {
          const step = Math.min(d, SPEED * dt);
          n.pos.x += (tx / d) * step;
          n.pos.z += (tz / d) * step;
          n.ry += angTo(n.ry, Math.atan2(tx, tz)) * Math.min(1, dt * 4);
          const g = groundAt(n.pos.x, n.pos.z);
          if (g > -Infinity) n.pos.y += (g - n.pos.y) * Math.min(1, dt * 10);
          want = "Walk";
        }
      } else {
        if (n.mode === "face") (n.mode = "idle"), (n.until = t + 1.5 + Math.random() * 2);
        if (n.stays) n.ry += angTo(n.ry, n.post.ry) * Math.min(1, dt * 2);
        else if (t > n.until) {
          n.target = pickTarget(n);
          n.mode = "walk";
        }
      }
      if (!shot) clip(n, want);
      n.e.root.position.set(n.pos.x, n.pos.y, n.pos.z);
      n.e.root.rotation.y = n.ry;
    }
  }

  return {
    /** Reads the roster and gives every NPC its post. */
    async load() {
      try {
        const r = await fetch(`/api/rh/npc${land ? `${NET.q ? `${NET.q}&` : "?"}land=${land.id}` : NET.q}`, { credentials: "same-origin" }); // (a land asks for its own)
        if (r.ok) roster = await r.json();
      } catch {}
      const mine = (roster.npcs ?? []).filter((d) => (land ? d.home?.land === land.id : !d.home?.land)); // (a land's own stay in it, the Universe's in the Universe: the server says so too)
      if (mine.some((d) => d.home?.sea)) await meta.seaReady?.catch(() => null); // the sea NPCs' spots need the sea
      for (const d of mine) {
        if (all.has(d.id)) continue;
        if (d.home?.sea && !meta.ocean) continue; // no sea here (?sea=0, or it couldn't load): they stay home
        const lp = land ? land.post(d.home) : null;
        if (land && !lp) continue; // (a home the land doesn't have)
        const n = { ...d, e: null, post: null, pos: { x: 0, y: 0, z: 0 }, ry: 0, mode: "idle", until: 0, target: null, cur: null, shotUntil: 0, greetedAt: -1e9, talking: false, speaking: false };
        all.set(d.id, n);
        if (lp) {
          // a land's: its post (on its room's floor, or the land's ground), its round, and whether the land serves at it
          n.land = lp;
          n.post = { x: lp.x, z: lp.y, y: lp.floor ?? groundAt(lp.x, lp.y), ry: lp.ry };
          n.path = lp.path.map(([x, z]) => [x, z]);
          n.leg = 0;
          n.served = Boolean(land.served?.(n));
          if (n.served) bySpot.set(n.home.anchor ?? n.home.site, n);
          n.pos.x = n.post.x;
          n.pos.y = Number.isFinite(n.post.y) ? n.post.y : 0;
          n.pos.z = n.post.z;
          n.ry = n.post.ry;
          n.until = Math.random() * 4;
          continue;
        }
        n.post = postFor(n);
        // the host stands right where people arrive, on the Ascension Deck (layout-spiral.js launchpad.host), and stays there
        if (n.home.near === "launchpad" && L.launchpad.host) (n.yard = n.post), (n.post = { ...L.launchpad.host }), (n.stays = true);
        n.pos.x = n.post.x;
        n.pos.y = n.post.y > -Infinity ? n.post.y : 0;
        n.pos.z = n.post.z;
        n.ry = n.post.ry;
        n.until = Math.random() * 4;
      }
      return roster;
    },
    get brain() {
      return roster.brain;
    },
    get list() {
      return [...all.values()];
    },
    get: (id) => all.get(id),
    /** A land's NPC who serves at one of the land's own spots (an anchor's id, a merchant's site), or null. */
    forSpot: (spotId) => bySpot.get(spotId) ?? null,
    /** A land NPC's quest mark on its nameplate ('!', '?' or ''). */
    mark(id, mark) {
      const n = all.get(id);
      if (!n || (n.mark ?? "") === (mark ?? "")) return;
      n.mark = mark ?? "";
      if (n.e) markPlate(n);
    },
    update,
    /** A public bark: a speech bubble over the NPC when it's near. NPCs never write in the chat. */
    bark(id, text) {
      all.get(id)?.e?.say(text, 7000);
    },
    setTalking(id, on) {
      const n = all.get(id);
      if (n) n.talking = on;
    },
    setSpeaking(id, on) {
      const n = all.get(id);
      if (n) n.speaking = on;
    },
    mood(id, mood) {
      const n = all.get(id);
      if (n && mood === "happy") gesture(n, "Cheer", 1.6);
    },
    /** Where to stand to talk to an NPC: a couple of metres in front of it, facing it. */
    spotNear(id) {
      const n = all.get(id);
      if (!n) return null;
      if (n.home.sea && n.sea && meta.ocean) return meta.ocean.spotNear(n);
      for (const off of [0, 0.6, -0.6, 1.2, -1.2, 2, -2]) {
        const a = n.ry + off;
        const x = n.pos.x + Math.sin(a) * 2.6, z = n.pos.z + Math.cos(a) * 2.6;
        const g = n.stays ? meta.colliders.ground(x, z, n.post.y + 1.5, 0.35) : groundAt(x, z);
        if (g > -Infinity) return { x, y: g + 0.1, z, ry: Math.atan2(n.pos.x - x, n.pos.z - z) };
      }
      return { x: n.pos.x, y: n.pos.y + 0.1, z: n.pos.z + 2.6, ry: Math.PI };
    },
  };
}

/** A land's NPCs in npcs.json (home.land), by the land mode's id (world.js LAND.id). */
const LAND_HOME = { sendlands: "citadel" };

/**
 * A land's NPCs and the dialogue box (talk.js) on a mounted land (world.js calls it in land mode; the Universe's are the
 * social layer's, social/index.js). Waits for the land's install (its ground, rooms and systems), reads the roster, and
 * hands the land's systems a way to them (host.ctx.npcs: realm/citadel/index.js offers "💬 Chat" in its dialogues and
 * puts its quest marks on their nameplates). Once per page; returns { npcs, talk }, or null where the land has none.
 */
let landStarted = null;
export function startLandNpcs(meta) {
  return (landStarted ??= (async () => {
    const id = LAND_HOME[meta.land];
    if (!id) return null;
    await meta.landReady;
    const host = meta.landHost;
    if (!host || !meta.landGround) return null;
    if (!document.querySelector('link[href="/css/meta-social.css"]')) document.head.append(Object.assign(document.createElement("link"), { rel: "stylesheet", href: "/css/meta-social.css" }));
    const [{ landArea, npcPost }, { createTalk }] = await Promise.all([import("/realm/citadel/land.js"), import("./talk.js")]);
    const A = await landArea();
    const npcs = createNpcs({
      meta,
      onTalk: (n) => talk.open(n),
      land: { id, post: (home) => npcPost(home, A), ground: meta.landGround, inside: () => meta.landRooms?.inside() ?? null, served: (n) => Boolean(n.home.anchor || n.home.site) },
    });
    // who you are here: the land's own read of your session (host.js ME), so a Send ID's NPCs remember them
    const who = () => {
      const account = Number(host.ctx?.ME?.account) || 0;
      return { connecting: false, guest: !account, readOnly: false, account, hasId: RH.account > 0 || account > 0, signedIn: account > 0 };
    };
    const talk = createTalk({ meta, npcs, who, toIdOffice: () => location.assign("/world") });
    const spotNpc = (spotId) => npcs.forSpot(spotId);
    host.ctx.npcs = {
      /** The NPC serving at a spot (index.js SPOTS: an anchor's id or a merchant's): { id, name, called }, or null. */
      forSpot: (spotId) => {
        const n = spotNpc(spotId);
        return n ? { id: n.id, name: n.name, called: n.called ?? n.name } : null;
      },
      /** One of its own lines, to open a dialogue with. */
      line: (spotId) => {
        const b = spotNpc(spotId)?.barks;
        return b?.length ? b[Math.floor(Math.random() * b.length)] : null;
      },
      /** Opens the chat (talk.js) with the NPC at a spot, once it stands there. */
      chat: (spotId) => {
        const n = spotNpc(spotId);
        if (n?.e) talk.open(n);
        return Boolean(n?.e);
      },
      /** The giver's mark over its head; false when it isn't drawn (the land then tags the spot itself). */
      mark: (spotId, mark) => {
        const n = spotNpc(spotId);
        if (!n) return false;
        npcs.mark(n.id, mark);
        return Boolean(n.e);
      },
    };
    meta.bus?.on?.("enterPlace", () => talk.close(true));
    let last = 0;
    const frame = (now) => {
      requestAnimationFrame(frame);
      const dt = last ? Math.min(0.05, (now - last) / 1000) : 1 / 60;
      last = now;
      if (!meta.flags.running || Menu.isOpen() || panelIsOpen()) return;
      npcs.update(dt, now / 1000);
      talk.update();
    };
    await npcs.load();
    requestAnimationFrame(frame);
    const out = { npcs, talk };
    window.metaLandNpcs = out; // (the console and tests)
    return out;
  })().catch((e) => (console.error("the land's NPCs could not start", e), null)));
}
