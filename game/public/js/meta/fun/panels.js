// The fun on the way's two sheets (Menu.panel): the Glitchdex (every species,
// seen or caught, how many and the best level, its type and rarity, where it
// lives, and the type stars) and Shards & secrets (shards by region, the hints
// to the hidden ones, today's Send Blocks, the stars). Both read progress.js;
// a guest's is this browser's, and says so. No three.js here.
import { h } from "../../ui.js";
import { LOCATIONS, REGIONS } from "../../engine/locations.js";
import { areaName, wildNames } from "../area.js";
import { Menu } from "../menu.js";
import { GEM_SVG, STAR_SVG } from "./hud.js";
import { ST, TYPE_LOOK, refresh, setName, starName, worldItems } from "./progress.js";
import { getSendId, isGuest } from "../../engine/guest.js";
import { leftWords, resetWords } from "../../engine/dayclock.js";

const regionName = (r) => REGIONS[r]?.name ?? r;
const toIdOffice = () => (Menu.closePanel(), getSendId());
const guestNote = (what) =>
  h(
    "div.fun-guest",
    h("p", `You're playing as a guest, so your ${what} live in this browser only. Get a Send ID and you'll be asked, once, whether to bring them to it (stars of space you fly to again); signing in with it keeps them wherever you play.`),
    h("button.btn.btn-primary.btn-sm", { type: "button", "data-tip": isGuest() ? "Make your free account and Send ID: one screen, no wallet needed" : "The Send ID Office: get your Send ID or sign in", onclick: toIdOffice }, isGuest() ? "🆔 Sign up free" : "🆔 Get a Send ID"),
  );

/** The Glitchdex sheet. */
export async function openGlitchdex() {
  const [w] = await Promise.all([worldItems(), ST.ready ? null : refresh()]);
  const list = w.speciesList;
  const caught = list.filter((g) => ST.dex.has(g.id)).length;
  const seen = list.filter((g) => ST.seen.has(g.id) || ST.dex.has(g.id)).length;
  const typeRow = ["pump", "dump", "hodl"].map((t) => {
    const of = list.filter((g) => g.type === t), got = of.filter((g) => ST.dex.has(g.id)).length, star = ST.stars.includes(`dex:${t}`);
    return h(
      "div.fun-dex-type",
      // (a tip on a row that is not a button never shows: the row says it itself, to a pointer and to a screen reader)
      { "data-type": t, role: "group", title: `${TYPE_LOOK[t].word} Glitchlings: catch all ${of.length} for a star`, "aria-label": `${TYPE_LOOK[t].word} Glitchlings: ${got} of ${of.length} caught. Catch all ${of.length} for a star` },
      h("span.fun-dex-type-ico", { "aria-hidden": "true" }, TYPE_LOOK[t].icon),
      h("b", TYPE_LOOK[t].word),
      h("span.fun-dex-type-n", `${got}/${of.length}`),
      h("span.fun-dex-type-star", { html: STAR_SVG, "data-on": String(star), "aria-label": star ? "star earned" : "no star yet" }),
    );
  });
  const cards = list.map((g) => {
    const d = ST.dex.get(g.id), met = ST.seen.has(g.id) || Boolean(d);
    const state = d ? "caught" : met ? "seen" : "unseen";
    const T = TYPE_LOOK[g.type];
    return h(
      "article.fun-dex-card",
      { "data-state": state, "data-type": g.type, style: { "--type": T.color } },
      h("span.fun-dex-no", `#${String(g.no).padStart(2, "0")}`),
      h("img.fun-dex-face", { src: `/img/meta/portraits/${g.id}-${d ? "happy" : "neutral"}.png`, alt: met ? g.name : "An unknown Glitchling", width: 72, height: 72, loading: "lazy" }),
      h("b.fun-dex-name", met ? g.name : "???"),
      h("div.fun-dex-tags", h("span.fun-type", { "data-type": g.type }, `${T.icon} ${T.word}`), g.rarity === "rare" ? h("span.fun-rare", "✦ Rare") : h("span.fun-common", "Common")),
      h("small.fun-dex-status", d ? `Caught ×${d.count} · best Lv ${d.best}` : met ? "Seen, not caught yet" : "Not met yet"),
      h("small.fun-dex-home", `Lives in ${g.regions.map(wildNames).join(", ")}`),
    );
  });
  Menu.panel({
    id: "glitchdex",
    title: "👾 Glitchdex",
    wide: true,
    body: [
      h(
        "div.fun-dex-sum",
        h("div.fun-stat", h("b", `${caught}`, h("small", `/${list.length}`)), h("span", "caught")),
        h("div.fun-stat", h("b", `${seen}`, h("small", `/${list.length}`)), h("span", "seen")),
        h("div.fun-dex-types", typeRow),
      ),
      ST.guest ? guestNote("catches") : null,
      h("div.fun-dex-grid", cards),
      h("p.fun-note", "Glitchlings live in the tall neon grass all over the world. Walk through it and something may stir: weaken it with the type that beats its own (Pump beats Hodl, Hodl beats Dump, Dump beats Pump), then throw a Capture Cube. Glitchlings are the game's own creatures: never tokens, never money."),
    ],
  });
}

/** The Shards & secrets sheet. */
export async function openShards() {
  const [w] = await Promise.all([worldItems(), ST.ready ? null : refresh()]);
  const regions = Object.keys(w.shardRegions);
  const placed = w.shards.length, found = w.shards.filter((s) => ST.found.has(s.id)).length;
  const hidden = w.shards.filter((s) => s.hidden);
  const left = Math.max(0, ST.backAt - Date.now());
  const back = leftWords(left); // (the server's day: the same moment every daily thing turns over, engine/dayclock.js)
  const rows = regions.map((r) => {
    const ids = w.shardRegions[r], got = ids.filter((id) => ST.found.has(id)).length, star = ST.stars.includes(`shards:${r}`);
    return h(
      "div.fun-region",
      { style: { "--region": REGIONS[r]?.color ?? "#c6f000" } },
      h("b", setName(r)),
      h("span.fun-region-bar", h("i", { style: { width: `${Math.round((got / ids.length) * 100)}%` } })),
      h("span.fun-region-n", `${got}/${ids.length}`),
      h("span.fun-dex-type-star", { html: STAR_SVG, "data-on": String(star), "aria-label": star ? "star earned" : "no star yet" }),
    );
  });
  const secrets = hidden.map((s) =>
    h("li.fun-secret", { "data-found": String(ST.found.has(s.id)) }, h("span.fun-secret-mark", { "aria-hidden": "true" }, ST.found.has(s.id) ? "✓" : "🔍"), h("span", h("b", `${areaName(s.place) || regionName(s.region)} · near ${LOCATIONS[s.place]?.name ?? s.place}`), h("small", ST.found.has(s.id) ? "Found!" : s.hint))),
  );
  const stars = ST.stars.length ? ST.stars.map((s) => h("li.fun-starline", h("span", { html: STAR_SVG }), starName(s))) : [h("li.fun-starline.dim", "No stars yet: find every placed shard of a set, or catch every Glitchling of a type.")];
  Menu.panel({
    id: "shards",
    title: "💠 Shards & secrets",
    wide: true,
    body: [
      h(
        "div.fun-dex-sum",
        h("div.fun-stat", h("b", { html: `${GEM_SVG} ${ST.shards}` }), h("span", "world shards")),
        h("div.fun-stat", h("b", { html: `${STAR_SVG} ${ST.stars.length}` }), h("span", "stars")),
        h("div.fun-stat", h("b", `${found}`, h("small", `/${placed}`)), h("span", "placed shards found")),
        h("div.fun-stat", h("b", `${ST.blocks.size}`, h("small", `/${w.blocks.length}`)), h("span", `Send Blocks bopped today · back in ${back}`)),
      ),
      h("section.fun-sec", h("h3.fun-h", "The five sets"), h("div.fun-regions", rows)),
      h("section.fun-sec", h("h3.fun-h", "🔍 Secrets"), h("p.fun-note", "Hidden shards hide off the paths: behind buildings, in quiet corners, and up high where only a double jump (or a rocket flight) reaches."), h("ul.fun-secrets", secrets)),
      h("section.fun-sec", h("h3.fun-h", "★ Stars"), h("ul.fun-starlist", stars)),
      h("p.fun-note", `Bop a Send Block from below for a few shards (each one gives once a day) and catch what runs out: its power is yours for five minutes. ${resetWords()}. Placed shards are yours once, for good. Shards and stars are the game's own: never tokens, never money.`),
      ST.guest ? guestNote("shards and stars") : null,
    ],
  });
}
