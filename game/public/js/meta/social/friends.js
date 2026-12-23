// Frens in the world (SendRH.com's word since 2026-12-04: a follow is a Fren request, both ways and you're Frens;
// UNIVERSE.md §6 "Friends"; the server half is game/meta/friends.mjs): the "👫 Frens" part of the Menu's "Chat, Frens & NPCs".
//
//   who      your Send ID's friends: the Send IDs you follow that follow you back, read from the chain's
//            follow graph the way Frens Plaza reads it (RhFollowed, game/play/wall.js)
//   where    which of them are in the world now, in which region, and whether their part of it has room
//            (POST /api/rh/meta/friends: the server answers only for friends, so a one-way follow sees nothing)
//   ⤳ Warp   into their instance (the server checks you're friends) and beside them; a friend up in space
//            is flown to, never warped to
//   👋 Wave  they see it in their chat wherever they are, and the server keeps nothing
//
// Frens Plaza (where follows happen) stays one tap away.
import { NET } from "../../chain.js";
import { REGIONS } from "../../engine/locations.js";
import { WORLDS, districtName, worldOfRegion } from "../worlds.js";
import { clear, h } from "../../ui.js";
import { RH } from "../../sendrh/rh.js";
import { withRhFace } from "../../sendrh/face.js";
import { Menu } from "../menu.js";

const REFRESH_MS = 15_000; // who's in the world, while the panel is open
const WAVE_AGAIN_MS = 20_000; // the server's own: the same friend once per 20 s
const regionName = (r) => (r === "space" ? "up in space" : REGIONS[r]?.name ?? districtName(r) ?? r ?? "");
/** The other world a friend is in (Sendy Universe or the Playground), or null: the same one, or a part both share. */
const otherWorld = (o) => {
  const w = worldOfRegion(o?.region), here = window.meta?.world ?? null;
  return w && here && w !== here ? WORLDS[w] : null;
};
const hue = (n) => (Math.imul(Number(n) || 7, 2654435761) >>> 0) % 360;

/** Your friends from the chain: { friends: [{ account, name, avatar, picture }], following, followers }. */
async function readGraph(account) {
  const wall = await import("../../game/play/wall.js");
  const { following, followers } = await wall.graphOf(account);
  const mutual = [...following].filter((a) => followers.has(a));
  const ps = mutual.length ? await wall.people(mutual) : new Map();
  const friends = mutual.map((a) => ({ account: a, name: wall.handleOf(ps.get(a)), avatar: ps.get(a)?.avatar ?? null, picture: ps.get(a)?.rhPicture ?? null }));
  return { friends: friends.sort((x, y) => x.name.localeCompare(y.name)), following: following.size, followers: followers.size };
}
/** Which of `accounts` are friends in the world now: Map account -> { region, instance, room, name }. */
async function readOnline(accounts) {
  if (!accounts.length) return new Map();
  const r = await fetch(`/api/rh/meta/friends${NET.q}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ accounts }), credentials: "same-origin" });
  if (!r.ok) throw new Error((await r.json().catch(() => null))?.error ?? `the world said ${r.status}`);
  return new Map(((await r.json()).online ?? []).map((o) => [o.account, o]));
}

/**
 * The section, drawn into the social panel. ctx: { link, chat, who, warpToFriend, toIdOffice, signIn, signUp }.
 * Returns { el, stop } (stop when the panel closes).
 */
export function friendsSection(ctx) {
  const el = h("section.meta-soc-friendsec", { "aria-label": "Frens" });
  const list = h("ul.meta-soc-players.meta-soc-friendlist", { "aria-live": "polite" });
  let graph = null; // { friends, following, followers }
  let online = new Map();
  let err = "";
  let loading = true;
  let alive = true;
  let timer = 0;
  const waved = new Map(); // account -> when you last waved (the button rests meanwhile)
  const busy = new Set(); // accounts being warped to

  const refreshBtn = h("button.btn.btn-ghost.btn-sm.meta-soc-refresh", { type: "button", "data-tip": "Read your Frens again (who you follow, who follows you, who's in the world)", "aria-label": "Refresh Frens", onclick: () => load(true) }, "↻");
  const head = h("h3.meta-soc-h");

  function row(f) {
    // (a friend in the Playground, @send's alone on the public game: to anyone else, just not in the world)
    const seen = online.get(f.account);
    const o = seen && !NET.playground && worldOfRegion(seen.region) === "playground" ? null : seen;
    const here = ctx.link.open && o && o.region === ctx.link.region_ && o.instance === ctx.link.instance;
    const space = o?.region === "space";
    const away = otherWorld(o); // (in the other world: the warp takes you there)
    const canWarp = Boolean(o) && (o.room || here || away) && !busy.has(f.account); // (up in space: beside them only in the Holo Moon)
    const restUntil = (waved.get(f.account) ?? 0) + WAVE_AGAIN_MS;
    const resting = restUntil > Date.now();
    const status = !o ? "Not in the world right now" : space ? "🚀 Up in space (a warp finds them in the Holo Moon)" : `● In ${regionName(o.region)}${away ? ` (${away.name})` : here ? ", right here" : o.room ? "" : " (that part of the world is full)"}`;
    return h(
      `li.meta-soc-player.meta-soc-friend${o ? ".is-on" : ""}`,
      withRhFace(h("span.meta-soc-ava", { style: { "--ava-hue": String(hue(f.account)) }, "aria-hidden": "true" }, f.avatar || (f.name.replace(/^@/, "")[0] ?? "#").toUpperCase()), f.picture), // their SendRH.com picture (sendrh/face.js)
      h("span.meta-soc-who", h("b", f.name), h(`small${o ? "" : ".is-off"}`, status)),
      o
        ? h(
            "span.meta-soc-acts",
            h(
              "button.btn.btn-primary.btn-sm",
              { type: "button", disabled: !canWarp || null, "data-tip": away ? `Go to ${away.name}, where ${f.name} is (in ${regionName(o.region)})` : space && canWarp ? `Warp beside ${f.name} if they're in the Holo Moon (out in open space, fly up to find them)` : canWarp ? `Warp beside ${f.name}${here ? "" : ` in ${regionName(o.region)}`}` : `${f.name}'s part of the world is full right now`, title: canWarp ? null : "Their part of the world is full", onclick: () => warp(f, o) },
              busy.has(f.account) ? "Warping…" : "⤳ Warp to",
            ),
            h("button.btn.btn-ghost.btn-sm", { type: "button", disabled: resting || null, "data-tip": `Wave at ${f.name}: they see it in their chat, wherever they are`, title: resting ? "Waved: give it a moment" : null, onclick: () => wave(f) }, resting ? "👋 Waved" : "👋 Wave"),
          )
        : null,
    );
  }

  function draw() {
    if (!alive) return;
    const w = ctx.who();
    const friends = graph?.friends ?? [];
    const nOn = friends.filter((f) => online.has(f.account)).length;
    clear(head, "👫 Frens", h("small", graph ? ` · ${friends.length} Fren${friends.length === 1 ? "" : "s"}${w.signedIn ? ` · ${nOn} in the world now` : ""}` : ""), w.hasId ? refreshBtn : null);
    const plaza = h("p.meta-soc-friends", "A follow is a Fren request; follow each other and you're Frens. Add Frens at Frens Plaza. ", h("button.btn.btn-ghost.btn-sm", { type: "button", "data-tip": "Open Frens Plaza: Fren requests, who follows you", onclick: () => Menu.openPlace("plaza") }, "🤝 Frens Plaza"), " ", h("a.btn.btn-ghost.btn-sm", { href: "https://sendrh.com/messages", target: "_blank", rel: "noopener noreferrer", "data-tip": "Opens Messages on SendRH.com in a new tab: private chats with your Frens there, locked in your own browser, and Rockets" }, "✉️ Messages ↗"));
    let body;
    if (w.noAccount) body = h("p.meta-soc-note", "Frens need an account: sign up free (no wallet), then add Frens at Frens Plaza. ", h("button.btn.btn-primary.btn-sm", { type: "button", "data-tip": "Make your free account and Send ID: one screen, no wallet needed", onclick: () => ctx.signUp() }, "🆔 Sign up free"));
    else if (!(RH.account > 0)) body = h("p.meta-soc-note", "Frens need a Send ID: get yours at the ID Office. ", h("button.btn.btn-primary.btn-sm", { type: "button", "data-tip": "Warp to the ID Office's door", onclick: () => (Menu.closePanel(), ctx.toIdOffice()) }, "⤳ Get your Send ID"));
    else if (loading && !graph) body = h("p.dim", { "aria-busy": "true" }, "Reading your Frens…");
    else if (err && !graph) body = h("p.meta-soc-note", `Couldn't read your Frens: ${err} `, h("button.btn.btn-ghost.btn-sm", { type: "button", "data-tip": "Try again", onclick: () => load(true) }, "Try again"));
    else if (!friends.length) body = h("p.dim", `No Frens yet: nobody you follow follows you back. You follow ${graph.following} and ${graph.followers} follow you.`);
    else {
      const sorted = [...friends].sort((a, b) => Number(online.has(b.account)) - Number(online.has(a.account)));
      clear(list, sorted.map(row));
      body = [
        !w.signedIn ? h("p.meta-soc-note", "Sign in to your Send ID to see which Frens are in the world. ", h("button.btn.btn-primary.btn-sm", { type: "button", "data-tip": "One signature, no gas", onclick: () => ctx.signIn().then(() => load(true)) }, "Sign in")) : null,
        list,
        err ? h("p.dim", `Who's in the world couldn't be read just now (${err}): it tries again by itself.`) : null,
      ];
    }
    clear(el, head, body, graph && friends.length ? h("p.dim.meta-soc-counts", `You follow ${graph.following} · ${graph.followers} follow you`) : null, plaza);
  }

  async function load(full = false) {
    clearTimeout(timer);
    if (!alive) return;
    const w = ctx.who();
    if (w.noAccount || !(RH.account > 0)) return (loading = false), draw();
    if (full || !graph) {
      loading = true;
      err = "";
      draw();
      try {
        graph = await readGraph(Number(RH.account));
      } catch (e) {
        err = e?.message ?? String(e);
      }
      loading = false;
    }
    if (graph?.friends.length && w.signedIn) { // (the session says who you are; the world socket may still be catching up)
      try {
        online = await readOnline(graph.friends.map((f) => f.account));
        err = "";
      } catch (e) {
        err = e?.message ?? String(e);
      }
    } else online = new Map();
    draw();
    if (alive && graph?.friends.length) timer = setTimeout(() => load(false), REFRESH_MS);
  }

  async function warp(f, o) {
    busy.add(f.account);
    draw();
    Menu.closePanel();
    const ok = await ctx.warpToFriend(f.account, o.region);
    busy.delete(f.account);
    if (!ok) ctx.chat.add("sys", o.region === "space" ? `Couldn't warp beside ${f.name}: they're out in open space, not in the Holo Moon. Fly up to find them (a launch pad gets you there), or warp into the Holo Moon from the Menu.` : `Couldn't warp beside ${f.name}: they moved on, or their part of the world filled up. Try again from the Menu.`);
  }
  function wave(f) {
    if (!ctx.link.send({ t: "wave", to: f.account })) return ctx.chat.add("err", "The world isn't connected right now: your wave wasn't sent. It reconnects by itself.");
    waved.set(f.account, Date.now());
    draw();
    setTimeout(draw, WAVE_AGAIN_MS + 50);
  }

  draw();
  load(true);
  return {
    el,
    stop() {
      alive = false;
      clearTimeout(timer);
    },
  };
}
