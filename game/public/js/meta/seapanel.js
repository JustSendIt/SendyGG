// The Menu's "🌊 The Sea" (UNIVERSE.md §9: no feature more than three clicks away): how to swim on this
// device, a dive into the water near you, the sea folk (each a swim to their spot) and the sea life to find.
// Menu → The Sea → Dive in (or a sea friend) is three clicks. ocean.js registers it once the sea is up.
import { h } from "../ui.js";
import { Menu } from "./menu.js";
import { Chip } from "./sounds.js";
import { SPECIES } from "./sea/species.js";
import { go } from "../nav.js";

const LIFE = [
  ["🐟", "Gm Guppies", "lime schools near the surface: keep still and they come to look; say gm (E) and they ring round you"],
  ["🔴", "Laser Minnows", "ink-dark schools with glowing eyes, deeper down, quick to scatter"],
  ["💎", "Diamond Tetras", "glassy schools that glint in the light"],
  ["🦑", "Rocket Squids", "they jet off on a puff of flame when you come close"],
  ["🪼", "Moon Jellies", "pulsing their way up toward the moon; boop one (E)"],
  ["🐡", "Derp Puffers", "they puff up, spikes and all, when you're near; poke one (E)"],
  ["🐚", "HODL Clams", "on the reefs, snapping shut on their pearls; knock (E) for a lecture"],
  ["🌊", "Mantas, a passing whale, kelp forests, neon coral", "the whale surfaces to blow now and then: listen for its song"],
];
const depthOf = (s) => (s.bed ? `on the floor, ${s.band[0]}–${s.band[1]} m down` : `${s.band[0] < 1 ? "the surface" : `${s.band[0]} m`} to ${s.band[1]} m down`);

/** The sheet. meta: the world API; ocean: ocean.js's. */
export function registerSeaPanel(meta, ocean) {
  const touch = () => meta.controls.state.touch || matchMedia("(pointer: coarse)").matches, pad = () => meta.controls.state.pad;
  async function toWorld() {
    if (!meta.flags.under && meta.flags.visible) return;
    const back = new Promise((r) => {
      const off = meta.bus.on("resume", () => (off(), setTimeout(r, 50)));
      setTimeout(r, 1500);
    });
    go("world");
    await back;
  }
  async function diveIn() {
    Menu.closePanel();
    await toWorld();
    const s = ocean.diveSpot();
    const from = meta.player.pos;
    meta.fx.warp(from.x, from.y, from.z, "#00e5ff");
    Chip.play("warp");
    meta.snapTo([s.x, s.y, s.z], s.ry);
    meta.cam.snap(meta.player);
    meta.bus.emit("teleport", { reason: "warp", p: meta.player.pos, region: meta.layout.regionAt(s.x, s.z) });
  }
  // the dolphins: call them (or send them off), and whether they offer on their own
  function dolphinRow() {
    const d = ocean.dolphins;
    if (!d) return null;
    const row = h("div.row.wrap.meta-sea-dolphins");
    const draw = () => {
      const helping = d.help.helping;
      row.replaceChildren(
        h("button.btn.btn-sm", { type: "button", class: helping ? "btn-ghost" : "btn-primary", "data-tip": helping ? "Send the dolphins off (call them back any time)" : "The dolphins come and speed you along at 3× (from land, you dive in first)", onclick: () => (helping ? d.dismiss() : (Menu.closePanel(), toWorld().then(() => d.call()))) && draw() }, helping ? "🐬 Dismiss the dolphins" : "🐬 Call the dolphins"),
        h("label.meta-sea-toggle", { "data-tip": "When you swim far past the shore, a pod swims up and asks if you'd like a hand" }, h("input", { type: "checkbox", checked: d.offers, onchange: (e) => (d.offers = e.target.checked) }), " Offer help when I swim far out"),
      );
    };
    draw();
    return row;
  }
  function open() {
    const how = touch()
      ? [["Stick", "swim"], ["⤒ held", "swim up (at the surface: a tap hops out, twice flies)"], ["⤓ held", "dive"], ["⚡", "a torpedo dash"], ["🔦", "the dive light, deep down"], ["E", "talk, poke, say gm"]]
      : pad()
        ? [["Left stick", "swim (full tilt is faster)"], ["A held", "swim up (at the surface: a tap hops out, twice flies)"], ["B held", "dive"], ["RB", "a torpedo dash"], ["X", "talk, poke, say gm"]]
        : [["WASD", "swim"], ["Shift", "faster (uses more air under water)"], ["Space held", "swim up; at the surface a tap hops out, twice flies"], ["C held", "dive"], ["W W", "a torpedo dash (nitro)"], ["L", "the dive light, deep down (on your scuba mask)"], ["E", "talk, poke, say gm"]];
    const folk = (window.metaSocial?.npcs?.list ?? []).filter((n) => n.home?.sea);
    const body = [
      h("p.meta-sea-lede", "The water all round the land is yours to swim: dive for the sea life, talk to the sea folk, and climb out at any shore. Under the water, watch your 🫧 air; run out and the sea just floats you up. Nothing here hurts."),
      h("div.row.wrap", h("button.btn.btn-primary.meta-sea-dive", { type: "button", "data-tip": "Warp into the water near you", onclick: diveIn }, "🌊 Dive in here")),
      h("h3.meta-sea-h", "How to swim"),
      h("ul.meta-sea-keys", how.map(([k, v]) => h("li", h("kbd", k), " ", v))),
      folk.length ? h("h3.meta-sea-h", "The sea folk", h("small", " · each with a brain of their own; they share their air while you talk")) : null,
      folk.length
        ? h(
            "ul.meta-sea-folk",
            folk.map((n) =>
              h(
                "li",
                h("span.meta-sea-face", h("img", { src: `/${n.portrait ?? `img/meta/portraits/${n.id}-neutral.png`}`, alt: "", width: 56, height: 56, loading: "lazy", decoding: "async" })),
                h("span.meta-sea-txt", h("b", n.name), h("small", n.title), h("small", n.home?.depth > 0.5 ? `about ${Math.round(n.home.depth)} m down` : "at the surface")),
                h("button.btn.btn-ghost.btn-sm", { type: "button", "data-tip": `Swim beside ${n.name} (then E to talk)`, "aria-label": `Go to ${n.name}`, onclick: () => (Menu.closePanel(), toWorld().then(() => window.metaSocial?.warpToNpc(n.id))) }, "⤳ Swim there"),
              ),
            ),
          )
        : null,
      h("h3.meta-sea-h", "🐬 The dolphins", h("small", " · swim far out and a pod comes to help: 3× speed")),
      dolphinRow(),
      h("h3.meta-sea-h", "The deep", h("small", " · past the shelf the floor drops away to about 118 m; your 🤿 scuba gear goes on by itself")),
      h("div.row.wrap", h("button.btn.btn-sm.btn-primary", { type: "button", "data-tip": "Every treasure chest on the deep floor, its clue and what you found: each holds an ocean, pirate or gold wearable", onclick: () => (Menu.closePanel(), ocean.treasure?.openMap()) }, "🗺️ Treasure map")),
      h("ul.meta-sea-life", SPECIES.map((s) => h("li", h("span", { "aria-hidden": "true" }, s.icon), " ", h("b", s.name), ` (${depthOf(s)}): ${s.note}`))),
      h("h3.meta-sea-h", "Sea life to find"),
      h("ul.meta-sea-life", LIFE.map(([i, name, what]) => h("li", h("span", { "aria-hidden": "true" }, i), " ", h("b", name), `: ${what}`))),
      h("p.dim.meta-sea-small", "The sea's creatures are the game's own, never tokens or money."),
    ];
    Menu.panel({ id: "sea", title: "🌊 The Sea", body, wide: true });
  }
  Menu.register("sea", { open, label: "The Sea", sub: "Swim, dive, meet the sea folk" });
  return { open, diveIn };
}
