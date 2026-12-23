// The Card Museum: one renderer for every
// id in the diamond's ledger. Each card on these walls is an SVG the diamond
// draws itself (uriSvgOf) from on-chain data, with JSON metadata (uriJsonOf)
// and a full data URI (uriOf); the card's fields come from uriCardOf. Sendy is
// the guide.
//   The hall           your things, framed; click one to step up close
//   The archive desk   look up any ledger id's card
//   Visiting collections  the cast's walls
import { C, KIND, TOKEN, kindOf, makeId } from "../../chain.js";
import { CAST, fnId, me, view } from "../../game.js";
import { P } from "../../state.js";
import { clear, h, toast } from "../../ui.js";
import { live, refuse } from "../../screens/kit.js";
import { decodeJsonUri, nftsOf, tryView } from "../../screens/farms/common.js";
import { burst, pulse } from "../../engine/juice.js";
import { reducedMotion } from "../../engine/loop.js";
import { trapFocus } from "../../engine/focus.js";
import { castPicker, grid, presets, rewards, say, station, useCss, verb } from "../../engine/ui-game.js";

const st = { selId: null, visit: 7, kind: KIND.HERO, zoom: null, list: [], chat: null, from: null };
const meIdx = () => P.player ?? 0;
const KINDS = [
  [0, "🪙 Coin"],
  [KIND.LP, "💧 LP share"],
  [KIND.STAKE, "🔒 Stake"],
  [KIND.HERO, "🦸 Hero"],
  [KIND.GEAR, "🗡️ Gear"],
  [KIND.DROP, "🖼️ Drop NFT"],
  [KIND.TREASURE, "💰 Treasure"],
];
const hexShort = (id) => {
  const x = BigInt(id).toString(16);
  return x.length > 12 ? `0x${x.slice(0, 4)}…${x.slice(-4)}` : `0x${x}`;
};
const count = (ids, kind, one, many) => {
  const n = ids.filter((x) => kindOf(x) === kind).length;
  return `${n} ${n === 1 ? one : many}`;
};
const svgData = (svg) => `data:image/svg+xml;base64,${btoa(unescape(encodeURIComponent(svg)))}`;
/** A collapsed shelf of secondary stations at the bottom of the building. */
const fold = (title, sub, tip, ...stations) => h("details.pl-uri-fold", h("summary", { "data-tip": tip }, title, h("small", sub)), grid(...stations));
const chat = (text) => st.chat && clear(st.chat, say({ name: "Sendy", emoji: "🚀" }, text));

/** Everything an account holds that has a card: ETH, SEND, LP shares, drops, stake positions, heroes, gear. */
async function thingsOf(addr) {
  const ids = [TOKEN.ETH, TOKEN.SEND];
  for (const p of (await tryView("AmmViewFacet", "ammPositionsOf", [addr], [])) ?? []) if (p.lpTokenId) ids.push(BigInt(p.lpTokenId));
  ids.push(...(await nftsOf(addr)));
  for (const g of (await tryView("EquipFacet", "equipGearOf", [addr], [])) ?? []) ids.push(BigInt(g.ledgerId));
  return [...new Set(ids)];
}

/** One framed card: the diamond's SVG and a plaque from uriCardOf. */
function frame(id, list, k) {
  const img = h("img.pl-uri-img", { alt: "Token card", decoding: "async", loading: "lazy" });
  const plaque = h("span.pl-uri-plaque", h("b", "…"));
  view("UriFacet", "uriSvgOf", [id])
    .then((svg) => (img.src = svgData(svg)))
    .catch(() => img.replaceWith(h("div.pl-uri-ph", { "aria-hidden": "true" }, "🃏")));
  view("UriCardFacet", "uriCardOf", [id])
    .then((c) => clear(plaque, h("small", c.kicker), h("b", c.title)))
    .catch(() => clear(plaque, h("b", "No card")));
  return h("button.pl-uri-frame", { type: "button", "data-tip": "Step up close: the card, its fields and its decoded metadata (uriSvgOf, uriCardOf, uriJsonOf, uriOf)", onclick: (e) => ((st.from = e.currentTarget), zoom(list, k).catch((e) => toast(`⚠️ ${e.message ?? e}`, { kind: "bad" }))) }, h("span.pl-uri-mat", img), plaque);
}

export default {
  hostWho: "sendy",
  host: () => "Welcome to the Card Museum! Every card on these walls is drawn by the diamond itself, from on-chain data only. Click one to see what it's made of.",
  intro: [
    { act: "wave", text: "The Card Museum! My favorite quiet place in the whole Universe." },
    { act: "point", text: "Everything you own in the ledger has a card: your SEND, an LP share, a hero, a stake, a drop NFT. The diamond draws each one as an SVG, no servers, no IPFS." },
    { act: "grin", text: "Step up close to any frame and I'll show you its metadata: the JSON a marketplace would read, decoded right off the chain." },
  ],
  ready: async () => null,

  play(root) {
    useCss("css/play/uri.css");
    st.chat = h("div.pl-uri-chat", { "aria-live": "polite" });
    root.append(grid(hall(), fold("🗃️ The archive and the cast's collections", "look up any ledger id, visit the cast's walls", "Look up any id's card, or walk the cast's own walls", archive(), visits())));
    const onKey = (e) => {
      if (!st.zoom) return;
      if (e.key === "Escape") closeZoom();
      else if (e.key === "ArrowRight") step(1);
      else if (e.key === "ArrowLeft") step(-1);
    };
    addEventListener("keydown", onKey);
    return () => {
      removeEventListener("keydown", onKey);
      closeZoom();
    };
  },
};

// --- the hall ------------------------------------------------------------------------------------------------
/** A small framed card on the hall's wall; picking it hangs it on the easel. */
function thumb(id, on, onpick) {
  const img = h("img.pl-uri-img", { alt: "Token card", decoding: "async", loading: "lazy" });
  view("UriFacet", "uriSvgOf", [id])
    .then((svg) => (img.src = svgData(svg)))
    .catch(() => img.replaceWith(h("div.pl-uri-ph", { "aria-hidden": "true" }, "🃏")));
  return h(`button.pl-uri-thumb${on ? ".is-on" : ""}`, { type: "button", "aria-label": `Card of token ${String(id)}`, "aria-pressed": String(on), "data-tip": "Hang this card on the easel (uriSvgOf)", onclick: onpick }, h("span.pl-uri-mat", img));
}
function hall() {
  // the easel: the picked card large, its decoded metadata beside it
  const showcase = live(async () => {
    const list = st.list.length ? st.list : (st.list = await thingsOf(me()));
    if (!list.length) return null;
    if (st.selId === null || !list.includes(st.selId)) st.selId = list.find((x) => kindOf(x) !== 0) ?? list[0];
    // hang the picked card, or the next one that has a card (a coin nobody holds yet has none)
    let c = null;
    for (let n = 0; n < list.length && !c; n++) {
      try {
        c = await readCard(st.selId);
      } catch {
        st.selId = list[(list.indexOf(st.selId) + 1) % list.length];
      }
    }
    if (!c) return h("p.dim", "Nothing you own has a card yet. Deposit SEND, mint a hero or open an LP share, and its card hangs here.");
    const k = list.indexOf(st.selId);
    const nav = (d, label, tip) => h("button.btn.btn-ghost.btn-sm", { type: "button", "data-tip": tip, onclick: () => ((st.selId = list[(k + d + list.length) % list.length]), showcase.redraw(), wall.redraw()) }, label);
    return h(
      "div.pl-uri-show",
      h(
        "div.pl-uri-easel",
        h("div.pl-uri-light", { "aria-hidden": "true" }),
        h("div.pl-uri-bigframe", h("img", { src: svgData(c.svg), alt: `${c.card.title} card` })),
        h("div.pl-uri-easelnav", nav(-1, "◀", "The previous card"), h("span", `${k + 1} / ${list.length}`), nav(1, "▶", "The next card")),
      ),
      h("div.pl-uri-meta", metaOf(c)),
    );
  });
  const wall = live(async () => {
    const ids = await thingsOf(me());
    const changed = ids.join() !== st.list.join();
    st.list = ids;
    if (changed) showcase.redraw();
    return h(
      "div.stack",
      rewards([
        { icon: "🃏", text: `${ids.length} card${ids.length === 1 ? "" : "s"} on display`, kind: "green" },
        { icon: "🦸", text: count(ids, KIND.HERO, "hero", "heroes") },
        { icon: "🖼️", text: count(ids, KIND.DROP, "drop NFT", "drop NFTs") },
        { icon: "💧", text: count(ids, KIND.LP, "LP share", "LP shares") },
      ]),
      h("div.pl-uri-thumbs", ids.slice(0, 24).map((id) => thumb(id, id === st.selId, () => ((st.selId = id), showcase.redraw(), wall.redraw(), sayAbout(id))))),
      ids.length > 24 ? h("p.dim", `…and ${ids.length - 24} more in storage.`) : null,
    );
  });
  return station({
    icon: "🏛️",
    title: "The hall",
    desc: "Your things, framed. Every card is an SVG the diamond draws itself from the ledger's own data. Pick one from the wall to hang it on the easel and read what it's made of.",
    wide: true,
    glow: true,
    children: [h("div.pl-uri-gallery", showcase), wall, st.chat],
    actions: [
      verb("See it bigger", "Opens the card on the easel full screen: uriSvgOf (the picture), uriCardOf (its fields), uriJsonOf (its OpenSea-style JSON) and uriOf (the whole data URI), all straight from the diamond", async () => {
        const ids = st.list.length ? st.list : await thingsOf(me());
        const k = Math.max(0, ids.indexOf(st.selId));
        await zoom(ids, k);
        return true;
      }, { icon: "🔍", big: true, fn: ["UriFacet.uriOf", "UriFacet.uriSvgOf", "UriFacet.uriJsonOf"], step: "f-card", feature: [fnId("UriFacet", "uriOf"), fnId("UriFacet", "uriSvgOf"), fnId("UriFacet", "uriJsonOf")], xp: 15, sound: "reveal", done: "Card studied" }),
    ],
  });
}

// --- the zoom: one card up close ---------------------------------------------------------------------------------
let zoomEl = null;
let zoomRelease = null; // (the zoom is modal: engine/focus.js keeps the keyboard in it and gives it back)
function closeZoom() {
  if (!zoomEl) return;
  const el = zoomEl;
  zoomEl = null;
  st.zoom = null;
  zoomRelease?.();
  zoomRelease = null;
  st.from = null;
  if (reducedMotion()) el.remove();
  else el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 180 }).onfinish = () => el.remove();
}
function step(d) {
  if (!st.zoom) return;
  const { list, k } = st.zoom;
  zoom(list, (k + d + list.length) % list.length, d < 0 ? "prev" : "next").catch((e) => toast(`⚠️ ${e.message ?? e}`, { kind: "bad" }));
}
/** Everything the diamond says about one ledger id: its card fields, JSON, data URI and SVG. */
async function readCard(id) {
  let card, json, uri, svg;
  try {
    [card, json, uri, svg] = await Promise.all([view("UriCardFacet", "uriCardOf", [id]), view("UriFacet", "uriJsonOf", [id]), view("UriFacet", "uriOf", [id]), view("UriFacet", "uriSvgOf", [id])]);
  } catch (e) {
    throw refuse(`No card for that id: ${e?.decoded?.text ?? e.message}. Cards exist once the ledger has minted the id.`);
  }
  let attrs = [];
  try {
    attrs = JSON.parse(json).attributes ?? [];
  } catch {}
  return { id, card, json, uri, svg, attrs, decoded: decodeJsonUri(uri) };
}
/** The decoded metadata of a card, read straight off the diamond. */
function metaOf({ id, card, json, uri, attrs, decoded }) {
  return [
    h("div.pl-uri-kicker", card.kicker),
    h("h3.display.pl-uri-title", { style: { color: /^#[0-9a-f]{3,8}$/i.test(card.accent) ? card.accent : null } }, card.title),
    h("p.pl-uri-desc", card.description),
    h("div.pl-uri-rows", { "data-tip": "uriCardOf: the card's fields, read live from the ledger and its module" }, [...card.rows].map((r) => h(`div.pl-uri-row${r.numeric ? ".is-num" : ""}`, h("span", r.label), h("b", r.value)))),
    h("p.pl-uri-note", { "data-tip": "uriOf: the whole token URI as one data URI" }, `uriOf: a ${uri.length.toLocaleString("en-US")}-character data URI${decoded ? ` that decodes to "${decoded.name}", with a ${String(decoded.image ?? "").length.toLocaleString("en-US")}-character image` : ""}. Ledger id ${hexShort(id)}.`),
    h(
      "details.pl-uri-raw",
      h("summary", { "data-tip": "What a marketplace reads: uriJsonOf's attributes and raw JSON" }, `Marketplace view: ${attrs.length} attribute${attrs.length === 1 ? "" : "s"}`),
      attrs.length ? h("div.pl-uri-attrs", attrs.slice(0, 16).map((a) => h("span.pl-uri-attr", h("small", a.trait_type ?? "trait"), h("b", String(a.value))))) : null,
      h("pre", json.length > 2000 ? json.slice(0, 2000) + "…" : json),
    ),
  ];
}
const sayAbout = (id) => chat(kindOf(id) === KIND.HERO ? "Heroes carry their class, level and stats right on the card. All live from the Kingdom." : kindOf(id) === KIND.DROP ? "An NFT Gallery card: its collection and serial, drawn on chain." : kindOf(id) === KIND.LP ? "An LP share's card: its pool and your share of it." : "Even a coin gets a card: the diamond knows its supply and your balance.");

async function zoom(list, k, focusOn = "close") {
  const id = list[k];
  if (id === undefined) throw refuse("Nothing to look at yet.");
  const c = await readCard(id);
  const { card, svg } = c;
  const close = h("button.btn.btn-ghost.btn-sm.pl-uri-x", { type: "button", "data-tip": "Back to the hall (Esc)", onclick: closeZoom }, "✕ Close");
  const prev = h("button.btn.btn-ghost.btn-sm", { type: "button", "data-tip": "The previous card (←)", onclick: () => step(-1) }, "◀ Prev");
  const next = h("button.btn.btn-ghost.btn-sm", { type: "button", "data-tip": "The next card (→)", onclick: () => step(1) }, "Next ▶");
  const box = h(
    "div.pl-uri-zoom",
    { role: "dialog", "aria-modal": "true", "aria-label": `Card: ${card.title}`, onclick: (e) => e.target === box && closeZoom() },
    h(
      "div.pl-uri-panel",
      h("div.pl-uri-big", h("img", { src: svgData(svg), alt: `${card.title} card` })),
      h(
        "div.pl-uri-meta",
        metaOf(c),
        h("div.row.pl-uri-nav", prev, h("span.mute", `${k + 1} / ${list.length}`), next, close),
      ),
    ),
  );
  zoomRelease?.(); // (the card before this one: its hold on the keyboard ends before it leaves the page)
  if (zoomEl) zoomEl.replaceWith(box);
  else document.body.append(box);
  zoomEl = box;
  st.zoom = { list, k };
  if (!reducedMotion()) box.querySelector(".pl-uri-panel").animate([{ transform: "scale(.92) translateY(10px)", opacity: 0 }, { transform: "none", opacity: 1 }], { duration: 260, easing: "cubic-bezier(.2,1.3,.4,1)" });
  burst(box.querySelector(".pl-uri-big"), { kind: "sparks", count: 18 });
  // the keyboard stays on the button that brought this card up (Prev, Next), else on Close; Esc closes only the zoom
  // (closed, the keyboard goes back to what opened it; the hall may have redrawn while the card was read, so failing
  // that, to the card that was pressed, else a card on show (not one folded away), else the easel's See it bigger)
  const back = () => [st.from, ...document.querySelectorAll(".scene .pl-uri-frame"), document.querySelector(".scene [data-lead], .scene .pl-uri-show ~ * .btn-primary")].find((f) => f?.isConnected && f.checkVisibility?.() !== false && !f.closest("details:not([open])")) ?? null;
  zoomRelease = trapFocus(box, { initial: () => ({ prev, next, close })[focusOn], onEscape: closeZoom, returnTo: back });
  sayAbout(id);
}

// --- the archive desk ----------------------------------------------------------------------------------------
function archive() {
  const num = h("input", { type: "number", min: 0, step: 1, value: "1", "aria-label": "Number within the kind", "data-tip": "The id's number within its kind (coins: 1 is ETH, 2 is SEND; heroes from 1; drops: collection × 2^64 + serial)" });
  const kinds = h("div.row");
  const draw = () => clear(kinds, KINDS.map(([k, l]) => h("button.chip.btnlike", { type: "button", "aria-pressed": String(st.kind === k), "data-tip": `Look up a ${l.slice(2).toLowerCase()} card`, onclick: () => ((st.kind = k), draw()) }, l)));
  draw();
  return station({
    icon: "🗃️",
    title: "The archive desk",
    desc: "Every ledger id is a kind (its top byte) and a number. Ask the archivist for any of them; an id the ledger never minted has no card (UriNoSuchToken).",
    children: [kinds, h("label.field", "Number", num), presets(num, [["1", "1"], ["2", "2"], ["3", "3"]])],
    actions: [
      verb("Fetch its card", "Reads uriCardOf for that ledger id and opens it up close (then uriSvgOf, uriJsonOf and uriOf); the archive refuses ids never minted", async () => {
        const n = BigInt(Math.max(0, Math.floor(Number(num.value) || 0)));
        const id = st.kind === 0 ? n : makeId(st.kind, n);
        try {
          await view("UriCardFacet", "uriCardOf", [id]);
        } catch (e) {
          throw refuse(`The archive has no card for ${KINDS.find(([k]) => k === st.kind)[1]} #${n}: ${!e?.decoded || e.decoded.name === "UriNoSuchToken" ? "the ledger never minted it (UriNoSuchToken)" : e.decoded.text}.`);
        }
        await zoom([id], 0);
        return true;
      }, { icon: "🗃️", kind: "ghost", fn: "UriCardFacet.uriCardOf", feature: fnId("UriCardFacet", "uriCardOf"), xp: 10, sound: "reveal", done: "Card fetched" }),
    ],
  });
}

// --- visiting collections ---------------------------------------------------------------------------------------
function visits() {
  const wall = live(async () => {
    const ids = await thingsOf(C.accounts[st.visit]);
    const show = ids.filter((x) => kindOf(x) !== 0 || ids.length <= 2);
    return show.length ? h("div.pl-uri-wall.is-small", show.slice(0, 12).map((id, k) => frame(id, show, k))) : h("p.dim", `${CAST[st.visit].name()} owns nothing but coins.`);
  });
  const picker = castPicker({ value: st.visit, skip: [meIdx()], onPick: (i) => ((st.visit = i), wall.redraw(), pulse(wall)), label: "Whose collection" });
  return station({
    icon: "🖼️",
    title: "Visiting collections",
    desc: "The cast lend their things to the museum too. Pick someone and walk their wall.",
    children: [picker, wall],
  });
}
