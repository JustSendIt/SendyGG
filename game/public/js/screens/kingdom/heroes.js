// Heroes (the roster, the mint, the Kingdom pot, the hall of heroes) and hero
// drops (allowlist claims, paladins from a Scroll drop).
import { NET } from "../../chain.js";
import { refreshAll } from "../../game.js";
import { btn, modal } from "../../ui.js";
import { actions, amount, bal, card, choice, empty, eventOf, fields, fmtEth, fmtSend, h, isOwner, moneyStrip, note, ownerTools as kitOwnerTools, person, text, tiles, TOKEN } from "../kit.js";
import {
  C,
  CAST,
  CLASSES,
  LEVEL_STATS,
  SLOTS,
  active,
  agoText,
  allHeroes,
  allowlistOf,
  castCanCall,
  castCanPay,
  castMint,
  castPicker,
  castTx,
  classOf,
  facts,
  freeName,
  gearEmoji,
  has,
  heroById,
  heroMeters,
  heroesOf,
  keep,
  leafHex,
  me,
  merkle,
  n,
  nameEscrow,
  nameOf,
  potChip,
  region,
  resultBox,
  rivals,
  setActive,
  statusChip,
  tryView,
  tx,
  v,
  who,
  youOr,
  doBtn,
  refuse,
  goModule,
  nowSync,
  timer,
  capChip,
  prefill,
  withLimit,
} from "./common.js";
/** The owner tools, or nothing for anyone else (kit.js returns null then, which append() would draw as "null"). */
const ownerTools = (...a) => kitOwnerTools(...a) ?? "";

// --- the hero card ---------------------------------------------------------------------
async function wornNames(hero) {
  if (!has("equip") || !hero.gear.some(Boolean)) return [];
  const worn = await v("EquipFacet", "equipGearOn", [BigInt(hero.id)]);
  return [...worn].map((w) => (n(w.gear.id) ? w.gear : null));
}

export function slotRow(hero, worn = []) {
  return h(
    "div.slots.kd-slots",
    SLOTS.map((s, i) => {
      const g = worn[i];
      const id = hero.gear[i];
      const tip = id ? (g ? `${s.name}: ${g.name} (rank ${g.rank}, +${g.value})` : `${s.name}: gear piece #${id}`) : `${s.name}: empty`;
      return h(`div.slot${id ? ".filled" : ""}`, { "data-tip": tip, "aria-label": tip }, id ? gearEmoji(i) : h("span.kd-slot-empty", s.e));
    }),
  );
}

function statGrid(hero) {
  const rows = [
    ["💪 Strength", hero.strength],
    ["✨ Magic", hero.magic],
    ["🏃 Agility", hero.agility],
    ["🛡️ Defense", hero.defense],
    ["🍀 Luck", hero.luck],
    ["📖 Wisdom", hero.wisdom],
    ["🔥 Haki", hero.haki],
    ["👁️ Perception", hero.perception],
  ];
  return h("div.stat-grid", rows.map(([k, val]) => h("div", h("span", k), h("b", String(val)))));
}

function metadata(hero) {
  return doBtn("📜 Metadata", "Reads the hero's token metadata (heroTokenUri) and its ledger id (heroLedgerId)", async () => {
    const [uri, lid, owner] = await Promise.all([v("HeroViewFacet", "heroTokenUri", [BigInt(hero.id)]), v("HeroViewFacet", "heroLedgerId", [BigInt(hero.id)]), v("HeroViewFacet", "heroOwnerOf", [BigInt(hero.id)])]);
    let meta = {};
    try {
      meta = JSON.parse(atob(String(uri).split(",")[1] ?? ""));
    } catch {}
    modal(
      `${classOf(hero).emoji} ${hero.name}`,
      h(
        "div.stack",
        facts([
          ["Ledger id", `0x${BigInt(lid).toString(16).slice(0, 4)}…${BigInt(lid).toString(16).slice(-4)}`, "The hero's ERC-6909 token id in the diamond's ledger: kind HERO (3) in the top byte, then the hero number"],
          ["Held by", nameOf(owner)],
          ["Born", agoText(hero.bornAt)],
        ]),
        meta.attributes ? h("table.t", h("tbody", meta.attributes.map((a) => h("tr", h("td", a.trait_type), h("td.num", String(a.value)))))) : null,
        meta.description ? h("p.dim", meta.description) : null,
        h("p.note-honest", "This is the hero's tokenURI JSON, built on chain. Its picture lives on IPFS, which this offline game doesn't fetch."),
      ),
    );
  }, { kind: "ghost", xp: 0, sound: "open", okText: "📜 Metadata read from the chain" });
}

function heroCard(hero, { isActive, worn, xpNeed, cap, result }) {
  const cls = classOf(hero);
  const stat = keep(`lvl.${hero.id}`, choice("Stat to raise", LEVEL_STATS.map((s, i) => ({ value: BigInt(i), label: s })), "Which stat the level-up raises by one (it also refills health)"));
  const rename = keep(`rn.${hero.id}`, text("New name", "", "4 to 9 characters, unique", "4-9 letters"));
  const give = keep(`gv.${hero.id}`, person("Give to", { skipMe: true, tip: "Which character receives the hero" }));
  const ready = hero.xp >= xpNeed;
  return h(
    `div.card.kd-hero.kd-c${n(hero.heroClass)}${isActive ? ".is-active" : ""}`,
    h(
      "div.kd-portrait",
      h("span.kd-face", { "aria-hidden": "true" }, cls.emoji),
      h("span.kd-lvl", `Lv ${hero.level}`),
      h("span.kd-status", statusChip(hero.status)),
      isActive ? h("span.kd-active.chip.green", "★ Active") : null,
    ),
    h("div.row.between", h("h3.kd-name", hero.name), h("span.dim", `${cls.name} · ${hero.male ? "he" : "she"} · #${hero.id}`)),
    h("div.stack.kd-meters", heroMeters(hero)),
    cap,
    statGrid(hero),
    slotRow(hero, worn),
    h(
      "div.row",
      isActive ? null : btn("★ Make active", `Uses ${hero.name} in every Kingdom module`, () => setActive(hero.id), { kind: "ice" }),
      stat.el,
      doBtn(ready ? "⬆️ Level up" : `⬆️ Level up (${hero.xp}/${xpNeed} xp)`, `Spends ${xpNeed} xp (level × 10) for +1 of the chosen stat and full health (heroLevelUp)`, async () => {
        const r = await tx("HeroFacet", "heroLevelUp", [BigInt(hero.id), stat.read()]);
        const e = eventOf(r, "HeroLeveledUp");
        result.show({ title: `⬆️ ${hero.name} reached level ${e?.newLevel ?? hero.level + 1}!`, lines: [`+1 ${LEVEL_STATS[n(e?.stat)]}, health refilled.`], celebrate: true });
        return r;
      }, { kind: ready ? "gold" : "ghost", wait: !(ready), xp: 40, sound: "levelup" }),
    ),
    h(
      "details.kd-more",
      h("summary", { "data-tip": "Rename the hero, read its metadata or give it away" }, "Rename, metadata, give"),
      h(
        "div.row",
        { style: { marginTop: "0.5rem" } },
        rename.el,
        doBtn("✏️ Rename", "Gives the hero a new unique name; the old one is freed (heroChangeName)", async () => {
          const name = rename.read();
          if (!name) throw refuse("Type a new name first (4 to 9 characters)");
          return tx("HeroFacet", "heroChangeName", [BigInt(hero.id), name]);
        }, { kind: "ghost", xp: 15, sound: "select" }),
        metadata(hero),
      ),
      h(
        "div.row",
        { style: { marginTop: "0.5rem" } },
        give.el,
        doBtn("🎁 Give hero", `Hands ${hero.name} (and any gear it wears) to another character: a plain ledger transfer (LedgerFacet.transfer)`, async () => {
          const lid = await v("HeroViewFacet", "heroLedgerId", [BigInt(hero.id)]);
          return tx("LedgerFacet", "transfer", [give.read(), lid, 1n], { label: `Give ${hero.name}` });
        }, { kind: "ghost", xp: 10, sound: "swap" }),
      ),
    ),
  );
}

// --- your day in the Kingdom -------------------------------------------------------------------
/** Everything that is ready (or when it will be), across every hero and module. */
function dayCard() {
  return card(
    "📅",
    "Your day in the Kingdom",
    region(async () => {
      const heroes = await heroesOf();
      if (!heroes.length) return empty("Mint a hero below to start: quests, fights and a daily SEND reward wait for it.");
      const now = nowSync();
      const rows = [];
      const row = (emoji, label, when, mod, tip) =>
        h(
          "button.kd-day",
          { type: "button", "data-tip": tip, onclick: () => goModule(mod) },
          h("span.kd-day-e", { "aria-hidden": "true" }, emoji),
          h("span.kd-day-t", label),
          when === null ? h("span.chip.green.kd-timer.is-ready", "✅ ready now") : timer(when, { done: "✅ ready now" }),
        );
      if (has("arena")) {
        // fights waiting to be settled that involve one of your heroes
        const mine = new Set(heroes.map((x) => x.id));
        for (const [kind, countFn] of [[0n, "arenaBasicCount"], [1n, "arenaHillCount"]]) {
          const count = n(await v("ArenaFacet", countFn));
          for (let i = 1; i <= count; i++) {
            const c = await v("ArenaFacet", "arenaChallengeOf", [kind, BigInt(i)]);
            if (!c.pending || !(mine.has(n(c.challengerId)) || mine.has(n(c.hostId)))) continue;
            const a = await v("ArenaFacet", kind === 0n ? "arenaBasicAt" : "arenaHillAt", [BigInt(i)]);
            rows.push(row("🎲", `A fight in ${a.name} waits to be settled`, null, "arena", "Anyone may settle it: the dice come from the challenge block's hash"));
          }
        }
        const cfg = await v("ArenaFacet", "arenaConfig");
        let best = null;
        for (const x of heroes) {
          const at = n(await v("ArenaFacet", "arenaDailyReadyAt", [me(), BigInt(x.id)]));
          if (best === null || at < best.at) best = { at, x };
        }
        if (cfg.dailyReward > 0n) rows.push(row("🎁", `Arena daily reward: ${fmtSend(cfg.dailyReward, 0)}`, best.at <= now ? null : best.at, "arena", "Once a day per account and per hero, paid from the pot"));
      }
      for (const x of heroes) {
        const s = n(x.status);
        if (s === 2 || s === 5) {
          const p = await v("QuestFacet", "questPreview", [BigInt(x.id)]);
          const at = n(s === 2 ? p.goldReadyAt : p.gemReadyAt);
          rows.push(row(s === 2 ? "🗺️" : "💎", `${x.name} comes home from a ${s === 2 ? "gold" : "gem"} quest`, at <= now ? null : at, "quest", "Collect the reward in Quests"));
        } else if (s === 1 || s === 3) {
          const p = await v("TrainFacet", "trainPreview", [BigInt(x.id)]);
          const at = n(s === 1 ? p.healthReadyAt : p.manaReadyAt);
          rows.push(row(s === 1 ? "🛌" : "🧘", `${x.name} finishes ${s === 1 ? "resting" : "meditating"}`, at <= now ? null : at, "train", "End the session in Training"));
        } else if (s === 0 && has("quest")) {
          const p = await v("QuestFacet", "questPreview", [BigInt(x.id)]);
          const last = n(await v("QuestFacet", "questGemCooldown", [BigInt(x.id)]));
          const at = n(p.nextGemAt);
          rows.push(row("💎", `${x.name} can go on a gem quest`, !last || at <= now ? null : at, "quest", "A gem quest brings back a treasure"));
        }
        if (x.xp >= x.level * 10) rows.push(row("⬆️", `${x.name} can level up`, null, "hero", "Spend the xp on a stat, below"));
      }
      return h("div.kd-days", rows.length ? rows : empty("Nothing waiting right now."));
    }),
  );
}

// --- the Heroes panel ----------------------------------------------------------------------
export function heroPanel(root) {
  const result = resultBox();
  root.append(moneyStrip(), dayCard(), result);

  // roster
  root.append(
    card(
      "🦸",
      "Your heroes",
      note("Pick an active hero once: quests, training, monsters, the arena, the armory, potions and crafting all use it."),
      region(async () => {
        const { heroes, hero } = await active();
        if (!heroes.length) return empty("No heroes yet. Mint your first one below: it starts at level 1 with its class's stats.");
        const extra = await Promise.all(heroes.map(async (x) => ({ worn: await wornNames(x), need: n(await v("HeroViewFacet", "heroXpToLevel", [BigInt(x.id)])), cap: await capChip(x.id, x.name) })));
        return h("div.grid.kd-grid", heroes.map((x, i) => heroCard(x, { isActive: x.id === hero.id, worn: extra[i].worn, xpNeed: extra[i].need, cap: extra[i].cap, result })));
      }),
    ),
  );

  // mint
  const name = text("Name", "", "3 to 10 characters, unique across every hero", "e.g. Aria");
  const gender = choice("Look", [{ value: true, label: "♂ Male" }, { value: false, label: "♀ Female" }], "Picks the hero's picture (male or female art)");
  const cls = choice("Class", CLASSES.slice(0, 3).map((c, i) => ({ value: BigInt(i), label: `${c.emoji} ${c.name}` })), "Warrior, assassin or mage: each starts with different stats");
  const to = person("Mint for", { tip: "Who gets the hero: you, or a gift to one of the characters" });
  const avail = h("span.chip", "type a name");
  let tmr = 0;
  name.input.addEventListener("input", () => {
    clearTimeout(tmr);
    tmr = setTimeout(async () => {
      const nm = name.read();
      if (!nm) return avail.replaceChildren("type a name");
      const len = new TextEncoder().encode(nm).length;
      if (len < 3 || len > 10) {
        avail.className = "chip red";
        return avail.replaceChildren(`${len} characters: 3 to 10 please`);
      }
      if (/["\\\x00-\x1f\x7f]/.test(nm)) {
        avail.className = "chip red";
        return avail.replaceChildren("no quotes or backslashes");
      }
      const ok = await v("HeroViewFacet", "heroNameAvailable", [nm]).catch(() => null);
      avail.className = `chip ${ok ? "green" : "red"}`;
      avail.replaceChildren(ok ? "✓ name is free" : "✗ taken");
    }, 300);
  });
  const blurb = h("p.dim", CLASSES[0].blurb);
  cls.sel.addEventListener("change", () => blurb.replaceChildren(CLASSES[Number(cls.sel.value)].blurb));
  root.append(
    card(
      "🪄",
      "Mint a hero",
      region(async () => {
        const [cfg, count] = await Promise.all([v("HeroViewFacet", "heroConfig"), v("HeroViewFacet", "heroCount")]);
        return tiles([
          { k: "Price", v: fmtEth(cfg.mintPrice, 3), tip: "Paid in ETH to the diamond's treasury" },
          { k: "Minted", v: `${n(count)} / ${n(cfg.mintCap).toLocaleString("en-US")}`, tip: "The paid mint closes at its cap (drops don't count)" },
          { k: "Level-up", v: `level × ${cfg.xpPerLevel} xp`, small: true, tip: "xp a level costs" },
          { k: "Names", v: `${cfg.nameMin}–${cfg.nameMax} chars`, small: true, tip: `Unique and case-sensitive; renames take ${cfg.renameMin}–${cfg.renameMax}` },
        ]);
      }),
      fields(name, gender, cls),
      h("div.row", avail, blurb),
      fields(to),
      actions(
        doBtn("🪄 Mint hero", "Mints a level-1 hero (heroMint). Pays from your ledger ETH if you have enough, otherwise sends the ETH with the call", async () => {
          const nm = name.read();
          if (!nm) throw refuse("Give your hero a name first (3 to 10 characters)");
          const cfg = await v("HeroViewFacet", "heroConfig");
          const eth = await bal(TOKEN.ETH);
          const r = await tx("HeroFacet", "heroMint", [nm, gender.read(), cls.read(), to.read()], { value: eth >= cfg.mintPrice ? 0n : cfg.mintPrice });
          const e = eventOf(r, "HeroMinted");
          if (e && String(e.owner).toLowerCase() === me().toLowerCase()) setActive(e.heroId);
          result.show({ title: `🪄 ${nm} joins ${youOr(e?.owner ?? me()) === "you" ? "your roster" : nameOf(e?.owner)}!`, lines: [`${CLASSES[n(e?.heroClass)]?.name ?? ""} #${e?.heroId}, level 1.`] });
          name.input.value = "";
          avail.replaceChildren("type a name");
          return r;
        }, { kind: "gold", xp: 50, sound: "launch" }),
      ),
    ),
  );

  // the pot
  const fund = amount("Amount", "10000000", "SEND moved from your ledger into the pot");
  const capField = withLimit(
    prefill(amount("Daily cap per hero (SEND)", "200000", "Most SEND one hero may draw a UTC day from gold quests and monsters together (0 turns them off; starts at today's cap)"), () => v("HeroViewFacet", "heroDailyCap")),
    "cap",
  );
  root.append(
    card(
      "🏺",
      "The Kingdom pot",
      note("Every SEND reward in the Kingdom (gold quests, monster bounties, the arena's daily reward) is paid out of this pot and never more than it holds. The shop, crafting and arena fees pay into it. Nothing is minted."),
      region(async () => {
        const [pot, esc, cap] = await Promise.all([v("HeroViewFacet", "heroPot"), v("HeroViewFacet", "heroPotEscrow"), v("HeroViewFacet", "heroDailyCap")]);
        nameEscrow(esc, "🏺 Kingdom pot escrow");
        return h(
          "div.stack",
          tiles([
            { k: "In the pot", v: fmtSend(pot.balance, 0), tip: "SEND available for rewards right now" },
            { k: "Paid in", v: fmtSend(pot.totalFunded, 0), tip: "All SEND ever paid in: the owner's funding plus shop, craft and arena fees" },
            { k: "Paid out", v: fmtSend(pot.totalPaid, 0), tip: "All SEND ever paid out as rewards" },
            { k: "Daily cap per hero", v: fmtSend(cap, 0), tip: "Gold quests and monsters together pay one hero at most this much a UTC day (the arena's daily reward has its own once-a-day rule)" },
          ]),
          h("p.dim", { "data-tip": esc }, `Held by the pot's escrow account ${nameOf(esc)} inside the ledger.`),
        );
      }),
      ownerTools(
        "Fund the pot and set the daily cap",
        fields(fund),
        actions(doBtn("🏺 Fund the pot", "Moves SEND from your ledger into the reward pot (heroFundPot, owner only). It can only leave as rewards.", () => tx("HeroFacet", "heroFundPot", [fund.read()]), { kind: "gold", xp: 30, sound: "coin" })),
        fields(capField),
        actions(doBtn("💰 Set daily cap", "Sets how much SEND one hero may draw a UTC day from quests and monsters (heroSetDailyCap, owner only, up to the contract's limit)", () => tx("HeroFacet", "heroSetDailyCap", [capField.read()]), { kind: "ghost", xp: 15 })),
      ),
    ),
  );

  // the hall
  const filter = keep("hall.filter", choice("Show", [{ value: null, label: "Everyone" }, ...CAST.map((c, i) => ({ value: i, label: `${c.emoji} ${c.name()}` }))], "Show every hero, or only one character's (heroIdsOfRange)"));
  const hall = region(async () => {
    const pickI = filter.read();
    let list = await allHeroes();
    if (pickI !== null && pickI !== undefined) {
      // the heroes on the board (all of them on the practice chain, the newest on the testnet): read their range
      const ids = new Set([...(await v("HeroViewFacet", "heroIdsOfRange", [C.accounts[pickI], BigInt(list[0]?.id ?? 1), BigInt(Math.max(1, list.at(-1)?.id ?? 1))]))].map(n));
      list = list.filter((x) => ids.has(x.id));
    }
    const rec = has("arena") ? await Promise.all(list.map((x) => v("ArenaFacet", "arenaRecord", [BigInt(x.id)]))) : [];
    const rows = list.map((x, i) => ({ ...x, w: rec[i] ? n(rec[i].wins) : 0, l: rec[i] ? n(rec[i].losses) : 0 })).sort((a, b) => b.level - a.level || b.xp - a.xp || b.w - a.w);
    const clock = await v("HeroViewFacet", "heroBlockTime");
    const recruit = [];
    for (const r of rivals()) {
      const mine = await heroesOf(r.addr);
      if (!mine.length && (!NET.testnet || (await castCanCall(r.i)))) recruit.push(r);
    }
    return h(
      "div.stack",
      rows.length
        ? h(
            "div.kd-scroll",
            h(
              "table.t",
              h("thead", h("tr", h("th", "#"), h("th", "Hero"), h("th", "Lv"), h("th", "Held by"), h("th", "Doing"), has("arena") ? h("th.num", "W/L") : null)),
              h(
                "tbody",
                rows.map((x, i) =>
                  h(
                    "tr",
                    h("td", i < 3 ? ["🥇", "🥈", "🥉"][i] : String(i + 1)),
                    h("td", `${classOf(x).emoji} ${x.name}`),
                    h("td.num", String(x.level)),
                    h("td", youOr(x.owner) === "you" ? h("b.good", "you") : nameOf(x.owner)),
                    h("td", statusChip(x.status)),
                    has("arena") ? h("td.num", `${x.w}/${x.l}`) : null,
                  ),
                ),
              ),
            ),
          )
        : empty("Nobody has a hero yet."),
      recruit.length
        ? h(
            "div.stack",
            h("p.dim", NET.testnet ? "These characters have no hero yet. Recruit them as rivals for the arena and buyers for the market: on the testnet each calls one, free, from the cast's drop." : "These characters have no hero yet. Recruit them as rivals for the arena and buyers for the market: each pays the mint price from their own wallet."),
            h("div.row", recruit.map((r) => doBtn(`${r.label} ${NET.testnet ? "calls" : "mints"} a hero`, NET.testnet ? `${r.label} calls a hero from the cast's free drop (heroDropClaim, sent by them)` : `${r.label} mints a hero of their own (heroMint, sent by them)`, async () => (await castMint(r.i)).r, { kind: "ghost", xp: 15, sound: "launch", okText: `${r.label} has a hero` }))),
          )
        : null,
      h("p.note-honest", `Ranked by level, then xp. Chain time: ${new Date(n(clock) * 1000).toLocaleString("en-US")} (heroBlockTime, read on the pending block).`),
    );
  });
  root.append(card("🏛️", "Hall of heroes", fields(filter), hall));
  filter.sel.addEventListener("change", () => refreshAll());
}

// --- the Hero drops panel --------------------------------------------------------------------
export function heroDropPanel(root) {
  const result = resultBox();
  root.append(moneyStrip(), result);
  root.append(
    card(
      "🎁",
      "Hero drops",
      note("A drop is an allowlist: each listed account claims one hero, once. The chain stores only the list's Merkle root; the proofs below are rebuilt from the cast and checked by the contract (heroDropVerify). A drop named Scroll hands out paladins."),
      region(async () => {
        const count = n(await v("HeroDropFacet", "heroDropCount"));
        if (!count) return empty(isOwner() ? "No drops yet. Open one in the owner tools below." : "No drops yet. The diamond's owner opens them.");
        const myLeaf = await v("HeroDropFacet", "heroDropLeaf", [me()]);
        const leafOk = String(myLeaf).toLowerCase() === leafHex(me()).toLowerCase();
        const cards = [];
        for (let id = count; id >= 1; id--) cards.push(await dropCard(id, { leafOk, result }));
        return h("div.grid.kd-grid2", cards);
      }),
    ),
  );

  const dname = text("Drop name", "Founders", 'Its name. Call it "Scroll" to hand out paladins', "Founders");
  const price = amount("Price (ETH)", "0", "ETH per claim, paid to the treasury (0 = free)");
  const list = castPicker("On the allowlist", "Who may claim one hero", [1, 3, 6]);
  const rid = keep("hd.root.id", text("Drop #", "1", "Which drop to change"));
  const rlist = castPicker("New allowlist", "Who may claim from now on (accounts that claimed stay claimed)", [1, 2, 4]);
  root.append(
    ownerTools(
      "Open or change a drop",
      h("h4", "New drop"),
      fields(dname, price),
      list.el,
      actions(
        doBtn("🎁 Open drop", "Builds the Merkle root of the chosen accounts and opens the drop (heroDropCreate, owner only)", () => {
          const who_ = list.read();
          if (!who_.length) throw refuse("Pick at least one account for the allowlist");
          return tx("HeroDropFacet", "heroDropCreate", [merkle(who_).root, dname.read() || "Drop", price.read()]);
        }, { kind: "gold", xp: 30, sound: "cut" }),
      ),
      h("h4", "Change a drop's allowlist"),
      fields(rid),
      rlist.el,
      actions(
        doBtn("📝 Set allowlist", "Replaces the drop's Merkle root (heroDropSetRoot)", () => {
          const who_ = rlist.read();
          if (!who_.length) throw refuse("Pick at least one account, or close the drop");
          return tx("HeroDropFacet", "heroDropSetRoot", [BigInt(rid.read() || 0), merkle(who_).root]);
        }, { kind: "ghost", xp: 20 }),
        doBtn("🔒 Close drop", "Sets the root to 0: nobody can claim (heroDropSetRoot)", () => tx("HeroDropFacet", "heroDropSetRoot", [BigInt(rid.read() || 0), "0x" + "0".repeat(64)]), { kind: "danger", xp: 10 }),
      ),
    ),
  );
}

async function dropCard(id, { leafOk, result }) {
  const d = await v("HeroDropFacet", "heroDropGet", [BigInt(id)]);
  const open = BigInt(d.merkleRoot) !== 0n;
  const scroll = d.name === "Scroll";
  const members = open ? allowlistOf(d.merkleRoot) : null;
  const tree = members ? merkle(members) : null;
  const claimed = await v("HeroDropFacet", "heroDropClaimed", [BigInt(id), me()]);
  const proof = tree?.proof(me()) ?? null;
  const verified = proof ? await v("HeroDropFacet", "heroDropVerify", [BigInt(id), me(), proof]) : false;
  const memberClaims = members ? await Promise.all(members.map((a) => v("HeroDropFacet", "heroDropClaimed", [BigInt(id), a]))) : [];

  let body;
  if (claimed) body = h("div.msg.win", h("h4", "✅ You claimed this drop"), "One hero per account per drop.");
  else if (!open) body = h("div.msg", "This drop is closed.");
  else if (verified) {
    const nm = keep(`hd.name.${id}`, text("Name", "", "3 to 10 characters, unique"));
    const g = keep(`hd.g.${id}`, choice("Look", [{ value: true, label: "♂ Male" }, { value: false, label: "♀ Female" }], "Male or female art"));
    const cls = scroll ? null : keep(`hd.c.${id}`, choice("Class", CLASSES.slice(0, 3).map((c, i) => ({ value: BigInt(i), label: `${c.emoji} ${c.name}` })), "The hero's class"));
    body = h(
      "div.stack",
      h("div.msg.win", h("h4", "🎟️ You're on the list"), `Your proof checks out on chain${leafOk ? "" : " (leaf mismatch: report this)"}.`),
      fields(...[nm, g, cls].filter(Boolean)),
      actions(
        doBtn(scroll ? "🛡️ Claim a paladin" : "🎁 Claim hero", scroll ? "Claims a paladin, 13 in every stat (heroDropClaimPaladin)" : "Claims your hero from this drop (heroDropClaim)", async () => {
          const name = nm.read();
          if (!name) throw refuse("Name your hero first (3 to 10 characters)");
          const eth = await bal(TOKEN.ETH);
          const value = eth >= d.price ? 0n : d.price;
          const r = scroll
            ? await tx("HeroDropFacet", "heroDropClaimPaladin", [BigInt(id), proof, name, g.read()], { value })
            : await tx("HeroDropFacet", "heroDropClaim", [BigInt(id), proof, name, g.read(), cls.read()], { value });
          const e = eventOf(r, "HeroDropClaimed");
          if (e) setActive(e.heroId);
          result.show({ title: `🎁 ${name} claimed from ${d.name}!`, lines: [scroll ? "A paladin: 13 in every stat." : "A new hero for your roster."], celebrate: true });
          return r;
        }, { kind: "gold", xp: 50, sound: "launch" }),
      ),
    );
  } else body = h("div.msg", members ? "You're not on this list." : "This list isn't made of the cast's accounts, so no proof can be built here.");

  const castClaims = members
    ? members
        .map((a, k) => ({ a, i: CAST.findIndex((_, j) => C.accounts[j] === a), done: memberClaims[k] }))
        .filter((x) => x.i >= 0 && x.a !== me() && !x.done && open)
    : [];
  return h(
    `div.card.flat.kd-drop${scroll ? ".gold-card" : ""}`,
    h("div.row.between", h("h3.kd-name", `${scroll ? "📜" : "🎁"} ${d.name || "Drop"} #${id}`), h("div.row", h(`span.chip.${open ? "green" : "red"}`, open ? "Open" : "Closed"), h("span.chip.ice", d.price > 0n ? fmtEth(d.price, 4) : "Free"), h("span.chip", `${n(d.claims)} claimed`))),
    members ? h("div.row.kd-who", h("span.kicker", "On the list"), members.map((a, k) => h(`span.chip${memberClaims[k] ? ".green" : ""}`, { "data-tip": memberClaims[k] ? "Has claimed" : "Hasn't claimed yet" }, `${nameOf(a)}${memberClaims[k] ? " ✓" : ""}`))) : null,
    body,
    castClaims.length
      ? h(
          "div.row",
          castClaims.map((x) =>
            doBtn(`${who(x.i)} claims`, `${who(x.i)} claims their hero from this drop with their own proof`, async () => {
              castCanPay(x.i, d.price, "this drop"); // on the testnet the cast live on pocket money
              const nm = await freeName(["Hero", "Rocket", "Grabby", "Jitters", "Gemstone", "Hayseed", "Merlina", "Hodlpepe"][x.i] ?? "Hero");
              const p = merkle(members).proof(x.a);
              return scroll ? castTx(x.i, "HeroDropFacet", "heroDropClaimPaladin", [BigInt(id), p, nm, true], { value: d.price }) : castTx(x.i, "HeroDropFacet", "heroDropClaim", [BigInt(id), p, nm, true, 0n], { value: d.price });
            }, { kind: "ghost", xp: 10, sound: "launch" }),
          ),
        )
      : null,
  );
}
