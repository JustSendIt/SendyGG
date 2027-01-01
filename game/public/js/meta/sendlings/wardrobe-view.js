// The wardrobe for one Sendling: every slot (the Vehicle wrap's too), press one and the list shows only what fits it,
// put on and take off in place, and its saved looks. The Sendling panel's 👕 Wardrobe (panel.js) and the launch pad's
// Dress (launch.js, the owner 2026-12-05: "allow a user to dress their sendlings directly from this screen") draw the
// same view. The Send ID's own Season Hall look (seasonEquip) shows in a head, face, back or trail slot the Sendling
// leaves empty, to take off here; putting a piece on is always the Sendling's (wardrobeEquip).
//
// Finding a piece (the owner, 2026-12-06: "search your inventory by categories of slots or other relevant categories
// ... a simple search box ... by name ... filter them by skill as well"): a search by name as you type, filter chips
// (slot, rarity, element set, where it came from, worn or not, skill, an outfit set) that combine, a sort, the count,
// kept per browser. They only narrow what the list shows (wardrobe-filter.js): putting on, taking off and the looks
// are as they were.
import { h } from "../../ui.js";
import { itemOf } from "../social/looks.js";
import { arrivals, sawArrivals } from "./arrived.js";
import * as C from "./chain.js";
import { RH } from "../../sendrh/rh.js";
import { NAMED_SLOTS, SEASON_SLOTS, SLOT_ICON, SLOT_NAMES, big, pieceOf, placesOf } from "./data.js";
import { ELEMENTS } from "./elements.js";
import { takesOff } from "./fit.js";
import { multiSlotsOf, wardrobeIcon, wardrobeManifest } from "./look.js";
import { WRAP_SLOT } from "../wrap.js";
import { SKILLS, boostText, seasonSkill, typeSkill } from "./stats.js";
import * as WF from "./wardrobe-filter.js";
import { fmtN as int } from "../../engine/fmt.js";
import { num as n } from "../../helpers.js";
import { toCome } from "../../engine/holidays.js";

const TIERS = WF.TIERS;
const KEEP = "ward.filters"; // (this browser's last filters and sort; never the search)
let facetsP = null;
/** Each wardrobe type's source and the outfit sets (game/tools/wardrobe-facets.mjs). */
const facets = () => (facetsP ??= fetch("/meta/wardrobe-facets.json").then((r) => (r.ok ? r.json() : {})).catch(() => ({})));
const loadKept = () => {
  try {
    return WF.cleanFilters(JSON.parse(localStorage.getItem(KEEP) ?? "null"));
  } catch {
    return { ...WF.EMPTY };
  }
};
const keep = ({ q, ...f }) => {
  try {
    localStorage.setItem(KEEP, JSON.stringify(f));
  } catch {}
};

/** What a piece a Sendling wears is: { name, icon, rarity, season }, or null (`items`: the wardrobe manifest's). */
export async function pieceWords(piece, items) {
  const p = pieceOf(piece);
  if (!p) return null;
  if (p.kind === "wardrobe") return { name: items[String(p.typeId)]?.name ?? `Item #${p.typeId}`, icon: wardrobeIcon(items[String(p.typeId)]), rarity: items[String(p.typeId)]?.rarity ?? "common", season: false };
  const it = await itemOf(p.itemId);
  return { name: it?.name ?? "Season item", icon: it?.icon ? `/${String(it.icon).replace(/^\//, "")}` : null, rarity: it?.rarity ?? "common", season: true };
}

/**
 * Sendling `id`'s wardrobe: { grid, listHead, list, looksEl } to place. `say(text)` reports; `after(result, then)` runs
 * once a move is done (the caller redraws, then calls `then`); `state.slot` is the slot picked and `state.f` the
 * filters (kept across redraws).
 */
export async function wardrobeView(id, { say, after, state = {} }) {
  const man = await wardrobeManifest();
  const items = man.items ?? {};
  const [lo, held, season, looks, acctLook, fac] = await Promise.all([C.loadoutOf(id), C.wardrobeHeld(Object.keys(items)), C.seasonHeld().catch(() => []), C.looksOf(id).catch(() => [[], 0n]), C.seasonLoadout().catch(() => ({})), facets()]);
  const nameOf = (piece) => pieceWords(piece, items);
  const booked = [...lo.booked].map(big);
  const multiOf = (typeId) => multiSlotsOf(man, typeId);
  // the named slots always (the Vehicle wrap's among them); a spare one (10–15) only once something fills it
  const shown = SLOT_NAMES.map((name, slot) => ({ name, slot })).filter(({ slot }) => slot < NAMED_SLOTS || booked[slot]);
  // the Send ID's own Season look, where the Sendling's slot is empty (it shows there in the world: dress.js)
  const acct = {};
  for (const [nm, slot] of Object.entries(SEASON_SLOTS)) if (!booked[slot] && acctLook[nm]) acct[slot] = { nm, it: await itemOf(acctLook[nm]) };
  const worn = await Promise.all(shown.map(async ({ slot }) => ({ it: await nameOf(booked[slot]), p: pieceOf(booked[slot]) })));
  const wornSet = new Set(booked.map(String));
  // the outfit sets each type is in
  const setsOf = {};
  for (const s of fac.sets ?? []) for (const t of s.pieces) (setsOf[t] ??= []).push(s.id);
  // what you have to put on: wardrobe copies (owned or borrowed) and Season Hall items, by slot, each with what the
  // filters read (wardrobe-filter.js)
  const offers = [], late = arrivals(RH.account); // (late: what the game server gave you these last days, first and marked new)
  for (const x of held) {
    const it = items[String(x.typeId)];
    const { at, fills } = placesOf(it);
    const sk = await typeSkill(x.typeId); // the skill it raises (SENDLINGSTATS.md), more the rarer it is
    const up = boostText(sk);
    offers.push({ key: `w${x.typeId}`, slots: at, fills, piece: x.ledgerId, name: it?.name ?? `Item #${x.typeId}`, icon: wardrobeIcon(it), rarity: it?.rarity ?? TIERS[0], wrap: Boolean(it?.wrap), sub: `${late[x.typeId] ? "✨ New · " : ""}${it?.wrap ? "Vehicle wrap · " : ""}${it?.rarity ?? ""}${fills ? " · both hands" : ""}${up ? ` · ${up}` : ""} · ${x.owned ? `×${x.owned}` : ""}${x.borrowed ? ` 🤝×${x.borrowed}` : ""}`.trim(), element: it?.element ?? null, source: fac.source?.[x.typeId] ?? null, sets: setsOf[x.typeId] ?? [], skill: sk?.skill ?? null, boost: sk?.boost ?? 0, order: late[x.typeId]?.at ?? n(x.typeId), typeId: x.typeId });
  }
  for (const x of season) {
    const it = await itemOf(x.itemId);
    const sk = C.hasStats() ? seasonSkill(Number(x.slot), it?.rarity) : null;
    const up = boostText(sk);
    offers.push({ key: `s:${it?.stand}`, slots: [x.slot], fills: null, piece: x.piece, name: it?.name ?? "Season item", icon: it?.icon ? `/${String(it.icon).replace(/^\//, "")}` : null, rarity: it?.rarity ?? "common", sub: `Season Hall · ${it?.rarity ?? ""}${up ? ` · ${up}` : ""}`, season: true, element: null, source: "season", sets: [], skill: sk?.skill ?? null, boost: sk?.boost ?? 0, order: 0 });
  }
  for (const o of offers) o.worn = wornSet.has(String(o.piece));
  // your emotes, under the Emotes filter alone: how they stand (put on and taken off in 😀 Emote slots, as ever)
  const E = await import("../social/emote-picks.js").catch(() => null);
  const EL = await import("../social/emote-list.js").catch(() => null);
  const live = E?.liveEmotes() ?? [];
  const emotes = (E?.ownedEmotes() ?? []).map((nm, i) => ({ key: `e:${nm}`, emote: nm, slots: ["emotes"], name: EL?.EMOTE[nm]?.label ?? nm, icon: null, emoji: EL?.EMOTE[nm]?.emoji ?? "😀", rarity: null, element: null, source: null, sets: [], skill: null, boost: 0, worn: live.includes(nm), order: -i, sub: live.includes(nm) ? `Emote · on key ${live.indexOf(nm) + 1}` : "Emote · off: turn it on in 😀 Emote slots" }));
  const named = async (piece) => (await nameOf(piece))?.name ?? "a piece";
  const putLabel = (o, slot) => (o.fills ? "Both hands" : o.slots.length > 1 ? (slot === 4 ? "Left hand" : "Right hand") : "Put on");
  const takeOffAcct = async (slot) => {
    const { nm, it } = acct[slot];
    const { equip: seasonEquip } = await import("../social/wardrobe.js");
    await after(await seasonEquip(nm, 0, `🧺 Take off ${it?.name ?? "the Season item"}`), () => window.metaSocial?.players && say("Taken off your Send ID's look."));
  };

  // the filters: this view's (state.f, across its redraws), else this browser's last; a slot asked for wins
  state.f ??= loadKept();
  // a piece you haven't been shown yet is never hidden by filters left on from another day (a slot asked for still wins)
  const unseen = offers.filter((o) => late[o.typeId] && !late[o.typeId].seen);
  if (state.slot == null && unseen.some((o) => !WF.matches(WF.prepare(o), state.f))) state.f = WF.cleared(state.f);
  sawArrivals(RH.account, unseen.map((o) => o.typeId));
  if (state.slot != null && !(state.f.slot.length === 1 && state.f.slot[0] === state.slot)) state.f = { ...state.f, slot: [state.slot] };
  const setF = (f, redraw = false) => {
    state.f = f;
    const one = f.slot.length === 1 && Number.isInteger(f.slot[0]) ? f.slot[0] : null;
    state.slot = one;
    keep(f);
    redraw ? render() : apply();
  };

  const grid = h("div.meta-ward-slots.sl-slots", { role: "group", "aria-label": "Your Sendling's slots: press one to see what fits it" });
  const listHead = h("div.sl-listhead");
  const list = h("div.sl-list");
  // the search, the sort and the filters (built once; the list under them shows and hides, never redrawn per key)
  const q = h("input.ward-q", { type: "search", placeholder: "Search by name", "aria-label": "Search your wardrobe by name", autocomplete: "off", spellcheck: "false", value: state.f.q });
  const qx = h("button.ward-x", { type: "button", "aria-label": "Clear the search", "data-tip": "Clear the search", hidden: !state.f.q, onclick: () => ((q.value = ""), setF({ ...state.f, q: "" }), q.focus()) }, "✕");
  q.addEventListener("input", () => setF({ ...state.f, q: q.value }));
  q.addEventListener("keydown", (e) => {
    if (e.key !== "Escape" || !q.value) return;
    e.preventDefault();
    e.stopPropagation(); // (Esc clears the search first; the panel or pad closes on the next)
    q.value = "";
    setF({ ...state.f, q: "" });
  });
  const sort = h(
    "select.ward-sort",
    { "aria-label": "Sort by", onchange: () => setF({ ...state.f, sort: sort.value }) },
    WF.SORTS.map((s) => h("option", { value: s.id, selected: s.id === state.f.sort }, `↕ ${s.label}`)),
  );
  const count = h("small.ward-count", { "aria-live": "polite" });
  const filtersBtn = h("button.chip.btnlike.ward-more", { type: "button", "data-tip": "Show or hide the filters", "aria-expanded": String(Boolean(state.open)), onclick: () => ((state.open = !state.open), apply()) });
  const active = h("div.ward-active", { role: "group", "aria-label": "Filters on: press one to take it off" });
  const panel = h("div.ward-filters", { hidden: !state.open });
  const empty = h("div.ward-empty", { hidden: true }, h("p.dim", "Nothing you have matches these filters."), h("button.btn.btn-ghost.btn-sm", { type: "button", "data-tip": "Clear the search and every filter", onclick: () => ((q.value = ""), setF(WF.cleared(state.f), true)) }, "Clear the filters"));

  // the chips: [kind, value, label]; a slot or the Emotes redraws (the put-on buttons follow the slot)
  const slotChips = [...shown.filter(({ slot }) => slot < NAMED_SLOTS).map(({ name, slot }) => [slot, `${SLOT_ICON[slot]} ${name[0].toUpperCase()}${name.slice(1)}`]), ...(emotes.length ? [["emotes", "😀 Emotes"]] : [])];
  const GROUPS = [
    ["slot", "Slot", slotChips],
    ["rarity", "Rarity", TIERS.map((t) => [t, t[0].toUpperCase() + t.slice(1)])],
    ["element", "Element set", ELEMENTS.map((e) => [e.id, `${e.icon} ${e.name}`])],
    ["source", "Where it's from", WF.SOURCES.filter((s) => !toCome(s)).map((s) => [s.id, `${s.icon} ${s.label}`])],
    ["worn", "Worn", [["on", "✅ Worn now"], ["off", "Not worn"]]],
    ["skill", "Skill", SKILLS.map((k, i) => [i, `${k.icon} ${k.name}`])],
  ];
  const labelOf = (kind, value) => (kind === "set" ? `👔 ${(fac.sets ?? []).find((s) => s.id === value)?.name ?? "A set"}` : GROUPS.find((g) => g[0] === kind)?.[2].find((c) => c[0] === value)?.[1] ?? String(value));
  const chips = new Map(); // `${kind}:${value}` → its button
  for (const [kind, title, vals] of GROUPS) {
    const row = h("div.ward-chips", { role: "group", "aria-label": title });
    for (const [value, label] of vals) {
      const b = h("button.chip.btnlike.ward-chip", { type: "button", "data-tip": `Filter by ${title.toLowerCase()}: ${String(label).replace(/^[^\p{L}\p{N}]+/u, "")} (again to stop)`, onclick: () => setF(WF.toggle(state.f, kind, value), kind === "slot") }, label, h("small"));
      chips.set(`${kind}:${value}`, b);
      row.append(b);
    }
    panel.append(h("div.ward-group", h("small", title), row));
  }
  // an outfit set: the sets you have a piece of, complete ones first
  const mineByType = new Set(offers.map((o) => o.key.startsWith("w") ? Number(o.key.slice(1)) : null).filter(Boolean));
  const mySets = (fac.sets ?? [])
    .map((s) => ({ ...s, have: s.pieces.filter((t) => mineByType.has(t)).length }))
    .filter((s) => s.have)
    .sort((a, b) => Number(b.have === b.pieces.length) - Number(a.have === a.pieces.length) || b.have - a.have || a.name.localeCompare(b.name));
  if (mySets.length) {
    const sel = h(
      "select.ward-sort.ward-set",
      { "aria-label": "Outfit set", onchange: () => setF({ ...state.f, set: sel.value ? Number(sel.value) : null }) },
      h("option", { value: "" }, "👔 Any outfit set"),
      mySets.map((s) => h("option", { value: s.id, selected: s.id === state.f.set }, `${s.name} (${s.have}/${s.pieces.length}${s.have === s.pieces.length ? " ✓ complete" : ""})`)),
    );
    panel.append(h("div.ward-group", h("small", "Outfit set"), sel));
  }

  let pool = [], liOf = new Map(), ul = null;
  /** Shows and orders the list for the filters, and the chips, the count and the empty state with it. */
  function apply() {
    const f = state.f;
    const vis = WF.sortItems(pool.filter((it) => WF.matches(it, f)), f.sort);
    for (const it of pool) liOf.get(it.key).hidden = true;
    for (const it of vis) {
      const li = liOf.get(it.key);
      li.hidden = false;
      ul?.append(li); // (in the sort's order)
    }
    count.textContent = `${vis.length} of ${pool.length}`;
    count.hidden = !pool.length;
    empty.hidden = !(pool.length && !vis.length);
    qx.hidden = !f.q;
    const on = WF.activeOf(f);
    filtersBtn.textContent = `⚙️ Filters${on.length ? ` · ${on.length}` : ""} ${state.open ? "▴" : "▾"}`;
    filtersBtn.setAttribute("aria-expanded", String(Boolean(state.open)));
    panel.hidden = !state.open;
    active.replaceChildren(
      ...on.map(({ kind, value }) => h("button.chip.btnlike.ward-on", { type: "button", "aria-label": `Take off the filter ${labelOf(kind, value)}`, "data-tip": `Take off the filter ${labelOf(kind, value)}`, onclick: () => setF(kind === "set" ? { ...f, set: null } : WF.toggle(f, kind, value), kind === "slot") }, `${labelOf(kind, value)} ✕`)),
      ...(on.length ? [h("button.chip.btnlike.ward-clear", { type: "button", "data-tip": "Clear the search and every filter", onclick: () => ((q.value = ""), setF(WF.cleared(f), true)) }, "Clear all")] : []),
    );
    if (state.open)
      for (const [key, b] of chips) {
        const [kind, raw] = [key.slice(0, key.indexOf(":")), key.slice(key.indexOf(":") + 1)];
        const value = kind === "skill" || (kind === "slot" && raw !== "emotes") ? Number(raw) : raw;
        const pressed = kind === "worn" ? f.worn === value : f[kind].includes(value);
        b.setAttribute("aria-pressed", String(pressed));
        const c = value === "emotes" ? null : WF.countFor(pool, f, kind, value); // (the emotes join the list only under their own chip)
        b.lastChild.textContent = c == null ? "" : ` ${c}`;
        b.disabled = !pressed && c === 0;
      }
  }

  function render() {
    const f = state.f;
    const pick = f.slot.length === 1 && Number.isInteger(f.slot[0]) && shown.some((x) => x.slot === f.slot[0]) ? f.slot[0] : null;
    grid.replaceChildren(
      ...shown.map(({ name, slot }, i) => {
        const { it, p } = worn[i];
        const both = p?.kind === "wardrobe" && multiOf(p.typeId);
        const a = acct[slot];
        const show = it ?? (a ? { name: a.it?.name ?? "Season item", icon: a.it?.icon ? `/${String(a.it.icon).replace(/^\//, "")}` : null } : null);
        return h(
          `div.meta-ward-slot.sl-slot${show ? ".is-worn" : ""}${pick === slot ? ".is-picked" : ""}${slot === WRAP_SLOT ? ".is-wrap" : ""}`,
          h(
            "button.sl-slot-pick",
            { type: "button", "aria-pressed": String(pick === slot), "data-tip": pick === slot ? "Show everything you have again" : `Show what fits the ${name}`, onclick: () => setF({ ...state.f, slot: pick === slot ? [] : [slot] }, true) },
            h("small.meta-ward-slotname", `${SLOT_ICON[slot]} ${name}`),
            show?.icon ? h("span.meta-ward-ico", h("img", { src: show.icon, alt: "", width: 40, height: 40, loading: "lazy" })) : h("span.meta-ward-ico.is-empty", show ? SLOT_ICON[slot] : "—"),
            h("small.meta-ward-nm", show ? `${show.name}${both ? " (both hands)" : ""}${!it && a ? " · your Send ID's look" : ""}` : "Empty"),
          ),
          it
            ? h("button.meta-ward-off", { type: "button", "data-tip": `wardrobeUnequip: take off ${it.name}${both ? " from both hands" : ""} (it comes back to you)`, "data-fn": "WardrobeFacet.wardrobeUnequip", onclick: async () => after(await C.unequip(id, slot, it.name)) }, "Take off")
            : a
              ? h("button.meta-ward-off", { type: "button", "data-tip": `seasonEquip: take ${a.it?.name ?? "it"} off your Send ID's own look (Season Hall's), then this slot is the Sendling's to dress`, "data-fn": "SeasonsFacet.seasonEquip", onclick: () => takeOffAcct(slot) }, "Take off")
              : null,
        );
      }),
    );
    // what the list holds: every piece you have (and your emotes, under their filter)
    pool = [...offers, ...(f.slot.includes("emotes") ? emotes : [])].map(WF.prepare);
    listHead.replaceChildren(
      h(
        "div.ward-top",
        h("h4.sl-h4", pick == null ? "Everything you have to put on" : `What fits the ${SLOT_NAMES[pick]}`),
        count,
        ...(pick != null ? [h("button.chip.btnlike", { type: "button", "data-tip": "Every slot again", onclick: () => setF({ ...state.f, slot: [] }, true) }, "Show all")] : []),
      ),
      ...(offers.length || emotes.length ? [h("div.ward-find", h("span.ward-search", q, qx), sort, filtersBtn), active, panel] : []),
    );
    const wrapNote = pick === WRAP_SLOT ? h("p.dim.sl-note", "🛞 A Vehicle wrap isn't worn on your Sendling: whenever it rides (a bike, a motorbike, an ATV, a jet ski, a snowmobile, a Sky Circuit car), the vehicle wears the wrap, and everyone around sees it.") : null;
    liOf = new Map();
    ul = pool.length
      ? h(
          "ul.meta-ward-list.sl-items",
          pool.map((o) => {
            const li = h(
              `li.meta-ward-item${o.rarity ? `.rar-${o.rarity}` : ""}${o.worn ? ".is-on" : ""}`,
              h("span.meta-ward-ico", o.icon ? h("img", { src: o.icon, alt: "", width: 44, height: 44, loading: "lazy" }) : (o.emoji ?? SLOT_ICON[o.slots[0]] ?? "✨")),
              h("span.meta-ward-txt", h("b", o.name), h("small", o.sub)),
              o.emote
                ? null
                : h(
                    "span.sl-puton",
                    (pick == null ? o.slots : [pick]).map((slot) => {
                      // only its own slots: a piece in another slot never comes off for it (sendlings/fit.js fits the two)
                      const fills = o.fills ?? [slot];
                      const taken = takesOff(fills, booked, big(o.piece));
                      return h(
                        "button.btn.btn-primary.btn-sm",
                        {
                          type: "button",
                          "data-tip": `wardrobeEquip: put ${o.name} on ${o.fills ? "both hands" : `its ${SLOT_NAMES[slot]}`} (${o.wrap ? "every vehicle it rides wears it" : "the piece goes onto your Sendling"} and stays with it; whatever else it wears stays on)${taken.length ? `; what's there comes off first (putting on never swaps: one move more each)` : ""}`,
                          "data-fn": "WardrobeFacet.wardrobeEquip",
                          onclick: async () => after(await C.putOn(id, slot, fills, o.piece, o.name, booked, named), () => say(o.wrap ? `${o.name} on: hop on any vehicle and it wears the wrap.` : `${o.name} on: everyone around you sees it.`)),
                        },
                        putLabel(o, slot),
                      );
                    }),
                  ),
            );
            liOf.set(o.key, li);
            return li;
          }),
        )
      : null;
    list.replaceChildren(
      ...[wrapNote].filter(Boolean), // (replaceChildren would write "null")
      ...(ul ? [ul, empty] : [h("p.dim", pick == null ? "Nothing to put on yet: wardrobe items come from the Fitting Room's shop, the workshop and prize draws; Season Hall items from your season XP." : booked[pick] ? `Its ${SLOT_NAMES[pick]} is on (above): take it off there to wear another.` : `Nothing you have fits the ${SLOT_NAMES[pick]} yet: the Fitting Room's shop has more.`)]),
    );
    apply();
  }
  render();
  // saved looks
  const [lookList, room] = looks;
  const lookIn = h("input.sl-namein", { type: "text", maxlength: 32, placeholder: "Look name", "aria-label": "A name for this look", "data-tip": "1–32 characters" });
  const looksEl = h(
    "div.sl-looks",
    [...lookList].map((l) => h("span.sl-look", h("b", l.name), h("button.btn.btn-ghost.btn-sm", { type: "button", "data-tip": `wardrobeWearLook: wear ${l.name} (what you have of it goes on, the rest comes off)`, "data-fn": "WardrobeLookFacet.wardrobeWearLook", onclick: async () => after(await C.wearLook(id, l.id, l.name)) }, "🪞 Wear"))),
    h(
      "span.sl-look.sl-look-new",
      lookIn,
      h(
        "button.btn.btn-ghost.btn-sm",
        {
          type: "button",
          "data-tip": `wardrobeSaveLook: keep what it wears now as a look (${int(lookList.length)} of ${int(room)} looks used)`,
          "data-fn": "WardrobeLookFacet.wardrobeSaveLook",
          onclick: async () => {
            const nm = lookIn.value.trim();
            if (!nm) return say("Name the look first.");
            await after(await C.saveLook(id, nm, booked));
          },
        },
        "📸 Save this look",
      ),
    ),
  );
  return { grid, listHead, list, looksEl };
}
