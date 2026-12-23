// Things heroes carry: the treasure vault and its swaps, the armoury (seven
// gear slots and the bag), the shop shelf and potion belt, the recipe book,
// and treasure drops to claim.
import { btn, clear } from "../../ui.js";
import { actions, amount, bal, card, choice, empty, eventOf, fields, fmtSend, h, integer, moneyStrip, note, ownerTools as kitOwnerTools, person, span, text, tiles, SEND_UNIT } from "../kit.js";
import {
  C,
  CAST,
  EFFECTS,
  GEAR_STATS,
  SLOTS,
  active,
  allowlistOf,
  castPicker,
  castTx,
  classOf,
  facts,
  gearEmoji,
  has,
  heroBar,
  itemEmoji,
  keep,
  leafHex,
  me,
  merkle,
  n,
  nameEscrow,
  nameOf,
  region,
  resultBox,
  statusOf,
  treasureEmoji,
  tx,
  v,
  who,
  youOr,
  doBtn,
  refuse,
  prefill,
} from "./common.js";
/** The owner tools, or nothing for anyone else (kit.js returns null then, which append() would draw as "null"). */
const ownerTools = (...a) => kitOwnerTools(...a) ?? "";

const plus = (stat, value) => `+${value} ${GEAR_STATS[n(stat)] ?? `stat ${stat}`}`;
const slotLabel = (s) => `${gearEmoji(s)} ${SLOTS[n(s)]?.name ?? `slot ${s}`}`;

/** Treasure names by schema id. */
async function treasureNames() {
  if (!has("treasure")) return new Map();
  const list = await v("TreasureFacet", "treasureSchemas");
  return new Map([...list].map((t) => [n(t.id), t]));
}
/** Item types by id. */
async function itemTypes() {
  if (!has("equip")) return new Map();
  const list = await v("EquipAdminFacet", "equipItems");
  return new Map([...list].map((x) => [n(x.item.id), x]));
}

/** "Give to a character": a plain ledger transfer of an item you hold. */
function giveControls(key, ledgerId, { max = 1n, what = "it" } = {}) {
  const to = keep(`give.to.${key}`, person("Give to", { skipMe: true, tip: "Which character receives it (LedgerFacet.transfer)" }));
  const qty = max > 1n ? keep(`give.q.${key}`, integer("How many", "1", "How many to give")) : null;
  return h(
    "details.kd-more",
    h("summary", { "data-tip": "Hand it to another character: treasures and gear are ordinary ledger tokens" }, "Give"),
    h("div.row", { style: { marginTop: "0.4rem" } }, to.el, qty?.el, doBtn("🎁 Give", `Transfers ${what} to the chosen character (LedgerFacet.transfer)`, () => tx("LedgerFacet", "transfer", [to.read(), ledgerId, qty ? qty.read() : 1n], { label: `Give ${what}` }), { kind: "ghost", xp: 10, sound: "swap" })),
  );
}

// --- treasures ---------------------------------------------------------------------------------
export function treasurePanel(root) {
  const result = resultBox();
  root.append(result);
  root.append(
    card(
      "🏺",
      "Your treasure vault",
      note("Treasures come from gem quests, treasure monsters and drops. Crafters spend them, and they trade like any ledger token."),
      region(async () => {
        const count = n(await v("TreasureFacet", "treasureCount"));
        if (!count) return empty("The treasure catalog is empty.");
        const [list, mine] = await Promise.all([Promise.all(Array.from({ length: count }, (_, i) => v("TreasureFacet", "treasureAt", [BigInt(i)]))), v("TreasureFacet", "treasureBalancesOf", [me()])]);
        const total = [...mine].reduce((a, b) => a + b, 0n);
        return h(
          "div.stack",
          h("div.row", h("span.chip.gold", `${total} treasures held`), h("span.chip", `${count} kinds`)),
          h(
            "div.kd-vault",
            list.map((t, i) =>
              h(
                `div.kd-gem${mine[i] > 0n ? ".has" : ""}`,
                { "data-tip": `${t.name}: rank ${t.rank}, treasure #${t.id}` },
                h("span.kd-gem-face", { "aria-hidden": "true" }, treasureEmoji(t.name)),
                h("b", t.name),
                h("span.chip.gold", `× ${mine[i]}`),
                h("span.dim", `rank ${t.rank}`),
                mine[i] > 0n ? giveControls(`t${t.id}`, t.ledgerId, { max: mine[i], what: t.name }) : null,
              ),
            ),
          ),
        );
      }),
    ),
  );
  root.append(
    card(
      "🔁",
      "Treasure swaps",
      note("Trade up: a swap burns several of one treasure and mints one of another."),
      region(async () => {
        const [swaps, names, mine] = await Promise.all([v("TreasureFacet", "treasureSwaps"), treasureNames(), v("TreasureFacet", "treasureBalancesOf", [me()])]);
        if (!swaps.length) return empty("No swaps yet.");
        return h(
          "div.grid.kd-grid2",
          [...swaps].map((sw) => {
            const from = names.get(n(sw.fromId));
            const to = names.get(n(sw.toId));
            const have = mine[n(sw.fromId) - 1] ?? 0n;
            const times = keep(`sw.${sw.id}`, integer("Times", "1", "How many to make"));
            const can = have / sw.quantity;
            return h(
              `div.card.flat.kd-swap${sw.active ? "" : ".is-off"}`,
              h("div.kd-swap-eq", h("span", `${sw.quantity} × ${treasureEmoji(from?.name)} ${from?.name ?? `#${sw.fromId}`}`), h("span.kd-arrow", "→"), h("span", `1 × ${treasureEmoji(to?.name)} ${to?.name ?? `#${sw.toId}`}`)),
              h("div.row", h(`span.chip.${can > 0n ? "green" : ""}`, `You hold ${have}: enough for ${can}`), h("span.chip", `${sw.swapped} made so far`), sw.active ? null : h("span.chip.red", "closed")),
              h("div.row", times.el, doBtn("🔁 Swap", "Burns the input treasures and mints the output (treasureSwap)", async () => {
                const t = times.read();
                const r = await tx("TreasureFacet", "treasureSwap", [sw.id, t]);
                result.show({ title: `🔁 +${t} ${to?.name ?? "treasure"}`, lines: [`Spent ${sw.quantity * t} ${from?.name ?? ""}.`] });
                return r;
              }, { kind: can > 0n && sw.active ? "primary" : "ghost", wait: !(can > 0n && sw.active), xp: 25, sound: "swap" })),
            );
          }),
        );
      }),
    ),
  );

  const find = text("Find by name", "Kyber Shard", "Spaces, case and punctuation are ignored (treasureFind)");
  const found = h("span.chip", "…");
  root.append(
    card(
      "🔎",
      "Look up a treasure",
      h(
        "div.row",
        find.el,
        btn("🔎 Find", "Looks the name up in the catalog (treasureFind, then treasureSchema)", async () => {
          try {
            const id = await v("TreasureFacet", "treasureFind", [find.read()]);
            if (!n(id)) return clear(found, "Not in the catalog");
            const t = await v("TreasureFacet", "treasureSchema", [id]);
            clear(found, `${treasureEmoji(t.name)} ${t.name}: treasure #${t.id}, rank ${t.rank}`);
          } catch (e) {
            clear(found, String(e.message ?? e));
          }
        }),
        found,
      ),
    ),
  );

  // owner
  const tr = integer("Rank", "1", "Rarity rank (1 common, 2 rare, …)");
  const tn = text("Name", "Moon Dust", "A unique name");
  const tu = text("Picture URL", "", "Optional");
  const mt = person("Mint to", { tip: "Who receives the treasure" });
  const mid = integer("Treasure #", "1", "Which treasure");
  const mq = integer("Amount", "3", "How many");
  const sf = integer("From #", "5", "Treasure burned");
  const st = integer("To #", "6", "Treasure minted");
  const sq = integer("Quantity", "3", "How many of From make one To");
  root.append(
    ownerTools(
      "Treasure catalog",
      region(async () => {
        const [list, count] = await Promise.all([v("TreasureFacet", "treasureSchemas"), v("TreasureFacet", "treasureSwapCount")]);
        const swaps = await Promise.all(Array.from({ length: n(count) }, (_, i) => v("TreasureFacet", "treasureSwapAt", [BigInt(i)])));
        return h(
          "div.stack",
          h("div.kd-scroll", h("table.t", h("thead", h("tr", h("th", "#"), h("th", "Treasure"), h("th.num", "Rank"))), h("tbody", [...list].map((t) => h("tr", h("td", String(t.id)), h("td", `${treasureEmoji(t.name)} ${t.name}`), h("td.num", String(t.rank))))))),
          swaps.length
            ? h(
                "div.row",
                swaps.map((sw) => doBtn(`${sw.active ? "🔒 Close" : "🔓 Open"} swap #${sw.id}`, `${sw.active ? "Closes" : "Opens"} swap #${sw.id} (treasureSetSwapActive)`, () => tx("TreasureFacet", "treasureSetSwapActive", [sw.id, !sw.active]), { kind: "ghost", xp: 10 })),
              )
            : null,
        );
      }),
      h("h4", "New treasure"),
      fields(tn, tr, tu),
      actions(doBtn("✨ Create treasure", "Adds a treasure to the catalog (treasureCreateSchema)", () => tx("TreasureFacet", "treasureCreateSchema", [tr.read(), tn.read(), tu.read()]), { kind: "gold", xp: 20 })),
      h("h4", "Mint treasure"),
      fields(mt, mid, mq),
      actions(doBtn("🎁 Mint", "Mints treasures to a character (treasureMint, owner only)", () => tx("TreasureFacet", "treasureMint", [mt.read(), mid.read(), mq.read()]), { kind: "gold", xp: 20 })),
      h("h4", "New swap"),
      fields(sf, st, sq),
      actions(doBtn("🔁 Create swap", "Adds a swap recipe (treasureCreateSwap)", () => tx("TreasureFacet", "treasureCreateSwap", [sf.read(), st.read(), sq.read()]), { kind: "gold", xp: 20 })),
    ),
  );
}

// --- the armoury -------------------------------------------------------------------------------------
export function equipPanel(root) {
  const result = resultBox();
  root.append(heroBar({ what: "the armory" }), result);
  root.append(
    region(async () => {
      const { hero } = await active();
      if (!hero) return h("span");
      const [worn, esc] = await Promise.all([v("EquipFacet", "equipGearOn", [BigInt(hero.id)]), v("EquipFacet", "equipEscrow")]);
      nameEscrow(esc, "🛡️ Armory escrow (worn gear)");
      const idle = n(hero.status) === 0;
      return card(
        classOf(hero).emoji,
        `${hero.name}${hero.name.endsWith("s") ? "'" : "'s"} gear`,
        note(`Worn gear adds its stat to the hero and sits in the armory's escrow until it comes off. Health and mana gear raise only the maximum (rest or a potion fills it); taking it off lowers the maximum and trims the current value to fit. Gear changes only while the hero is idle${idle ? "" : ` (${hero.name} is ${statusOf(hero.status).t.toLowerCase()})`}.`),
        h(
          "div.kd-doll",
          SLOTS.map((s, i) => {
            const g = n(worn[i].gear.id) ? worn[i].gear : null;
            return h(
              `div.kd-slot-card${g ? ".filled" : ""}`,
              h("div.row.between", h("span.kicker", `${s.e} ${s.name}`), g ? h("span.chip.gold", `rank ${g.rank}`) : null),
              g ? [h("b", g.name), h("span.chip.green", plus(g.stat, g.value)), doBtn("Take off", `Takes ${g.name} off; it returns to your bag (equipTakeOff)`, () => tx("EquipFacet", "equipTakeOff", [BigInt(hero.id), g.id]), { kind: "ghost", xp: 10, sound: "close" })] : h("span.dim", "empty"),
            );
          }),
        ),
        h("p.dim", `💪 ${hero.strength} · ✨ ${hero.magic} · 🏃 ${hero.agility} · 🛡️ ${hero.defense} · 🍀 ${hero.luck} · ❤️ ${hero.currentHealth}/${hero.health} · 🔮 ${hero.mana}/${hero.maxMana}`),
      );
    }),
  );
  root.append(
    card(
      "🎒",
      "Your bag",
      region(async () => {
        const [{ hero }, bag] = await Promise.all([active(), v("EquipFacet", "equipGearOf", [me()])]);
        if (!bag.length) return h("div.stack", empty("No gear in your bag. The shop sells it, and crafting makes more."), has("shop") ? null : null);
        return h(
          "div.grid.kd-grid",
          [...bag].map((x) => {
            const g = x.gear;
            return h(
              "div.card.flat.kd-gear",
              h("div.row", h("span.kd-mon-face", { "aria-hidden": "true" }, gearEmoji(g.slot)), h("div", h("b", g.name), h("div.dim", `${SLOTS[n(g.slot)]?.name} · piece #${g.id}`))),
              h("div.row", h("span.chip.green", plus(g.stat, g.value)), h("span.chip.gold", `rank ${g.rank}`)),
              hero ? actions(doBtn(`🧷 Put on ${hero.name}`, `Equips ${g.name} (equipPutOn)`, async () => {
                const r = await tx("EquipFacet", "equipPutOn", [BigInt(hero.id), g.id]);
                const e = eventOf(r, "EquipPutOn");
                result.show({ title: `🧷 ${hero.name} wears ${g.name}`, lines: [`${SLOTS[n(e?.slot)]?.name ?? ""}: ${plus(g.stat, g.value)}.`] });
                return r;
              }, { kind: "primary", xp: 20, sound: "shield" })) : null,
              giveControls(`g${g.id}`, x.ledgerId, { what: g.name }),
            );
          }),
        );
      }),
    ),
  );
  const look = integer("Piece #", "1", "Gear piece id to look up (equipGear)");
  const lookOut = h("div");
  const itemLook = integer("Item #", "1", "Item type id to look up (equipItem)");
  root.append(
    h(
      "details.card.flat",
      h("summary", { style: { cursor: "pointer", fontWeight: 800 }, "data-tip": "Every gear design and item type, and every piece ever forged" }, "📚 The armory catalog"),
      region(async () => {
        const [sc, ic] = await Promise.all([v("EquipAdminFacet", "equipSchemaCount"), v("EquipAdminFacet", "equipItemCount")]);
        const [schemas, items, mine, count] = await Promise.all([
          Promise.all(Array.from({ length: n(sc) }, (_, i) => v("EquipAdminFacet", "equipSchemaAt", [BigInt(i)]))),
          Promise.all(Array.from({ length: n(ic) }, (_, i) => v("EquipAdminFacet", "equipItemAt", [BigInt(i)]))),
          v("EquipAdminFacet", "equipItemBalancesOf", [me()]),
          v("EquipFacet", "equipCount"),
        ]);
        const pieces = await Promise.all(Array.from({ length: Math.min(n(count), 24) }, (_, i) => v("EquipFacet", "equipAt", [BigInt(n(count) - 1 - i)])));
        return h(
          "div.stack",
          { style: { marginTop: "0.6rem" } },
          h("h4", "Gear designs"),
          h("div.kd-scroll", h("table.t", h("thead", h("tr", h("th", "#"), h("th", "Design"), h("th", "Slot"), h("th", "Gives"), h("th.num", "Minted"))), h("tbody", schemas.map((s) => h("tr", h("td", String(s.id)), h("td", s.name), h("td", slotLabel(s.slot)), h("td", plus(s.stat, s.value)), h("td.num", `${s.minted}/${n(s.supply) || "∞"}`)))))),
          h("h4", "Items"),
          h("div.kd-scroll", h("table.t", h("thead", h("tr", h("th", "#"), h("th", "Item"), h("th", "Effect"), h("th.num", "You hold"))), h("tbody", items.map((x, i) => h("tr", h("td", String(x.item.id)), h("td", `${itemEmoji(x.item.effect)} ${x.item.name}`), h("td", n(x.item.effect) ? `${EFFECTS[n(x.item.effect)]} ${x.item.value}` : "material"), h("td.num", String(mine[i] ?? 0n))))))),
          h("h4", `Latest pieces forged (${count} in all)`),
          h("div.kd-scroll", h("table.t", h("thead", h("tr", h("th", "#"), h("th", "Piece"), h("th", "Held by"), h("th", "Worn by"))), h("tbody", pieces.map((x) => h("tr", h("td", String(x.gear.id)), h("td", `${gearEmoji(x.gear.slot)} ${x.gear.name}`), h("td", youOr(x.holder)), h("td", n(x.gear.heroId) ? `hero #${x.gear.heroId}` : "—")))))),
        );
      }),
      h(
        "div.row",
        { style: { marginTop: "0.6rem" } },
        look.el,
        btn("🔎 Look up", "Reads one gear piece (equipGear)", async () => {
          try {
            const x = await v("EquipFacet", "equipGear", [look.read()]);
            clear(lookOut, h("p", `${gearEmoji(x.gear.slot)} ${x.gear.name}: ${plus(x.gear.stat, x.gear.value)}, rank ${x.gear.rank}, held by ${youOr(x.holder)}${n(x.gear.heroId) ? `, worn by hero #${x.gear.heroId}` : ""}.`));
          } catch (e) {
            clear(lookOut, h("p.bad", e.message));
          }
        }),
      ),
      h(
        "div.row",
        { style: { marginTop: "0.6rem" } },
        itemLook.el,
        btn("🔎 Look up item", "Reads one item type (equipItem)", async () => {
          try {
            const x = await v("EquipAdminFacet", "equipItem", [itemLook.read()]);
            clear(lookOut, h("p", `${itemEmoji(x.item.effect)} ${x.item.name}: ${n(x.item.effect) ? `${EFFECTS[n(x.item.effect)]} ${x.item.value}` : "a crafting material"} (item #${x.item.id}).`));
          } catch (e) {
            clear(lookOut, h("p.bad", e.message));
          }
        }),
      ),
      lookOut,
    ),
  );

  // owner
  const slot = choice("Slot", SLOTS.map((s, i) => ({ value: BigInt(i), label: `${s.e} ${s.name}` })), "Where it is worn");
  const stat = choice("Stat", GEAR_STATS.map((s, i) => ({ value: BigInt(i), label: s })), "Which stat it raises");
  const val = integer("Value", "2", "How much it adds");
  const sup = integer("Supply", "500", "Most pieces that may ever be minted (0 = unlimited)");
  const nm = text("Name", "Iron Boots", "The design's name (crafting recipes match on it)");
  const uri = text("Picture URL", "", "Optional");
  const sid = integer("Design #", "1", "Which design to edit");
  const eff = choice("Effect", EFFECTS.map((e, i) => ({ value: BigInt(i), label: e })), "What the item does when drunk");
  const iv = integer("Value", "10", "Health or mana it restores");
  const inm = text("Name", "Elixir", "The item's name");
  const iu = text("Picture URL", "", "Optional");
  root.append(
    ownerTools(
      "Armory designs",
      h("h4", "Gear design"),
      fields(nm, slot, stat, val, sup, uri),
      actions(doBtn("⚒️ New design", "Adds a gear design (equipCreateSchema)", () => tx("EquipAdminFacet", "equipCreateSchema", [slot.read(), stat.read(), val.read(), sup.read(), nm.read(), uri.read()]), { kind: "gold", xp: 20 })),
      fields(sid),
      actions(
        btn("📥 Load design", "Fills the fields from the design on chain (equipSchema)", async () => {
          const s = await v("EquipAdminFacet", "equipSchema", [sid.read()]).catch(() => null);
          if (!s) return;
          nm.input.value = s.name;
          slot.sel.value = String(s.slot);
          stat.sel.value = String(s.stat);
          val.input.value = String(s.value);
          sup.input.value = String(s.supply);
          uri.input.value = s.uri;
        }),
        doBtn("💾 Save design", "Rewrites the design; pieces already minted keep their stats (equipUpdateSchema)", () => tx("EquipAdminFacet", "equipUpdateSchema", [sid.read(), slot.read(), stat.read(), val.read(), sup.read(), nm.read(), uri.read()]), { kind: "ghost", xp: 15 }),
      ),
      h("h4", "Item type"),
      fields(inm, eff, iv, iu),
      actions(
        doBtn("🧪 New item", "Adds an item type: a potion or a crafting material (equipCreateItem)", () => tx("EquipAdminFacet", "equipCreateItem", [eff.read(), iv.read(), inm.read(), iu.read()]), { kind: "gold", xp: 20 }),
      ),
    ),
  );
}

// --- the shop ----------------------------------------------------------------------------------
export function shopPanel(root) {
  const result = resultBox();
  root.append(moneyStrip(), heroBar({ what: "drinking potions" }), result);
  root.append(
    card(
      "🛍️",
      "The shop shelf",
      note("Everything is priced in SEND, and every SEND spent here goes into the Kingdom pot that pays quest and monster rewards."),
      region(async () => {
        const [count, stats, pot] = await Promise.all([v("ShopFacet", "shopCount"), v("ShopFacet", "shopStats"), v("ShopFacet", "shopPotBalance")]);
        const offers = await Promise.all(Array.from({ length: n(count) }, (_, i) => v("ShopFacet", "shopAt", [BigInt(i)])));
        return h(
          "div.stack",
          tiles([
            { k: "Spent here", v: fmtSend(stats.sendPaid, 0), tip: "All SEND ever paid at the shop (into the pot)" },
            { k: "Potions drunk", v: String(stats.potionsUsed) },
            { k: "Pot now", v: fmtSend(pot, 0), tip: "The Kingdom pot's balance" },
          ]),
          offers.length
            ? h(
                "div.grid.kd-grid4",
                offers.filter((o) => o.offer.active).map((o) => {
                  const gear = n(o.offer.kind) === 0;
                  const qty = keep(`buy.${o.offer.id}`, integer("Qty", "1", gear ? "How many (at most 20 gear pieces at once)" : "How many"));
                  const unlimited = o.available > 10n ** 30n;
                  const quote = h("span.dim.kd-quote", { "aria-live": "polite" }, `= ${fmtSend(o.offer.price, 0)}`);
                  const requote = async () => {
                    try {
                      const [cost, ok] = await v("ShopFacet", "shopQuote", [o.offer.id, qty.read()]);
                      clear(quote, ok ? `= ${fmtSend(cost, 0)}` : !unlimited && o.available === 0n ? "sold out" : `${fmtSend(cost, 0)}: can't buy that many`);
                    } catch {}
                  };
                  qty.input.addEventListener("input", requote);
                  requote();
                  return h(
                    "div.card.flat.kd-offer",
                    h("div.kd-offer-face", { "aria-hidden": "true" }, gear ? gearEmoji(o.slot) : itemEmoji(o.effect)),
                    h("b", o.name),
                    h("div.row.kd-chips", gear ? h("span.chip.green", plus(o.stat, o.value)) : h("span.chip.ice", n(o.effect) ? `${EFFECTS[n(o.effect)]} ${o.value}` : "material"), gear ? h("span.chip", SLOTS[n(o.slot)]?.name) : null),
                    h("div.row", h("span.chip.gold", fmtSend(o.offer.price, 0)), h("span.dim", unlimited ? `${o.offer.sold} sold` : `${o.available} left`)),
                    quote,
                    h("div.row", qty.el, doBtn("🛒 Buy", `Buys ${o.name} (shopBuy)`, async () => {
                      const q = qty.read();
                      const [cost, ok] = await v("ShopFacet", "shopQuote", [o.offer.id, q]);
                      if (!ok && q > 0n && !unlimited && BigInt(q) > o.available) throw refuse(`Only ${o.available} left`);
                      const r = await tx("ShopFacet", "shopBuy", [o.offer.id, q, cost]); // (at most the quote: a price raised since reverts)
                      result.show({ title: `🛒 Bought ${q} × ${o.name}`, lines: [`${fmtSend(eventOf(r, "ShopBought")?.cost ?? cost)} paid into the Kingdom pot.`, gear ? "It's in your bag in the Armory." : null] });
                      return r;
                    }, { kind: "primary", xp: 25, quest: "item", sound: "coin" })),
                  );
                }),
              )
            : empty("The shelf is empty."),
          offers.some((o) => !o.offer.active) ? h("p.dim", `${offers.filter((o) => !o.offer.active).length} offers are off the shelf.`) : null,
        );
      }),
    ),
  );
  root.append(
    card(
      "🧪",
      "Potion belt",
      region(async () => {
        const [{ hero }, types, mine] = await Promise.all([active(), itemTypes(), v("EquipAdminFacet", "equipItemBalancesOf", [me()])]);
        const held = [...types.values()].filter((x) => n(x.item.effect) > 0 && (mine[n(x.item.id) - 1] ?? 0n) > 0n);
        if (!held.length) return empty("No potions. Buy them on the shelf above, or brew them in Crafting.");
        const previews = hero ? await Promise.all(held.map((x) => v("ShopFacet", "shopPotionPreview", [BigInt(hero.id), x.item.id]))) : [];
        return h(
          "div.grid.kd-grid",
          held.map((x, i) => {
            const heal = n(x.item.effect) === 1;
            const nowV = hero ? (heal ? hero.currentHealth : hero.mana) : 0;
            const max = hero ? (heal ? hero.health : hero.maxMana) : 0;
            return h(
              "div.card.flat.kd-offer",
              h("div.kd-offer-face", { "aria-hidden": "true" }, itemEmoji(x.item.effect)),
              h("b", `${x.item.name} × ${mine[n(x.item.id) - 1]}`),
              hero ? h("p.dim", `${heal ? "❤️ Health" : "🔮 Mana"} ${nowV} → ${previews[i]} of ${max}${n(previews[i]) === nowV ? " (already full: it would still be used up)" : ""}`) : null,
              hero
                ? actions(
                    doBtn(`🧪 Drink (${hero.name})`, `Drinks one ${x.item.name} (shopUsePotion)`, async () => {
                      const r = await tx("ShopFacet", "shopUsePotion", [BigInt(hero.id), x.item.id]);
                      const e = eventOf(r, "ShopPotionUsed");
                      result.show({ title: `🧪 ${hero.name} drank ${x.item.name}`, lines: [`${heal ? "Health" : "Mana"} is now ${e?.restoredTo ?? "?"} of ${max}.`] });
                      return r;
                    }, { kind: "ice", xp: 15, sound: "powerup" }),
                  )
                : null,
            );
          }),
        );
      }),
    ),
  );

  // owner
  const kind = choice("Sells", [{ value: 0n, label: "Gear design" }, { value: 1n, label: "Item" }], "Gear pieces or an item stack");
  const ref = integer("Design / item #", "1", "Which gear design or item type");
  const price = prefill(amount("Price (SEND)", "50000", "SEND per unit, above 0 (starts at the first offer's price)"), async () => (await v("ShopFacet", "shopAt", [0n])).offer.price);
  const oid = integer("Offer #", "1", "Which offer to change");
  const oact = choice("On the shelf", [{ value: true, label: "Yes" }, { value: false, label: "No (closed)" }], "Whether it can be bought");
  root.append(
    ownerTools(
      "Shop stock",
      region(async () => {
        const [list, schemas, items] = await Promise.all([v("ShopFacet", "shopOffers"), v("EquipAdminFacet", "equipSchemas"), v("EquipAdminFacet", "equipItems")]);
        return h(
          "div.stack",
          h("div.kd-scroll", h("table.t", h("thead", h("tr", h("th", "#"), h("th", "Offer"), h("th", "Price"), h("th", "Open"))), h("tbody", [...list].map((o) => h("tr", h("td", String(o.offer.id)), h("td", o.name), h("td", fmtSend(o.offer.price, 0)), h("td", o.offer.active ? "yes" : "no")))))),
          h("p.dim", `Designs: ${[...schemas].map((s) => `#${s.id} ${s.name}`).join(", ")}. Items: ${[...items].map((x) => `#${x.item.id} ${x.item.name}`).join(", ")}.`),
        );
      }),
      fields(kind, ref, price),
      actions(doBtn("➕ New offer", "Puts a design or item on the shelf (shopCreateOffer)", () => tx("ShopFacet", "shopCreateOffer", [kind.read(), ref.read(), price.read()]), { kind: "gold", xp: 20 })),
      fields(oid, oact),
      actions(
        btn("📥 Load offer", "Fills the price from the offer on chain (shopOffer)", async () => {
          const o = await v("ShopFacet", "shopOffer", [oid.read()]).catch(() => null);
          if (!o) return;
          price.input.value = String(Number(o.offer.price) / 1e18);
          oact.sel.value = o.offer.active ? "0" : "1";
        }),
        doBtn("💾 Update offer", "Sets the offer's price and whether it is on the shelf (shopUpdateOffer)", () => tx("ShopFacet", "shopUpdateOffer", [oid.read(), price.read(), oact.read()]), { kind: "ghost", xp: 15 }),
      ),
    ),
  );
}

// --- crafting -----------------------------------------------------------------------------------
const BOOKS = [
  { name: "Basic book", e: "📘", blurb: "Pay SEND to upgrade a piece: new value, new name, one rank up." },
  { name: "Mana book", e: "🔮", blurb: "Spend your hero's mana: move a piece to another slot, or brew a potion." },
  { name: "Advanced book", e: "📕", blurb: "Spend treasures: re-forge a piece's slot, stat and value, or make new gear and greater potions." },
];

function costLine(c, tnames, itypes) {
  const out = [];
  if (c.send > 0n) out.push(`💚 ${fmtSend(c.send, 0)}`);
  if (c.mana > 0n) out.push(`🔮 ${c.mana} mana`);
  if (c.treasureAmount > 0n) {
    const t = tnames.get(n(c.treasureId));
    out.push(`${treasureEmoji(t?.name)} ${c.treasureAmount} × ${t?.name ?? `treasure #${c.treasureId}`}`);
  }
  if (c.itemAmount > 0n) out.push(`🧪 ${c.itemAmount} × ${itypes.get(n(c.itemId))?.item.name ?? `item #${c.itemId}`}`);
  return out;
}
function makesLine(r, schemaNames, itypes) {
  const o = r.result;
  if (n(o.kind) === 0) {
    const book = n(r.book);
    const bits = [`rank +1`, `named ${o.name}`];
    if (book !== 1) bits.unshift(book === 2 ? plus(o.stat, o.value) : `value ${o.value}`);
    if (book !== 0) bits.push(`worn on ${SLOTS[n(o.slot)]?.name.toLowerCase()}`);
    return `Upgrades the ${r.gear}: ${bits.join(", ")}`;
  }
  if (n(o.kind) === 1) return `A new ${schemaNames.get(n(o.ref)) ?? `design #${o.ref}`}${r.gear ? ` (uses up the ${r.gear})` : ""}`;
  return `${o.amount} × ${itypes.get(n(o.ref))?.item.name ?? `item #${o.ref}`}`;
}

export function craftPanel(root) {
  const result = resultBox();
  root.append(moneyStrip(), heroBar({ what: "mana recipes" }), result);
  root.append(
    region(async () => {
      const [list, total, count, { hero }, bag, tnames, itypes, schemas] = await Promise.all([
        v("CraftFacet", "craftRecipes"),
        v("CraftFacet", "craftTotal"),
        v("CraftFacet", "craftCount"),
        active(),
        v("EquipFacet", "equipGearOf", [me()]),
        treasureNames(),
        itemTypes(),
        v("EquipAdminFacet", "equipSchemas"),
      ]);
      const schemaNames = new Map([...schemas].map((s) => [n(s.id), s.name]));
      const recipes = [...list];
      const sections = [];
      for (let b = 0; b < 3; b++) {
        const rs = recipes.filter((r) => n(r.book) === b);
        if (!rs.length) continue;
        const cards = [];
        for (const r of rs) {
          const pieces = r.gear ? [...bag].filter((x) => x.gear.name === r.gear) : [];
          const pickG = pieces.length ? keep(`cr.g.${r.id}`, choice("Piece", pieces.map((x) => ({ value: x.gear.id, label: `${x.gear.name} #${x.gear.id} (rank ${x.gear.rank})` })), `Which ${r.gear} to use`)) : null;
          const gearId = pickG ? pickG.read() ?? 0n : 0n;
          const heroId = hero ? BigInt(hero.id) : 0n;
          const [chk, pv] = await Promise.all([
            v("CraftFacet", "craftCheck", [r.id, me(), gearId, heroId]),
            n(r.result.kind) === 0 && gearId ? v("CraftFacet", "craftPreview", [r.id, gearId]).catch(() => null) : n(r.result.kind) === 1 ? v("CraftFacet", "craftPreview", [r.id, 0n]).catch(() => null) : null,
          ]);
          const missing = [];
          if (!chk.open) missing.push("closed");
          if (!chk.gearOk) missing.push(r.gear ? `needs a ${r.gear} in your bag` : "gear");
          if (!chk.heroOk) missing.push(hero ? `${hero.name} must be idle` : "needs a hero");
          if (chk.sendShort > 0n) missing.push(`${fmtSend(chk.sendShort, 0)} short`);
          if (chk.manaShort > 0n) missing.push(`${chk.manaShort} mana short`);
          if (chk.treasureShort > 0n) missing.push(`${chk.treasureShort} treasure short`);
          if (chk.itemShort > 0n) missing.push(`${chk.itemShort} items short`);
          cards.push(
            h(
              `div.card.flat.kd-recipe${chk.ready ? ".is-ready" : ""}${r.active ? "" : ".is-off"}`,
              h("div.row.between", h("h3.kd-name", `${BOOKS[b].e} ${r.result.name}`), h("span.chip", `${r.crafted} made`)),
              facts([
                ["Takes", r.gear || "no gear"],
                ["Costs", costLine(r.cost, tnames, itypes).join(" + ") || "nothing"],
                ["Makes", makesLine(r, schemaNames, itypes)],
              ]),
              pv && n(r.result.kind) !== 2 ? h("p.dim", `→ ${pv.name}: ${plus(pv.stat, pv.value)}, ${SLOTS[n(pv.slot)]?.name.toLowerCase()}, rank ${pv.rank}`) : null,
              missing.length ? h("div.row", missing.map((m) => h("span.chip.red", m))) : h("div.row", h("span.chip.green", "✅ you have everything")),
              h(
                "div.row",
                pickG?.el,
                doBtn("⚒️ Craft", `Crafts ${r.result.name} (craftMake)`, async () => {
                  const g = pickG ? pickG.read() ?? 0n : 0n;
                  if (r.gear && !g) throw refuse(`This recipe takes a ${r.gear} from your bag: buy one in the Shop, or take it off your hero in the Armory`);
                  const res = await tx("CraftFacet", "craftMake", [r.id, g, heroId]);
                  const e = eventOf(res, "CraftCrafted");
                  const again = await v("CraftFacet", "craftRecipe", [r.id]);
                  result.show({ title: `⚒️ Crafted ${again.result.name}!`, lines: [n(r.result.kind) === 2 ? `+${r.result.amount} into your potion belt.` : `Piece #${e?.resultId ?? "?"} is in your bag.`, `This recipe has been made ${again.crafted} times.`] });
                  return res;
                }, { kind: chk.ready ? "gold" : "ghost", wait: !(chk.ready), xp: 35, quest: "item", sound: "cut" }),
              ),
            ),
          );
        }
        sections.push(card(BOOKS[b].e, BOOKS[b].name, note(BOOKS[b].blurb), h("div.grid.kd-grid", cards)));
      }
      return h("div.stack", tiles([{ k: "Recipes", v: String(count) }, { k: "Crafted by everyone", v: String(total) }]), sections.length ? sections : empty("The recipe book is empty."));
    }),
  );

  // owner
  const book = choice("Book", BOOKS.map((b, i) => ({ value: BigInt(i), label: `${b.e} ${b.name}` })), "Basic recipes cost SEND; mana recipes cost mana; advanced recipes cost a treasure");
  const gear = text("Takes gear named", "Helmet", "Exact gear name it takes (empty: none)");
  const cs = prefill(amount("SEND", "15000", "SEND cost, into the pot (starts at recipe #1's cost)"), async () => (await v("CraftFacet", "craftAt", [0n])).cost.send);
  const cm = integer("Mana", "0", "Mana cost (mana book)");
  const ct = integer("Treasure #", "0", "Treasure it burns (advanced book)");
  const cta = integer("Treasure qty", "0", "How many");
  const ci = integer("Item #", "0", "Item it burns");
  const cia = integer("Item qty", "0", "How many");
  const rk = choice("Makes", [{ value: 0n, label: "Upgrade the piece" }, { value: 1n, label: "New gear" }, { value: 2n, label: "Items" }], "What comes out");
  const rref = integer("Design / item #", "0", "New gear: its design; items: the item type");
  const ramt = integer("Item qty out", "0", "Items made");
  const rslot = choice("Slot", SLOTS.map((s, i) => ({ value: BigInt(i), label: s.name })), "Upgrades: where the piece is worn after");
  const rstat = choice("Stat", GEAR_STATS.map((s, i) => ({ value: BigInt(i), label: s })), "Advanced upgrades: its new stat");
  const rval = integer("Value", "3", "Upgrades: its new value");
  const rname = text("Result name", "Iron Helmet", "Name of the result");
  const ruri = text("Picture URL", "", "Optional");
  root.append(
    ownerTools(
      "Recipe book",
      region(async () => {
        const count = n(await v("CraftFacet", "craftCount"));
        const rs = await Promise.all(Array.from({ length: count }, (_, i) => v("CraftFacet", "craftAt", [BigInt(i)])));
        return h("div.row", rs.map((r) => doBtn(`${r.active ? "🔒" : "🔓"} #${r.id} ${r.result.name}`, `${r.active ? "Closes" : "Opens"} recipe #${r.id} (craftSetActive)`, () => tx("CraftAdminFacet", "craftSetActive", [r.id, !r.active]), { kind: "ghost", xp: 10, okText: `${r.active ? "🔒 Closed" : "🔓 Opened"} recipe #${r.id}` })));
      }),
      h("h4", "New recipe"),
      fields(book, gear, cs, cm, ct, cta, ci, cia),
      fields(rk, rref, ramt, rslot, rstat, rval, rname, ruri),
      actions(
        doBtn("📜 Write recipe", "Adds the recipe to its book (craftCreate)", () =>
          tx("CraftAdminFacet", "craftCreate", [
            book.read(),
            gear.read(),
            { send: cs.read(), mana: cm.read(), treasureId: ct.read(), treasureAmount: cta.read(), itemId: ci.read(), itemAmount: cia.read() },
            { kind: rk.read(), ref: rref.read(), amount: ramt.read(), slot: rslot.read(), stat: rstat.read(), value: rval.read(), name: rname.read(), uri: ruri.read() },
          ]),
        { kind: "gold", xp: 25 }),
      ),
    ),
  );
}

// --- treasure drops -------------------------------------------------------------------------------
export function treasureDropPanel(root) {
  const result = resultBox();
  root.append(result);
  root.append(
    card(
      "🪂",
      "Treasure drops",
      note("Each drop hands a set number of one treasure to every account on its list, once. Some lists live on chain; others are Merkle roots, whose proofs are rebuilt here from the cast."),
      region(async () => {
        const [list, status, tnames, myLeaf] = await Promise.all([v("TreasureDropFacet", "treasureDropAll"), v("TreasureDropFacet", "treasureDropStatusOf", [me()]), treasureNames(), v("TreasureDropFacet", "treasureDropLeaf", [me()])]);
        if (!list.length) return empty("No drops yet. The diamond's owner creates them.");
        const leafOk = String(myLeaf).toLowerCase() === leafHex(me()).toLowerCase();
        const [claimedArr, listedArr] = status;
        const cards = [];
        for (const d of [...list].reverse()) {
          const i = n(d.id) - 1;
          const t = tnames.get(n(d.schemaId));
          const isList = n(d.mode) === 1;
          const members = isList ? null : allowlistOf(d.root);
          const proof = isList ? [] : members ? merkle(members).proof(me()) : null;
          const can = proof ? await v("TreasureDropFacet", "treasureDropCanClaim", [d.id, me(), proof]) : false;
          const claimed = claimedArr[i];
          const listedOnChain = isList ? await v("TreasureDropFacet", "treasureDropIsListed", [d.id, me()]) : false;
          const castRows = [];
          for (let k = 0; k < CAST.length; k++) {
            const a = C.accounts[k];
            if (a === me()) continue;
            const on = isList ? await v("TreasureDropFacet", "treasureDropIsListed", [d.id, a]) : Boolean(members?.includes(a));
            if (!on) continue;
            const done = await v("TreasureDropFacet", "treasureDropHasClaimed", [d.id, a]);
            castRows.push({ k, a, done });
          }
          cards.push(
            h(
              `div.card.flat.kd-drop${can ? ".is-ready" : ""}`,
              h("div.row.between", h("h3.kd-name", `🪂 ${d.name || "Drop"} #${d.id}`), h("div.row", h(`span.chip.${d.active ? "green" : "red"}`, d.active ? "Open" : "Closed"), h("span.chip", isList ? "On-chain list" : "Merkle list"))),
              h("p", `${d.amount} × ${treasureEmoji(t?.name)} ${t?.name ?? `treasure #${d.schemaId}`} per claim · ${d.claims} claimed${isList ? ` of ${d.listed} listed` : ""}`),
              claimed
                ? h("div.msg.win", "✅ You claimed this drop.")
                : can
                  ? h(
                      "div.stack",
                      h("div.msg.win", h("h4", "🎟️ You can claim"), isList ? (listedOnChain ? "You're on its on-chain list." : "") : `Your proof checks out on chain${leafOk ? "" : " (leaf mismatch: report this)"}.`),
                      actions(
                        doBtn(`🪂 Claim ${d.amount} ${t?.name ?? ""}`, "Claims your treasures from this drop (treasureDropClaim)", async () => {
                          const r = await tx("TreasureDropFacet", "treasureDropClaim", [d.id, proof]);
                          const e = eventOf(r, "TreasureDropClaimed");
                          result.show({ title: `🪂 +${e?.amount ?? d.amount} ${t?.name ?? "treasure"}!`, lines: ["It's in your treasure vault."], celebrate: true });
                          return r;
                        }, { kind: "gold", xp: 30, sound: "coin" }),
                      ),
                    )
                  : h("div.msg", !d.active ? "This drop is closed." : isList || members ? "You're not on this drop's list." : "This list isn't made of the cast's accounts, so no proof can be built here."),
              castRows.length
                ? h(
                    "div.row.kd-who",
                    h("span.kicker", "Also on the list"),
                    castRows.map((x) =>
                      x.done || !d.active
                        ? h(`span.chip${x.done ? ".green" : ""}`, `${nameOf(x.a)}${x.done ? " ✓" : ""}`)
                        : doBtn(`${who(x.k)} claims`, `${who(x.k)} claims from this drop with their own ${isList ? "listing" : "proof"}`, () => castTx(x.k, "TreasureDropFacet", "treasureDropClaim", [d.id, isList ? [] : merkle(members).proof(x.a)], { label: "claims a treasure drop" }), { kind: "ghost", xp: 10, sound: "coin" }),
                    ),
                  )
                : null,
            ),
          );
        }
        return h("div.grid.kd-grid2", cards);
      }),
    ),
  );

  // owner
  const ts = integer("Treasure #", "5", "Which treasure the drop hands out");
  const ta = integer("Per claim", "2", "How many each claim gets");
  const tn = text("Name", "Shard rain", "The drop's name");
  const who1 = castPicker("On the list", "Who may claim", [0, 1, 6]);
  const did = integer("Drop #", "1", "Which drop to add accounts to");
  const who2 = castPicker("Add to its list", "Accounts to add to an on-chain list", [3]);
  root.append(
    ownerTools(
      "Drop settings",
      region(async () => {
        const count = n(await v("TreasureDropFacet", "treasureDropCount"));
        const ds = await Promise.all(Array.from({ length: count }, (_, i) => v("TreasureDropFacet", "treasureDropAt", [BigInt(i)])));
        return ds.length ? h("div.row", ds.map((d) => doBtn(`${d.active ? "🔒 Close" : "🔓 Open"} #${d.id}`, `${d.active ? "Closes" : "Reopens"} drop #${d.id} (treasureDropSetActive)`, () => tx("TreasureDropFacet", "treasureDropSetActive", [d.id, !d.active]), { kind: "ghost", xp: 10 }))) : h("span");
      }),
      h("h4", "New drop"),
      fields(ts, ta, tn),
      who1.el,
      actions(
        doBtn("📋 On-chain list drop", "Creates a drop whose list is stored on chain (treasureDropCreateList)", () => tx("TreasureDropFacet", "treasureDropCreateList", [ts.read(), ta.read(), tn.read() || "Drop", who1.read()]), { kind: "gold", xp: 20 }),
        doBtn("🌳 Merkle drop", "Creates a drop that stores only the list's Merkle root (treasureDropCreateMerkle)", () => {
          const list = who1.read();
          if (!list.length) throw refuse("Pick at least one account for the list");
          return tx("TreasureDropFacet", "treasureDropCreateMerkle", [ts.read(), ta.read(), merkle(list).root, tn.read() || "Drop"]);
        }, { kind: "gold", xp: 20 }),
      ),
      h("h4", "Add accounts to an on-chain list"),
      fields(did),
      who2.el,
      actions(
        doBtn("➕ Add to list", "Adds accounts to an on-chain list drop (treasureDropAddToList)", async () => {
          const d = await v("TreasureDropFacet", "treasureDropGet", [did.read()]).catch(() => null);
          if (d && n(d.mode) !== 1) throw refuse(`Drop #${d.id} uses a Merkle root, not an on-chain list: make a new drop instead`);
          return tx("TreasureDropFacet", "treasureDropAddToList", [did.read(), who2.read()]);
        }, { kind: "ghost", xp: 15 }),
      ),
    ),
  );
}
