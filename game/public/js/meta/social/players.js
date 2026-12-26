// Other players in your region (and you): their Sendlings through the engine's
// entities (meta.entities), tinted with their colours and wearing their season
// items; trails behind them; nameplates with name, #Send ID and ⚡ level; chat
// bubbles; emotes that play a clip and pop an emoji over the head. Your own
// look (items, trail, colours) is applied here too, on load and after every
// equip or colour change. A player in rocket flight (animation code 6) leans
// and banks on a long flame (avatar.js draws the pose from the entity's
// motion) and leaves a jet of sparks; one floating down (7) sways on a small
// flame with little puffs; one on nitro (8 on foot, 9 flying) burns white-blue
// and streams a hot jet behind. A player who plays as a Sendling (the card's
// `sendling`: { id, name, level, tint, eyeShape, eyeColour, worn }) looks like
// it: its tint pack, its eyes and everything it wears (sendlings/dress.js); a
// card without one draws today's look. Far away (lod.js) a player is the baked
// stand-in in the same colours: its Sendling's tint pack, or its own colours;
// worn items drop at that distance, as Season items always have.
import { defaultColors, plateText } from "./looks.js";
import { NET } from "../../net.js";
import { rhPictureSrc } from "../../sendrh/face.js";
import { colorsOf, dressAvatar } from "../sendlings/dress.js";
import { setMyWrap, wrapOfLook } from "../wrap.js";
import { EMOTE } from "./emote-list.js";

export { EMOTE, EMOTES } from "./emote-list.js"; // (every emote: the six world ones and the Sendy emotes)

const el = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
};

/** An emoji (and word) that floats up over a head and fades: a label for 1.8 s. */
export function popEmote(labels, anchor, y, name) {
  const em = EMOTE[name];
  if (!em) return;
  const wrap = el("div", "meta-emote-pop");
  const inner = el("span", null);
  inner.append(el("i", null, em.emoji));
  if (em.word) inner.append(el("b", null, em.word));
  wrap.append(inner);
  const tag = labels.add({ anchor, el: wrap, y, far: 60, priority: 4 });
  tag.force = true;
  setTimeout(() => tag.remove(), 1800);
}

export function createPlayers({ meta, trails }) {
  const list = new Map(); // server id -> { id, account, name, lv, badge, loadout, colors, sendling, e, look }
  let youId = 0;
  const myLook = {}; // dressAvatar()'s token for your avatar
  // sendling: the Sendling you play as (null: none); chain: it was read from the chain (sendlings/index.js), which the
  // server's copy of it never overrides (the server's read may be a beat behind your own move)
  const me = { loadout: {}, colors: null, sendling: null, chain: false, trail: null };
  trails.follow("you", meta.avatar.root, () => meta.player.yaw, () => meta.avatar.motion);

  // your own chat bubble (players see theirs over the entity; you see yours over you)
  const myBubble = el("div", "meta-bubble meta-bubble-you");
  myBubble.hidden = true;
  const myTag = meta.labels.add({ anchor: meta.avatar.root, el: myBubble, y: 3.0, far: 80, priority: 3, inside: true });
  let myBubbleT = 0;

  function plate(p) {
    const { name, sub, pet } = plateText({ ...p, oneId: Boolean(NET.sendrh) });
    p.e?.setName(name, sub, pet);
    p.e?.setFace?.(rhPictureSrc(p.badge?.picture)); // signed in with SendRH.com: their picture there (sendrh/face.js)
  }
  /** The far stand-in's colours (lod.js): the Sendling's tint pack, else the player's own (the newest look wins). */
  async function farTints(p) {
    const n = (p.farN = (p.farN ?? 0) + 1);
    const tints = await colorsOf({ colors: p.colors ?? defaultColors(), sendling: p.sendling });
    if (list.get(p.id) === p && n === p.farN) p.e?.setFarColors(tints);
  }
  async function dress(p) {
    wrapOfLook(p.sendling).then((w) => list.get(p.id) === p && p.e && (p.e.wrap = w)); // (their Vehicle wrap: on whatever they ride, entities.js)
    if (!p.e?.avatar) return;
    farTints(p);
    const trail = await dressAvatar(p.e.avatar, { loadout: p.loadout ?? {}, colors: p.colors ?? defaultColors(), sendling: p.sendling }, p.look);
    if (list.get(p.id) === p) trails.set(`p:${p.id}`, trail);
  }

  function add(card) {
    if (!card || card.id === youId) return;
    remove(card.id);
    const p = { id: card.id, account: card.account, name: card.name, lv: card.lv ?? null, badge: card.badge ?? null, loadout: card.loadout ?? {}, colors: card.colors ?? null, sendling: card.sendling ?? null, ski: card.ski ?? null, car: card.car ?? null, look: {} };
    const pp = Array.isArray(card.p) ? card.p : [0, 0, 0];
    p.e = meta.entities.add(`p:${card.id}`, { kind: "player", p: pp, ry: card.ry ?? 0, colors: p.colors ?? defaultColors() });
    p.e.who = card.name; // (their skateboard's look, by name: skate/net.js lookOf)
    p.e.auraOff = card.aura === false; // (their aura switched off: L; world.js draws none)
    p.e.car = p.car; // (the car they drive on the Send Sky Circuit: entities.js draws it under them)
    p.e.push(pp, card.ry ?? 0, card.a ?? 0);
    plate(p);
    list.set(p.id, p);
    if (p.sendling) farTints(p); // far away it already wears its tint pack, before the full model is dressed
    if (p.sendling) wrapOfLook(p.sendling).then((w) => list.get(p.id) === p && (p.e.wrap = w));
    trails.follow(`p:${p.id}`, p.e.root, undefined, () => p.e.avatar?.motion);
    p.e.avatar?.ready.then(() => list.get(p.id) === p && dress(p));
    return p;
  }
  function remove(id) {
    const p = list.get(id);
    if (!p) return;
    list.delete(id);
    trails.drop(`p:${id}`);
    meta.entities.remove(`p:${id}`);
  }
  function clear() {
    for (const id of [...list.keys()]) remove(id);
  }

  function emote(p, name) {
    const em = EMOTE[name];
    if (!em || !p?.e) return;
    p.e.avatar?.gesture(em.clip, name === "sit" ? 2.6 : 1.8);
    if (name === "sit") p.e.avatar?.squash(-0.9);
    popEmote(meta.labels, p.e.root, 3.0, name);
    meta.bus.emit("entityEmote", { id: `p:${p.id}`, emote: name });
  }

  /**
   * Your own look: items, trail, colours and the Sendling you play as, worn now. `sendling` undefined keeps it;
   * `chain: true` says it was read from the chain (then only another chain read replaces it).
   */
  async function setMine({ loadout, colors, sendling, chain = false } = {}) {
    if (loadout) me.loadout = loadout;
    if (colors) me.colors = colors;
    if (sendling !== undefined && (chain || !me.chain)) {
      me.sendling = sendling;
      if (chain) me.chain = true;
    }
    me.trail = await dressAvatar(meta.avatar, { loadout: me.loadout ?? {}, colors: me.colors ?? defaultColors(), sendling: me.sendling }, myLook);
    trails.set("you", me.trail);
    setMyWrap(await wrapOfLook(me.sendling)); // (your Vehicle wrap: on whatever you ride, wrap.js)
  }

  return {
    get size() {
      return list.size;
    },
    get list() {
      return [...list.values()];
    },
    get me() {
      return me;
    },
    get youId() {
      return youId;
    },
    get: (id) => list.get(id),
    byAccount: (account) => [...list.values()].find((p) => p.account === account) ?? null,
    /** A welcome: you, and everyone already in your instance. */
    welcome(m) {
      clear();
      youId = m.you?.id ?? 0;
      for (const c of m.players ?? []) add(c);
    },
    join: add,
    leave: remove,
    clear,
    /**
     * A snapshot: [[id, x, y, z, ry, a, ms], …] (your own row is skipped), `n` the server's time it was made, `off` the
     * server's clock less this page's: each move is drawn at the moment it was made (n + ms), not when its snapshot came.
     */
    states(rows, n, off = null) {
      const now = performance.now(), timed = Number.isFinite(n) && Number.isFinite(off);
      for (const r of rows) {
        if (r[0] === youId) continue;
        list.get(r[0])?.e.push([r[1], r[2], r[3]], r[4], r[5], now, timed && Number.isFinite(r[6]) ? n + r[6] - off : null);
      }
    },
    chat(m) {
      if (m.id === youId) {
        myBubble.textContent = m.text;
        myBubble.hidden = false;
        myTag.force = true;
        clearTimeout(myBubbleT);
        myBubbleT = setTimeout(() => ((myBubble.hidden = true), (myTag.force = false)), 6000);
        return;
      }
      list.get(m.id)?.e.say(m.text, 6500);
    },
    /** Their aura off or on ({ id, on }: the world's "aura", from their L). */
    aura(m) {
      const p = list.get(m.id);
      if (p?.e) p.e.auraOff = m.on === false;
    },
    emote(m) {
      if (m.id === youId) return; // you played it when you pressed it
      emote(list.get(m.id), m.e);
    },
    look(m) {
      if (m.id === youId) return setMine({ loadout: m.loadout ?? me.loadout, colors: m.colors ?? me.colors, sendling: "sendling" in m ? m.sendling : undefined });
      const p = list.get(m.id);
      if (!p) return;
      if (m.loadout) p.loadout = m.loadout;
      if (m.colors) p.colors = m.colors;
      if (m.lv) p.lv = m.lv; // their Sendy Universe level (the server's)
      if ("badge" in m) p.badge = m.badge ?? null; // SendRH.com: the badge and their Send Power from there (the server's)
      if ("sendling" in m) p.sendling = m.sendling ?? null;
      if ("ski" in m) p.ski = m.ski ?? null; // their ski gear (ski/gear.js draws it while they ski)
      if ("car" in m) p.car = p.e.car = m.car ?? null; // the car they chose (entities.js draws it while they drive)
      if ("aura" in m) p.e.auraOff = m.aura === false; // (a land's look carries it: land/presence.js)
      plate(p);
      dress(p);
    },
    setMine,
    /** Every frame: the jets of the players in flight or on nitro and the puffs of those floating down (a few sparks each, near you only). */
    update(dt, reduced) {
      const fx = meta.fx, cam = meta.camera.position;
      if (!fx) return;
      for (const p of list.values()) {
        const av = p.e?.avatar, mo = av?.motion;
        if (!mo || (!mo.fly && !mo.float && !mo.nitro)) continue;
        const r = p.e.root.position;
        if ((r.x - cam.x) ** 2 + (r.z - cam.z) ** 2 > 70 * 70) continue;
        const f = av.flameAt((p.flame ??= r.clone())); // where the jet leaves from (one vector per player, reused)
        p.jet = (p.jet ?? 0) + dt * (mo.nitro ? (reduced ? 10 : 48) : mo.fly ? (reduced ? 8 : 22) : reduced ? 1.5 : 3.5);
        if (p.jet < 1) continue;
        const n = Math.floor(p.jet);
        p.jet -= n;
        const yaw = p.e.root.rotation.y, back = -Math.min(0.8, mo.speed / 18);
        if (mo.fly || mo.nitro) fx.jet(f.x, f.y, f.z, Math.sin(yaw) * back, mo.fly ? -1 : -0.35, Math.cos(yaw) * back, mo.nitro ? 1 : Math.max(0, Math.min(1, (av.thrust - 1.5) / 2.1)), n, mo.nitro);
        else if (mo.vy < -1) fx.puff(f.x, f.y - 0.1, f.z);
      }
    },
    /** Colours on you for a moment (the picker's live preview); setMine({}) puts the saved ones back. */
    previewColors: (c) => meta.avatar.setTints(c),
  };
}
