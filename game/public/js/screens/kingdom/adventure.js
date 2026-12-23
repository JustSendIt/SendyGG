// Training, quests, monsters and the arena: everything the active hero does
// against the clock, with honest timers from the chain and results read from
// each transaction's events.
import { btn, confetti } from "../../ui.js";
import { actions, amount, card, choice, empty, eventOf, fields, fmtSend, h, integer, isOwner, moneyStrip, note, ownerTools as kitOwnerTools, span, text, tiles, TOKEN, SEND_UNIT, bal } from "../kit.js";
import {
  C,
  active,
  agoText,
  castFund,
  castMint,
  castTx,
  chainNow,
  classOf,
  facts,
  has,
  heroById,
  heroBar,
  heroName,
  heroesOf,
  keep,
  me,
  monsterEmoji,
  n,
  nameEscrow,
  nameOf,
  nowSync,
  potChip,
  potWarning,
  region,
  resultBox,
  rivals,
  statusChip,
  statusOf,
  timer,
  treasureEmoji,
  tx,
  v,
  who,
  youOr,
  doBtn,
  refuse,
  capChip,
  prefill,
  withLimit,
  whenSettleable,
  heroWindow,
} from "./common.js";
import { sleep } from "../../helpers.js";
/** The owner tools, or nothing for anyone else (kit.js returns null then, which append() would draw as "null"). */
const ownerTools = (...a) => kitOwnerTools(...a) ?? "";

const noHero = (what) => empty(`Pick or mint a hero to ${what}.`);
const busyLine = (hero) => h("div.msg", `${hero.name} is busy: ${statusOf(hero.status).t.toLowerCase()}.`);

// --- training -------------------------------------------------------------------------------
export function trainPanel(root) {
  const result = resultBox();
  root.append(heroBar({ what: "training" }), result);
  root.append(
    region(async () => {
      const { hero } = await active();
      if (!hero) return noHero("train");
      const id = BigInt(hero.id);
      const [p, cfg, hs, ms] = await Promise.all([v("TrainFacet", "trainPreview", [id]), v("TrainFacet", "trainConfig"), v("TrainFacet", "trainHealthStart", [id]), v("TrainFacet", "trainManaStart", [id])]);
      const now = nowSync();
      const s = n(hero.status);

      let restBody;
      if (s === 1) {
        const ready = now >= n(p.healthReadyAt);
        restBody = [
          h("div.row", h("span.chip.ice", `🛌 Resting since ${agoText(hs)}`), timer(p.healthReadyAt)),
          actions(endRest(hero, ready, result)),
        ];
      } else if (s === 0) {
        const full = hero.currentHealth >= hero.health;
        restBody = [
          full ? h("span.chip.green", "❤️ Full health") : h("span.chip", `${hero.health - hero.currentHealth} health to heal`),
          actions(
            doBtn(full ? "🛌 Rest (full health)" : "🛌 Rest", `Starts a ${n(p.healthTime)}-second rest: +${n(cfg.healthGain)} health (trainStartHealth)`, () => tx("TrainFacet", "trainStartHealth", [id]), { kind: full ? "ghost" : "primary", wait: full, xp: 15, sound: "time" }),
          ),
        ];
      } else restBody = [busyLine(hero)];

      let manaBody;
      if (s === 3) {
        const ready = now >= n(p.manaReadyAt);
        manaBody = [h("div.row", h("span.chip.ice", `🧘 Meditating since ${agoText(ms)}`), timer(p.manaReadyAt)), actions(endMana(hero, ready, result))];
      } else if (s === 0) {
        const full = hero.mana >= hero.maxMana;
        const cooling = n(p.nextManaAt) > now;
        manaBody = [
          h("div.row", full ? h("span.chip.green", "🔮 Full mana") : h("span.chip", `${hero.maxMana - hero.mana} mana to restore`), cooling ? timer(p.nextManaAt, { before: "next session in " }) : null),
          actions(
            doBtn(full ? "🧘 Meditate (full mana)" : "🧘 Meditate", `Starts a ${span(n(cfg.manaTime))} meditation: +${n(cfg.manaGain)} mana (trainStartMana)`, () => tx("TrainFacet", "trainStartMana", [id]), { kind: full || cooling ? "ghost" : "primary", wait: full || cooling, xp: 15, sound: "time" }),
          ),
        ];
      } else manaBody = [busyLine(hero)];

      return h(
        "div.grid.kd-grid2",
        card(
          "🛌",
          "Rest",
          note(`+${n(cfg.healthGain)} health a session. A session takes ${n(cfg.healthBaseTime)} seconds less the hero's agility, at least ${n(cfg.healthMinTime)}: ${n(p.healthTime)} s for ${hero.name}.`),
          h("div.kd-meters", { style: { marginBottom: "0.6rem" } }, h("div.kd-meter", h("span.kd-meter-k", "❤️ HP"), h("div.bar.red", h("i", { style: { width: `${(100 * hero.currentHealth) / Math.max(1, hero.health)}%` } })), h("b.kd-meter-v", `${hero.currentHealth}/${hero.health}`))),
          restBody,
        ),
        card(
          "🧘",
          "Meditate",
          note(`+${n(cfg.manaGain)} mana a session of ${span(n(cfg.manaTime))}. The next one can start ${n(cfg.manaCooldown)} s after the last ended.`),
          h("div.kd-meters", { style: { marginBottom: "0.6rem" } }, h("div.kd-meter", h("span.kd-meter-k", "🔮 MP"), h("div.bar.ice", h("i", { style: { width: `${(100 * hero.mana) / Math.max(1, hero.maxMana)}%` } })), h("b.kd-meter-v", `${hero.mana}/${hero.maxMana}`))),
          manaBody,
        ),
      );
    }),
  );
  root.append(card("🐴", "Your stable", note("Every hero you hold, and when each one is free again."), region(stable)));
}

function endRest(hero, ready, result) {
  return doBtn(ready ? "☀️ Wake up" : "☀️ Wake up (not yet)", "Ends the rest and adds the health (trainEndHealth)", async () => {
    const r = await tx("TrainFacet", "trainEndHealth", [BigInt(hero.id)]);
    const e = eventOf(r, "TrainHealthEnded");
    result.show({ title: `☀️ ${hero.name} is rested`, lines: [`Health is now ${e?.currentHealth ?? "?"} of ${hero.health}.`] });
    return r;
  }, { kind: ready ? "gold" : "ghost", wait: !(ready), xp: 25, quest: "train", sound: "powerup" });
}
function endMana(hero, ready, result) {
  return doBtn(ready ? "🌅 End meditation" : "🌅 End meditation (not yet)", "Ends the session and adds the mana (trainEndMana)", async () => {
    const r = await tx("TrainFacet", "trainEndMana", [BigInt(hero.id)]);
    const e = eventOf(r, "TrainManaEnded");
    result.show({ title: `🌅 ${hero.name} meditated`, lines: [`Mana is now ${e?.mana ?? "?"} of ${hero.maxMana}.`] });
    return r;
  }, { kind: ready ? "gold" : "ghost", wait: !(ready), xp: 25, quest: "train", sound: "powerup" });
}

async function stable() {
  const heroes = await heroesOf();
  if (!heroes.length) return empty("No heroes yet.");
  const rows = await Promise.all(
    heroes.map(async (x) => {
      const id = BigInt(x.id);
      const s = n(x.status);
      let when = null;
      if (s === 1 || s === 3) {
        const p = await v("TrainFacet", "trainPreview", [id]);
        when = s === 1 ? p.healthReadyAt : p.manaReadyAt;
      } else if ((s === 2 || s === 5) && has("quest")) {
        const p = await v("QuestFacet", "questPreview", [id]);
        when = s === 2 ? p.goldReadyAt : p.gemReadyAt;
      }
      return { x, when };
    }),
  );
  return h(
    "div.kd-scroll",
    h(
      "table.t",
      h("thead", h("tr", h("th", "Hero"), h("th", "Doing"), h("th.num", "HP"), h("th.num", "MP"), h("th", "Free"))),
      h(
        "tbody",
        rows.map(({ x, when }) =>
          h("tr", h("td", `${classOf(x).emoji} ${x.name}`), h("td", statusChip(x.status)), h("td.num", `${x.currentHealth}/${x.health}`), h("td.num", `${x.mana}/${x.maxMana}`), h("td", when ? timer(when, { done: "✅ done: collect it" }) : n(x.status) === 0 ? "now" : "—")),
        ),
      ),
    ),
  );
}

// --- quests -------------------------------------------------------------------------------------
export function questPanel(root) {
  const result = resultBox();
  root.append(heroBar({ what: "questing" }), region(async () => (await potWarning()) ?? h("span")), result);

  // what the active hero is doing
  root.append(
    region(async () => {
      const { hero } = await active();
      if (!hero) return h("span");
      const id = BigInt(hero.id);
      const p = await v("QuestFacet", "questPreview", [id]);
      const s = n(hero.status);
      if (s === 2) {
        const q = await v("QuestFacet", "questGoldAt", [p.goldQuestId]);
        const started = await v("QuestFacet", "questGoldStart", [id, p.goldQuestId]);
        const ready = nowSync() >= n(p.goldReadyAt);
        return card(
          "🗺️",
          `${hero.name} is on: ${q.name}`,
          h("div.row", h("span.chip", `Set out ${agoText(started)}`), timer(p.goldReadyAt, { before: "back in ", done: "✅ back: collect the reward" }), h("span.chip.green", `Reward ${fmtSend(q.reward, 0)}`)),
          actions(
            doBtn(ready ? "🏁 Collect reward" : "🏁 Collect (not back yet)", "Ends the quest: the hero takes the damage and the pot pays the reward (questEndGold)", async () => {
              const r = await tx("QuestFacet", "questEndGold", [id, p.goldQuestId]);
              const e = eventOf(r, "QuestGoldEnded");
              const paid = e?.paid ?? 0n;
              result.show({
                tone: paid > 0n ? "win" : "warn",
                title: paid > 0n ? `🏁 ${q.name}: +${fmtSend(paid)}` : `🏁 ${q.name} done, but the pot paid nothing`,
                lines: [`Reward ${fmtSend(e?.reward ?? 0n)}, paid ${fmtSend(paid)} from the pot${paid < (e?.reward ?? 0n) ? ` (capped by the pot or ${hero.name}'s daily SEND cap; the unpaid part went back to the quest's budget)` : ""}.`, `${hero.name} lost ${e?.damage ?? "?"} health.`],
                celebrate: paid > 0n,
              });
              return r;
            }, { kind: ready ? "gold" : "ghost", wait: !(ready), xp: 40, quest: "quest", sound: "cashout" }),
          ),
        );
      }
      if (s === 5) {
        const started = await v("QuestFacet", "questGemStart", [id]);
        const ready = nowSync() >= n(p.gemReadyAt);
        return card(
          "💎",
          `${hero.name} is on a gem quest`,
          h("div.row", h("span.chip", `Set out ${agoText(started)}`), timer(p.gemReadyAt, { before: "back in ", done: "✅ back: collect the gem" })),
          actions(
            doBtn(ready ? "💎 Collect gem" : "💎 Collect (not back yet)", "Ends the gem quest and mints the gem treasure (questEndGem)", async () => {
              const r = await tx("QuestFacet", "questEndGem", [id]);
              const e = eventOf(r, "QuestGemEnded");
              const got = n(e?.amount);
              const name = got && has("treasure") ? (await v("TreasureFacet", "treasureSchema", [e.schemaId])).name : "Gem";
              result.show({ tone: got ? "win" : "warn", title: got ? `💎 +${got} ${name}!` : "💎 Back, but this world's gem quests give no treasure", lines: [got ? "It's in your treasure vault." : "The owner sets the gem treasure in the quest owner tools."], celebrate: got > 0 });
              return r;
            }, { kind: ready ? "gold" : "ghost", wait: !(ready), xp: 35, quest: "quest", sound: "coin" }),
          ),
        );
      }
      return h("span");
    }),
  );

  // the board
  root.append(
    card(
      "📜",
      "Quest board",
      note("Gold quests pay SEND from the Kingdom pot when the hero comes back, up to what is left of the hero's daily SEND cap. A run's time, damage and reward are fixed when it sets out. Health must stay above the quest's damage to set out; defense softens the hit."),
      region(async () => {
        const [{ hero }, all, cfg, count] = await Promise.all([active(), v("QuestFacet", "questGoldAll"), v("QuestFacet", "questConfig"), v("QuestFacet", "questGoldCount")]);
        if (!n(count)) return empty("No quests on the board yet.");
        const rows = await Promise.all(
          [...all].map(async (q) => {
            if (!hero) return { q };
            const [dmg, time] = await Promise.all([v("QuestFacet", "questGoldDamage", [BigInt(hero.id), q.id]), v("QuestFacet", "questGoldTime", [BigInt(hero.id), q.id])]);
            return { q, dmg: n(dmg), time: n(time) };
          }),
        );
        return h(
          "div.stack",
          h("div.row", potChip(cfg.pot), h("span.chip", `${n(count)} quests`), hero ? await capChip(hero.id, hero.name) : null),
          h(
            "div.grid.kd-grid",
            rows.map(({ q, dmg, time }) => {
              const runs = q.reward > 0n ? q.maxReward / q.reward : 0n;
              const issues = [];
              if (hero) {
                if (hero.level < n(q.level)) issues.push(`needs level ${q.level}`);
                if (hero.currentHealth <= n(q.damage)) issues.push(`needs more than ${q.damage} health`);
                if (n(hero.status) !== 0) issues.push(statusOf(hero.status).t.toLowerCase());
                if (q.maxReward < q.reward) issues.push("budget spent");
              }
              return h(
                "div.card.flat.kd-quest",
                h("div.row.between", h("h3.kd-name", `🗺️ ${q.name}`), h("span.chip.green", { "data-tip": "SEND paid from the pot when the hero comes back (never more than the pot holds)" }, `+${fmtSend(q.reward, 0)}`)),
                facts([
                  ["Min level", String(q.level)],
                  ["Hits for", hero ? `${dmg} (of ${q.damage})` : String(q.damage), "Damage after the hero's defense, at least 1"],
                  ["Takes", hero ? span(time) : span(n(q.time)), "The quest's time, shortened by agility"],
                  ["Budget left", `${fmtSend(q.maxReward, 0)} · ${runs} runs`, "SEND this quest may still pay in total; each start reserves one reward"],
                ]),
                issues.length ? h("div.row", issues.map((t) => h("span.chip.red", t))) : null,
                hero
                  ? actions(
                      doBtn(`🗺️ Send ${hero.name}`, `Starts this gold quest (questStartGold)`, () => tx("QuestFacet", "questStartGold", [BigInt(hero.id), q.id]), { kind: issues.length ? "ghost" : "primary", wait: issues.length, xp: 30, quest: "quest", sound: "launch" }),
                    )
                  : null,
              );
            }),
          ),
        );
      }),
    ),
  );

  // gem quests
  root.append(
    card(
      "💎",
      "Gem quests",
      region(async () => {
        const [{ hero }, cfg] = await Promise.all([active(), v("QuestFacet", "questConfig")]);
        let tName = "nothing";
        let have = null;
        if (n(cfg.gemTreasure) && has("treasure")) {
          const t = await v("TreasureFacet", "treasureSchema", [cfg.gemTreasure]);
          tName = `${treasureEmoji(t.name)} ${t.name}`;
          have = await bal(t.ledgerId);
        } else if (n(cfg.gemTreasure)) tName = `treasure #${cfg.gemTreasure}`;
        const lines = [note(`A gem quest takes ${cfg.gemBaseTime} seconds less the hero's agility (at least ${cfg.gemMinTime}) and brings back ${cfg.gemReward} × ${tName}. The next one can start that long after the last came home.`)];
        if (have !== null) lines.push(h("div.row", h("span.chip.ice", `You hold ${have} × ${tName}`)));
        if (!hero) return h("div.stack", lines);
        const p = await v("QuestFacet", "questPreview", [BigInt(hero.id)]);
        const last = await v("QuestFacet", "questGemCooldown", [BigInt(hero.id)]);
        const cooling = n(p.nextGemAt) > nowSync() && n(last) > 0;
        return h(
          "div.stack",
          lines,
          h("div.row", h("span.chip", `${span(n(p.gemTime))} for ${hero.name}`), h("span.chip", `Last came home ${agoText(last)}`), cooling ? timer(p.nextGemAt, { before: "next in " }) : h("span.chip.green", "ready")),
          actions(doBtn(`💎 Gem quest with ${hero.name}`, "Starts a gem quest (questStartGem)", () => tx("QuestFacet", "questStartGem", [BigInt(hero.id)]), { kind: cooling || n(hero.status) !== 0 ? "ghost" : "primary", wait: cooling || n(hero.status) !== 0, xp: 30, quest: "quest", sound: "launch" })),
        );
      }),
    ),
  );

  // owner
  const qn = text("Name", "Dragon's Lair", "The quest's name on the board");
  // defaults start from quest #1 on chain (Village Errands in a fresh world)
  const qr = withLimit(prefill(amount("Reward (SEND)", "50000", "SEND paid per run, from the pot"), async () => (await v("QuestFacet", "questGoldAt", [1n])).reward), "reward");
  const qb = prefill(amount("Budget (SEND)", "50000000", "The most SEND this quest pays in total"), async () => (await v("QuestFacet", "questGoldAt", [1n])).maxReward);
  const ql = integer("Min level", "2", "Lowest hero level that may go");
  const qd = integer("Damage", "6", "Health it costs, before defense");
  const qt = integer("Time (s)", "300", "Seconds it takes, before agility (at most 7 days)");
  const eid = integer("Quest #", "1", "Which quest to edit");
  const gem = integer("Gem treasure #", "1", "Treasure id a gem quest gives (0 = none)");
  root.append(
    ownerTools(
      "Quest board settings",
      h("h4", "New or edited quest"),
      fields(qn, qr, qb, ql, qd, qt),
      actions(
        doBtn("📜 Post quest", "Adds a gold quest to the board (questCreateGold)", () => tx("QuestFacet", "questCreateGold", [qr.read(), qb.read(), ql.read(), qd.read(), qt.read(), qn.read() || "Quest"]), { kind: "gold", xp: 25 }),
      ),
      fields(eid),
      actions(
        btn("📥 Load quest", "Fills the fields above from the quest on chain (questGoldAt)", async () => {
          const q = await v("QuestFacet", "questGoldAt", [eid.read()]).catch(() => null);
          if (!q) return;
          qn.input.value = q.name;
          qr.input.value = String(Number(q.reward / SEND_UNIT));
          qb.input.value = String(Number(q.maxReward / SEND_UNIT));
          ql.input.value = String(q.level);
          qd.input.value = String(q.damage);
          qt.input.value = String(q.time);
        }),
        doBtn("💾 Save edits", "Rewrites quest # with the fields above, e.g. to refill its budget (questEditGold)", () => tx("QuestFacet", "questEditGold", [eid.read(), qr.read(), qb.read(), ql.read(), qd.read(), qt.read(), qn.read() || "Quest"]), { kind: "ghost", xp: 20 }),
      ),
      h("h4", "Gem quest treasure"),
      fields(gem),
      actions(doBtn("💎 Set gem treasure", "Sets which treasure a gem quest brings back (questSetGemTreasure)", () => tx("QuestFacet", "questSetGemTreasure", [gem.read()]), { kind: "ghost", xp: 15 })),
    ),
  );
}

// --- monsters ------------------------------------------------------------------------------------
const KINDS = [
  { id: 0, name: "Basic", count: "monsterBasicCount", at: "monsterBasicAt", fight: "monsterFightBasic", blurb: "Your power is the higher of strength and magic. It must reach the monster's hp." },
  { id: 1, name: "Magic", count: "monsterMagicCount", at: "monsterMagicAt", fight: "monsterFightMagic", blurb: "Magic must reach their hp, and each fight spends mana. Staked SEND adds xp." },
  { id: 2, name: "Treasure", count: "monsterTreasureCount", at: "monsterTreasureAt", fight: "monsterFightTreasure", blurb: "Basic fights with a luck meter: each win adds the monster's drop chance, and at 100 the win drops a treasure. No dice: keep winning and it always comes." },
];

export function monsterPanel(root) {
  const result = resultBox();
  root.append(
    moneyStrip(),
    heroBar({ what: "the bestiary" }),
    region(async () => {
      const { hero } = await active();
      const warn = await potWarning();
      const cap = hero ? await capChip(hero.id, hero.name) : null;
      return h("div.stack", warn, cap ? h("div.row", h("span.kicker", `${hero.name}'s SEND today`), cap) : null);
    }),
    result,
  );
  for (const k of KINDS) {
    root.append(card(["👾", "🔮", "💰"][k.id], `${k.name} monsters`, note(k.blurb), region(() => bestiary(k, result))));
  }
  root.append(
    card(
      "🪙",
      "Magic stake",
      region(async () => {
        const { hero } = await active();
        const [unit, total] = await Promise.all([v("MonsterFacet", "monsterStakeUnit"), v("MonsterFacet", "monsterStakedSend")]);
        const lines = [note(`Each ${fmtSend(unit, 0)} staked on a hero adds 1 xp to every magic fight it wins. A stake stays locked for 7 days after the hero's last stake; then unstaking refunds it, one unit at a time.`), tiles([{ k: "Staked by everyone", v: fmtSend(total, 0) }])];
        if (!hero) return h("div.stack", lines);
        const [st, unlockAt] = await Promise.all([v("MonsterFacet", "monsterStakeOf", [BigInt(hero.id)]).then(n), v("MonsterFacet", "monsterStakeUnlockAt", [BigInt(hero.id)]).then(n)]);
        const locked = unlockAt > nowSync();
        return h(
          "div.stack",
          lines,
          h(
            "div.row",
            h("span.chip.gold", `${hero.name}: ${st} unit${st === 1 ? "" : "s"} (+${st} xp per magic fight)`),
            st ? (locked ? timer(unlockAt, { before: "🔒 unlocks in ", done: "🔓 unlocked", tip: "A stake can be withdrawn 7 days after the hero's last stake (monsterStakeUnlockAt)" }) : h("span.chip.green", "🔓 can be withdrawn")) : null,
          ),
          actions(
            doBtn(`🪙 Stake ${fmtSend(unit, 0)}`, "Locks one stake unit of SEND on the hero for at least 7 days (monsterStake); each new stake restarts the lock", () => tx("MonsterFacet", "monsterStake", [BigInt(hero.id)]), { kind: "gold", xp: 20, sound: "coin" }),
            doBtn("↩️ Unstake one", "Refunds one stake unit to you, 7 days after the last stake (monsterUnstake)", () => tx("MonsterFacet", "monsterUnstake", [BigInt(hero.id)]), { kind: "ghost", wait: !st || locked, xp: 10, sound: "coin" }),
          ),
        );
      }),
    ),
  );

  // owner
  const kind = choice("Kind", KINDS.map((k) => ({ value: k.id, label: k.name })), "Basic, magic or treasure monster");
  const mn = text("Name", "Cave Bat", "Its name in the bestiary");
  const mx = integer("xp", "2", "xp a win gives");
  const ms = withLimit(amount("SEND reward", "0", "SEND paid from the pot per win, capped by each hero's daily cap"), "reward");
  const md = integer("Damage", "4", "Health it costs, before defense");
  const mh = integer("hp", "8", "Power (or magic) needed to beat it");
  const mc = integer("Cooldown (s)", "120", "Seconds before the same hero may fight it again, before agility");
  const mm = integer("Mana cost", "1", "Magic monsters only: mana a fight spends");
  const mt = integer("Treasure #", "2", "Treasure monsters only: the treasure it drops");
  const mp = integer("Luck per win", "20", "Treasure monsters only: luck each win adds (0 to 100); a treasure drops at 100");
  const mu = text("Picture URL", "", "Optional image link");
  const mid = integer("Monster #", "1", "Which monster to edit");
  const struct = () => {
    const k = kind.read();
    const base = { id: 0n, xpReward: mx.read(), sendReward: ms.read(), damage: md.read(), hp: mh.read(), cooldown: mc.read() };
    if (k === 0) return { ...base, name: mn.read() || "Monster", uri: mu.read() };
    if (k === 1) return { ...base, cost: mm.read(), name: mn.read() || "Monster", uri: mu.read() };
    return { ...base, treasureSchemaId: mt.read(), dropChance: mp.read(), name: mn.read() || "Monster", uri: mu.read() };
  };
  const createFn = () => ["monsterCreateBasic", "monsterCreateMagic", "monsterCreateTreasure"][kind.read()];
  const editFn = () => ["monsterEditBasic", "monsterEditMagic", "monsterEditTreasure"][kind.read()];
  root.append(
    ownerTools(
      "Bestiary settings",
      fields(kind, mn, mx, ms, md, mh, mc, mm, mt, mp, mu),
      actions(doBtn("👾 Add monster", "Adds the monster to the bestiary (monsterCreateBasic / Magic / Treasure)", () => tx("MonsterAdminFacet", createFn(), [struct()]), { kind: "gold", xp: 25 })),
      fields(mid),
      actions(
        btn("📥 Load monster", "Fills the fields from the monster on chain", async () => {
          const m = await v("MonsterFacet", KINDS[kind.read()].at, [mid.read()]).catch(() => null);
          if (!m) return;
          mn.input.value = m.name;
          mx.input.value = String(m.xpReward);
          ms.input.value = String(Number(m.sendReward / SEND_UNIT));
          md.input.value = String(m.damage);
          mh.input.value = String(m.hp);
          mc.input.value = String(m.cooldown);
          if (kind.read() === 1) mm.input.value = String(m.cost);
          if (kind.read() === 2) {
            mt.input.value = String(m.treasureSchemaId);
            mp.input.value = String(m.dropChance);
          }
          mu.input.value = m.uri;
        }),
        doBtn("💾 Save monster", "Rewrites monster # of the chosen kind (monsterEditBasic / Magic / Treasure)", () => tx("MonsterAdminFacet", editFn(), [mid.read(), struct()]), { kind: "ghost", xp: 20 }),
      ),
    ),
  );
}

async function bestiary(k, result) {
  const { hero } = await active();
  const count = n(await v("MonsterFacet", k.count));
  if (!count) return empty(`No ${k.name.toLowerCase()} monsters yet.`);
  const now = nowSync();
  const cards = [];
  for (let i = 1; i <= count; i++) {
    const id = BigInt(i);
    const m = await v("MonsterFacet", k.at, [id]);
    let pv = null;
    let last = 0;
    if (hero) [pv, last] = await Promise.all([v("MonsterFacet", "monsterPreview", [BigInt(k.id), BigInt(hero.id), id]), v("MonsterFacet", "monsterLastFight", [BigInt(k.id), BigInt(hero.id), id])]);
    let drop = null;
    let luck = null;
    if (k.id === 2) {
      const t = has("treasure") ? await v("TreasureFacet", "treasureSchema", [m.treasureSchemaId]).catch(() => null) : null;
      drop = t ? `${treasureEmoji(t.name)} ${t.name}` : `treasure #${m.treasureSchemaId}`;
      if (hero) luck = n(await v("MonsterFacet", "monsterTreasureLuck", [BigInt(hero.id), id]));
    }
    const issues = [];
    let ready = true;
    if (pv) {
      if (!pv.idle) issues.push(h("span.chip.red", statusOf(hero.status).t.toLowerCase()));
      if (!pv.strongEnough) issues.push(h("span.chip.red", `too strong: ${pv.power}/${pv.hp} power`));
      if (!pv.healthy) issues.push(h("span.chip.red", `you'd fall: ${hero.currentHealth} hp vs ${pv.damage} damage`));
      if (!pv.enoughMana) issues.push(h("span.chip.red", `needs ${pv.manaCost} mana`));
      ready = now >= n(pv.readyAt) || !n(last);
      if (!ready) issues.push(timer(pv.readyAt, { before: "again in " }));
    }
    const good = pv && !issues.length;
    cards.push(
      h(
        `div.card.flat.kd-mon${good ? ".is-ready" : ""}`,
        h("div.row", h("span.kd-mon-face", { "aria-hidden": "true" }, monsterEmoji(m.name, k.id)), h("div", h("h3.kd-name", m.name), h("span.dim", `${k.name} #${i}`))),
        h(
          "div.row.kd-chips",
          h("span.chip", { "data-tip": k.id === 1 ? "Magic needed to beat it" : "Power (strength or magic) needed to beat it" }, `❤️ ${m.hp} hp`),
          h("span.chip", { "data-tip": "Health it costs your hero (after defense)" }, `💥 ${pv ? pv.damage : m.damage}`),
          h("span.chip", { "data-tip": "Cooldown before the same hero fights it again (after agility)" }, `⏱ ${span(n(pv ? pv.wait : m.cooldown))}`),
          h("span.chip.gold", { "data-tip": "xp a win gives (magic: plus the hero's stake)" }, `⭐ ${pv ? pv.xp : m.xpReward} xp`),
          m.sendReward > 0n ? h("span.chip.green", { "data-tip": "SEND a win pays from the pot, capped to what the pot holds and to what is left of the hero's daily cap" }, `💰 ${fmtSend(m.sendReward, 0)}`) : null,
          k.id === 1 ? h("span.chip.ice", { "data-tip": "Mana a fight spends" }, `🔮 ${m.cost} mana`) : null,
          drop ? h("span.chip.gold", { "data-tip": `Each win adds ${m.dropChance} luck; at 100 the win drops one ${drop}` }, `🎁 +${m.dropChance} luck → ${drop}`) : null,
        ),
        luck !== null
          ? h(
              "div.kd-luck",
              { "data-tip": `${hero.name}'s luck meter against ${m.name} (monsterTreasureLuck): it never resets except by dropping` },
              h("div.kd-meter", h("span.kd-meter-k", "🍀 Luck"), h("div.bar.gold", h("i", { style: { width: `${Math.min(100, luck)}%` } })), h("b.kd-meter-v", `${luck}/100`)),
              h("span.dim", luck + n(m.dropChance) >= 100 ? `The next win drops ${drop}!` : `${Math.ceil((100 - luck) / Math.max(1, n(m.dropChance)))} more wins to a drop.`),
            )
          : null,
        hero ? h("p.dim", `Last fought ${agoText(last)}.`) : null,
        issues.length ? h("div.row", issues) : null,
        hero
          ? actions(
              doBtn(`⚔️ Fight with ${hero.name}`, `${hero.name} fights ${m.name} (${k.fight})`, async () => {
                const r = await tx("MonsterFacet", k.fight, [BigInt(hero.id), id]);
                const e = eventOf(r, "MonsterFought");
                const dropped = n(e?.treasures) > 0;
                result.show({
                  title: `⚔️ ${hero.name} beat ${m.name}!${dropped ? " 🎁 A treasure dropped!" : ""}`,
                  lines: [
                    `+${e?.xp ?? "?"} xp, −${e?.damage ?? "?"} health.`,
                    (e?.reward ?? 0n) > 0n ? `+${fmtSend(e.paid)} from the pot${e.paid < e.reward ? ` (it pays ${fmtSend(e.reward)}; the rest was over the pot or ${hero.name}'s daily cap)` : ""}.` : null,
                    dropped ? `${drop} is in your vault.` : k.id === 2 ? `Luck +${m.dropChance}: no drop yet.` : null,
                  ],
                  celebrate: true,
                });
                return r;
              }, { kind: good ? "primary" : "ghost", wait: !(good), xp: 30, quest: "fight-win", sound: "hit" }),
            )
          : null,
      ),
    );
  }
  return h("div.grid.kd-grid", cards);
}

// --- the arena ----------------------------------------------------------------------------------
// A fight is two transactions: the challenge escrows the wager and fixes both
// heroes' numbers; the settlement, in any later block, rolls the dice from the
// challenge block's hash (which nobody could see when challenging). The panel
// settles right after a challenge, and shows any challenge still waiting.
const ARENA_KINDS = [
  { id: 0, name: "Basic", count: "arenaBasicCount", at: "arenaBasicAt", enter: "arenaEnterBasic", fight: "arenaFightBasic", settle: "arenaSettleBasic", leave: "arenaLeaveBasic", emoji: "🥊" },
  { id: 1, name: "Hill", count: "arenaHillCount", at: "arenaHillAt", enter: "arenaEnterHill", fight: "arenaFightHill", settle: "arenaSettleHill", leave: "arenaLeaveHill", emoji: "⛰️" },
];

/** The cast for arena play, Merlina (who loves the arena) first. */
const ARENA_ORDER = [6, 1, 4, 2, 7, 3, 5];
const arenaRivals = () => rivals().sort((a, b) => ARENA_ORDER.indexOf(a.i) - ARENA_ORDER.indexOf(b.i)).slice(0, 4);

/** A rival's idle hero, minting one for them first if they have none. */
async function rivalHero(i) {
  let mine = await heroesOf(C.accounts[i]);
  if (!mine.length) {
    await castMint(i);
    mine = await heroesOf(C.accounts[i]);
  }
  const idle = mine.find((x) => n(x.status) === 0);
  if (!idle) throw refuse(`${who(i)} has no idle hero right now`);
  return idle;
}

async function fightReport(r, kind, myHeroIds, result, challengerId = 0) {
  const e = eventOf(r, "ArenaFought");
  if (!e) return;
  const expired = eventOf(r, "ArenaChallengeExpired");
  const won = myHeroIds.has(n(e.winnerId));
  const lost = myHeroIds.has(n(e.loserId));
  if (expired) {
    result.show({
      tone: won ? "win" : lost ? "bust" : "warn",
      title: `⌛ The challenge expired: ${heroName(e.winnerId)} keeps the arena`,
      lines: [`It waited more than 256 blocks, so its dice can no longer be read. The host wins without a fight and ${heroName(e.loserId)} forfeits its wager.`],
      celebrate: won,
    });
    return;
  }
  const cfg = await v("ArenaFacet", "arenaConfig");
  const lo = n(cfg.rollBase);
  const hi = lo + n(cfg.rollSpan) - 1;
  result.show({
    tone: won ? "win" : lost ? "bust" : "warn",
    title: won ? `🏆 ${heroName(e.winnerId)} wins!` : lost ? `💥 ${heroName(e.loserId)} lost to ${heroName(e.winnerId)}` : `${heroName(e.winnerId)} beat ${heroName(e.loserId)}`,
    lines: [
      `Challenger hit for ${e.challengerAttack}, host hit for ${e.hostAttack} (attack = strength × a ${lo}–${hi}% roll from the challenge block's hash, less defense).`,
      n(kind) === 1 && challengerId ? (n(e.winnerId) === n(challengerId) ? `${heroName(e.winnerId)} takes the hill, with its stake.` : `${heroName(e.winnerId)} holds the hill.`) : null,
      e.fee > 0n ? `${fmtSend(e.fee)} went to the Kingdom pot as the fight fee.` : null,
    ],
    celebrate: won,
  });
}

/** Settles arena `arenaId` (as the player, or as cast member `as`), with a short dice beat first. */
async function settle(k, arenaId, { as = null, result, mineIds, beat = true }) {
  if (beat) {
    result.show({ tone: "warn", title: "🎲 The dice are rolling…", lines: ["The roll comes from the challenge block's hash, which didn't exist when the challenge was sent. Settling it in the next block."] });
    await sleep(900);
  }
  const c = await v("ArenaFacet", "arenaChallengeOf", [BigInt(k.id), BigInt(arenaId)]);
  // on Robinhood Chain block.number is the parent chain's block (~12 s): the settle waits for the next one
  const r = await whenSettleable(() => (as == null ? tx("ArenaFacet", k.settle, [arenaId], { label: `Settle ${k.name.toLowerCase()} arena #${arenaId}` }) : castTx(as, "ArenaFacet", k.settle, [arenaId], { label: `settles ${k.name.toLowerCase()} arena #${arenaId}` })), {
    onWait: ({ now, from }) => result.show({ tone: "warn", title: "🎲 Waiting for the next block…", lines: [`The dice come from the challenge block's hash, so the fight settles from block ${from}. On Robinhood Chain block.number is the parent chain's block, about 12 s apart: it is at ${now}.`] }),
  });
  await fightReport(r, k.id, mineIds, result, c.challengerId);
  return r;
}

export function arenaPanel(root) {
  const result = resultBox();
  root.append(moneyStrip(), heroBar({ what: "the arena" }), result);

  // daily reward
  root.append(
    card(
      "🎁",
      "Daily reward",
      region(async () => {
        const [{ hero }, cfg] = await Promise.all([active(), v("ArenaFacet", "arenaConfig")]);
        const lines = [note(`${n(cfg.dailyPeriod) === 86400 ? "Once a day" : `Once every ${span(n(cfg.dailyPeriod))}`}, per account and per hero, the arena pays ${fmtSend(cfg.dailyReward, 0)} out of the Kingdom pot (never more than it holds).`), h("div.row", potChip(cfg.pot))];
        if (!hero) return h("div.stack", lines);
        const at = await v("ArenaFacet", "arenaDailyReadyAt", [me(), BigInt(hero.id)]);
        const ready = nowSync() >= n(at);
        return h(
          "div.stack",
          lines,
          h("div.row", ready ? h("span.chip.green", "✅ ready to claim") : timer(at, { before: "next reward in " })),
          actions(
            doBtn(`🎁 Claim with ${hero.name}`, "Claims today's SEND from the pot (arenaDailyReward)", async () => {
              const r = await tx("ArenaFacet", "arenaDailyReward", [BigInt(hero.id)]);
              const e = eventOf(r, "ArenaDailyRewardClaimed");
              result.show({ title: `🎁 +${fmtSend(e?.paid ?? 0n)} daily reward`, lines: ["Come back tomorrow for the next one."], celebrate: (e?.paid ?? 0n) > 0n });
              return r;
            }, { kind: ready ? "gold" : "ghost", wait: !ready, xp: 30, quest: "daily-gold", sound: "cashout" }),
          ),
        );
      }),
    ),
  );

  // arenas
  for (const k of ARENA_KINDS) {
    root.append(
      card(
        k.emoji,
        k.id === 0 ? "Wager arenas" : "King of the hill",
        note(
          k.id === 0
            ? "A host stakes the arena's cost and waits. A challenger wagers the same. One block later the fight is settled from that block's hash, and the winner takes both stakes (less any fee). Then the arena reopens."
            : "The host holds the hill. A challenger wagers the cost and the fight is settled one block later. A winning host keeps the wager (less any fee); a winning challenger gets its wager back (less the fee) and takes the hill and its stake. Seconds on the hill are banked as a score.",
        ),
        region(() => arenas(k, result)),
      ),
    );
  }

  // records
  root.append(
    card(
      "📊",
      "Arena records",
      region(async () => {
        const count = n(await v("HeroViewFacet", "heroCount"));
        const esc = await v("ArenaFacet", "arenaEscrowedSend");
        // every hero on the practice chain; the newest on the testnet, which every player shares
        const ids = heroWindow(count);
        const recs = await Promise.all(ids.map((id) => v("ArenaFacet", "arenaRecord", [id])));
        const rows = ids.map((id, i) => ({ id: n(id), w: n(recs[i].wins), l: n(recs[i].losses), s: n(recs[i].hillScore) })).filter((r) => r.w || r.l || r.s);
        for (const r of rows) if (heroName(r.id).startsWith("Hero #")) await heroById(r.id);
        rows.sort((a, b) => b.w - a.w || a.l - b.l || b.s - a.s);
        return h(
          "div.stack",
          tiles([{ k: "Stakes in escrow", v: fmtSend(esc, 0), tip: "SEND staked by hosts, plus wagers of challenges waiting to be settled" }]),
          rows.length
            ? h("div.kd-scroll", h("table.t", h("thead", h("tr", h("th", "Hero"), h("th.num", "Wins"), h("th.num", "Losses"), h("th.num", "Hill time"))), h("tbody", rows.slice(0, 12).map((r) => h("tr", h("td", heroName(r.id)), h("td.num", String(r.w)), h("td.num", String(r.l)), h("td.num", r.s ? span(r.s) : "—"))))))
            : empty("No fights yet."),
        );
      }),
    ),
  );

  // owner
  const an = text("Name", "Blood Pit", "The arena's name");
  const ac = prefill(amount("Cost (SEND)", "25000", "SEND staked by the host and wagered by each challenger (starts at arena #1's cost)"), async () => (await v("ArenaFacet", "arenaBasicAt", [1n])).cost);
  const acd = integer("Cooldown (s)", "600", "Seconds between fights for a hero, halved for agile heroes");
  const au = text("Picture URL", "", "Optional");
  const fee = integer("Fight fee (bps)", "500", "Cut of each prize paid into the pot, at most 1,000 (10%)");
  const daily = withLimit(prefill(amount("Daily reward (SEND)", "100000", "SEND per daily claim, from the pot (starts at today's setting)"), async () => (await v("ArenaFacet", "arenaConfig")).dailyReward), "reward");
  root.append(
    ownerTools(
      "Arena settings",
      fields(an, ac, acd, au),
      actions(
        doBtn("🥊 New wager arena", "Opens a basic arena (arenaCreateBasic)", () => tx("ArenaFacet", "arenaCreateBasic", [ac.read(), acd.read(), an.read() || "Arena", au.read()]), { kind: "gold", xp: 20 }),
        doBtn("⛰️ New hill", "Opens a king-of-the-hill arena (arenaCreateHill)", () => tx("ArenaFacet", "arenaCreateHill", [ac.read(), acd.read(), an.read() || "Hill", au.read()]), { kind: "gold", xp: 20 }),
      ),
      fields(fee, daily),
      actions(
        doBtn("💸 Set fight fee", "Sets the cut of each prize that refills the pot (arenaSetFee)", () => tx("ArenaFacet", "arenaSetFee", [fee.read()]), { kind: "ghost", xp: 15 }),
        doBtn("🎁 Set daily reward", "Sets the daily claim's SEND (arenaSetDailyReward, up to the contract's reward limit)", () => tx("ArenaFacet", "arenaSetDailyReward", [daily.read()]), { kind: "ghost", xp: 15 }),
      ),
    ),
  );
}

/** A challenge waiting to be settled: who, the wager, when, and Settle buttons for anyone. */
function pendingBox(k, id, c, host, { mineIds, result }) {
  const ch = heroName(c.challengerId);
  const someone = arenaRivals()[0];
  return h(
    "div.kd-pending",
    h("div.row.between", h("b", `🎲 ${ch} challenged ${host ? host.name : heroName(c.hostId)}`), h("span.chip.gold", { "data-tip": "The challenger's wager, in the arena's escrow" }, `wager ${fmtSend(c.wager, 0)}`)),
    h(
      "div.row.kd-chips",
      h("span.chip", `by ${youOr(c.challenger)}`),
      h("span.chip", { "data-tip": "The dice come from this block's hash" }, `block ${c.challengeBlock}`),
      c.expired ? h("span.chip.red", { "data-tip": "More than 256 blocks passed: the host wins without a fight" }, "⌛ expired: the host wins") : c.settleable ? h("span.chip.green", "ready to settle") : h("span.chip", `settles from block ${c.settleFrom}`),
    ),
    h(
      "div.row",
      doBtn("🎲 Settle", "Rolls the dice and pays out (anyone may settle, even while the arena is paused)", () => settle(k, id, { result, mineIds, beat: false }), { kind: "gold", wait: !c.settleable, xp: 20, quest: "arena", sound: "hit", okText: "🎲 Settled" }),
      someone ? doBtn(`${someone.label} settles`, `${someone.label} sends the settlement for you: anyone may`, () => settle(k, id, { as: someone.i, result, mineIds, beat: false }), { kind: "ghost", wait: !c.settleable, xp: 10, sound: "hit", okText: `${someone.label} settled the fight` }) : null,
    ),
  );
}

async function arenas(k, result) {
  const { heroes, hero } = await active();
  const mineIds = new Set(heroes.map((x) => x.id));
  const count = n(await v("ArenaFacet", k.count));
  if (!count) return empty("No arenas of this kind yet.");
  const now = nowSync();
  const out = [];
  for (let i = 1; i <= count; i++) {
    const id = BigInt(i);
    const [a, c] = await Promise.all([v("ArenaFacet", k.at, [id]), v("ArenaFacet", "arenaChallengeOf", [BigInt(k.id), id])]);
    const pv = hero ? await v("ArenaFacet", "arenaPreview", [BigInt(k.id), BigInt(hero.id), id]) : null;
    const last = hero ? await v("ArenaFacet", "arenaLastFight", [BigInt(k.id), BigInt(hero.id), id]) : 0n;
    const host = n(a.hostId) ? await heroById(a.hostId) : null;
    if (c.pending && heroName(c.challengerId).startsWith("Hero #")) await heroById(c.challengerId);
    const hostOwner = pv?.hostOwner ?? (host ? await v("HeroViewFacet", "heroOwnerOf", [a.hostId]) : null);
    const myHost = host && mineIds.has(host.id);
    const ready = pv ? now >= n(pv.readyAt) || !n(last) : true;
    const canAct = hero && ready && n(hero.status) === 0;
    const bits = [];
    if (!host) {
      bits.push(h("div.msg", "🕳️ Empty. Enter to host it and wait for a challenger."));
      if (hero) bits.push(actions(doBtn(`🏟️ Enter with ${hero.name}`, `Stakes ${fmtSend(a.cost, 0)} and hosts (${k.enter})`, () => tx("ArenaFacet", k.enter, [BigInt(hero.id), id]), { kind: canAct ? "primary" : "ghost", wait: !canAct, xp: 25, quest: "arena", sound: "shield" })));
      bits.push(
        h(
          "div.row",
          h("span.kicker", "Or let a rival host"),
          arenaRivals().map((r) =>
            doBtn(`${r.label}`, `${r.label} enters with their hero (minting one and depositing SEND first if needed)`, async () => {
              const rh = await rivalHero(r.i);
              await castFund(r.i, a.cost);
              return castTx(r.i, "ArenaFacet", k.enter, [BigInt(rh.id), id], { label: `enters ${a.name}` });
            }, { kind: "ghost", xp: 10, sound: "shield", okText: `${r.label} is hosting ${a.name}` }),
          ),
        ),
      );
    } else {
      bits.push(
        h(
          "div.kd-host",
          h("span.kd-mon-face", { "aria-hidden": "true" }, classOf(host).emoji),
          h(
            "div",
            h("b", `${host.name} · Lv ${host.level}`),
            h("div.dim", `Held by ${youOr(hostOwner)} · 💪 ${host.strength} · 🛡️ ${host.defense} · ❤️ ${host.currentHealth}/${host.health}`),
            k.id === 1 && pv && n(pv.hostSince) ? h("div.dim", `On the hill since ${agoText(pv.hostSince)}`) : null,
          ),
        ),
      );
      if (c.pending) bits.push(pendingBox(k, id, c, host, { mineIds, result }));
      else if (myHost) {
        bits.push(
          actions(doBtn(`🚪 Leave (refund ${fmtSend(a.cost, 0)})`, `Takes the stake back and ends hosting (${k.leave})`, () => tx("ArenaFacet", k.leave, [BigInt(host.id), id]), { kind: "ghost", xp: 10, sound: "close" })),
          h(
            "div.row",
            h("span.kicker", "Invite a challenger"),
            arenaRivals().map((r) =>
              doBtn(`${r.label}`, `${r.label} challenges ${host.name} with their own hero (minting one and depositing SEND first if needed), then settles it`, async () => {
                const rh = await rivalHero(r.i);
                await castFund(r.i, a.cost);
                await castTx(r.i, "ArenaFacet", k.fight, [BigInt(rh.id), id], { label: `challenges ${host.name}` });
                await heroById(rh.id);
                return settle(k, id, { as: r.i, result, mineIds });
              }, { kind: "ghost", xp: 25, quest: "arena", sound: "hit", okText: `${r.label} fought ${host.name}` }),
            ),
          ),
        );
      } else if (hero) {
        bits.push(
          actions(
            doBtn(`⚔️ Challenge with ${hero.name}`, `Wagers ${fmtSend(a.cost, 0)} against ${host.name} (${k.fight}), then settles the fight in the next block (${k.settle})`, async () => {
              await tx("ArenaFacet", k.fight, [BigInt(hero.id), id]);
              return settle(k, id, { result, mineIds });
            }, { kind: canAct ? "flame" : "ghost", wait: !canAct, xp: 35, quest: "arena", sound: "hit", okText: "⚔️ The fight is over" }),
          ),
        );
      }
      if (c.pending && myHost) bits.push(h("p.dim", "You can't leave while a challenge waits: settle it first."));
    }
    out.push(
      h(
        `div.card.flat.kd-arena${myHost || (c.pending && c.settleable) ? ".is-ready" : ""}`,
        h("div.row.between", h("h3.kd-name", `${k.emoji} ${a.name}`), h("span.chip.gold", { "data-tip": "Staked by the host and wagered by each challenger" }, `${fmtSend(a.cost, 0)}`)),
        h(
          "div.row.kd-chips",
          h("span.chip", { "data-tip": "Cooldown between fights here, for your active hero" }, `⏱ ${span(n(pv ? pv.wait : a.cooldown))}`),
          pv && pv.fee > 0n ? h("span.chip", { "data-tip": "Fight fee paid into the Kingdom pot" }, `🏺 fee ${fmtSend(pv.fee)}`) : null,
          hero ? h("span.chip", `Last fight ${agoText(last)}`) : null,
          hero && !ready ? timer(pv.readyAt, { before: "again in " }) : null,
        ),
        bits,
      ),
    );
  }
  return h("div.grid.kd-grid", out);
}
