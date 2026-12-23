// The Monster Lair: Rugger's den of basic, magic and treasure monsters.
//   The pit             pick a monster, see the odds from monsterPreview, and fight it:
//                       your hero against it on the battle stage, numbers from the chain
//   The luck shrine     treasure monsters fill a luck meter; at 100 a win drops a treasure
//   The stake altar     stake SEND on a hero for +1 xp per magic win (monsterStake / monsterUnstake)
//   Rugger's corner     Rugger's own hero hunts too, and Rugger tries to breed monsters
//   The breeding pens   the owner adds and edits monsters (MonsterAdminFacet)
import { C, NET } from "../../chain.js";
import { SFX } from "../../sfx.js";
import { clear, h } from "../../ui.js";
import { bal, eventOf, isOwner, live, refuse, TOKEN } from "../../screens/kit.js";
import { burst, flyTo, floatText, reveal, shake } from "../../engine/juice.js";
import { grid, meter, rewards, say, stat, station, tile, useCss, verb } from "../../engine/ui-game.js";
import { ensureSend } from "../../screens/farms/common.js";
import { castTx, has, monsterEmoji, n, statusOf, treasureEmoji, tx, v } from "../../screens/kingdom/common.js";
import { activeHero, battleStage, capChip, castHero, cdown, chainClock, faucetBtn, fmt, fmtLeft, fresh, goBtn, guard, heroArt, heroStrip, layout, myHeroes, ownerDesk, potBtn, potChip, sendShort, skipOr, sleep, stale, sting, uiBtn, unblock, wei, whileWaiting } from "./hero.js";

const KINDS = [
  { id: 0, name: "Basic", icon: "👾", fn: "monsterFightBasic", blurb: "Your power is the higher of strength and magic. It must reach the monster's hp. Win, take its hit, earn xp." },
  { id: 1, name: "Magic", icon: "🔮", fn: "monsterFightMagic", blurb: "Only magic counts here, and every fight spends mana. Each SEND unit staked on the hero adds 1 xp a win." },
  { id: 2, name: "Treasure", icon: "💰", fn: "monsterFightTreasure", blurb: "Fought like basic monsters, but each win fills a luck meter by the monster's drop chance. At 100 the win drops its treasure. No dice: keep winning and it comes." },
];
const FIGHT_FNS = ["MonsterFacet.monsterFightBasic", "MonsterFacet.monsterFightMagic", "MonsterFacet.monsterFightTreasure"];

// explicit per-kind reads and sends (so every function is named where it is called)
const countOf = (k) => (k === 0 ? v("MonsterFacet", "monsterBasicCount") : k === 1 ? v("MonsterFacet", "monsterMagicCount") : v("MonsterFacet", "monsterTreasureCount"));
const monsterAt = (k, id) => (k === 0 ? v("MonsterFacet", "monsterBasicAt", [BigInt(id)]) : k === 1 ? v("MonsterFacet", "monsterMagicAt", [BigInt(id)]) : v("MonsterFacet", "monsterTreasureAt", [BigInt(id)]));
const fight = (k, heroId, id, from) => {
  const args = [BigInt(heroId), BigInt(id)];
  if (from != null) return castTx(from, "MonsterFacet", KINDS[k].fn, args, { label: `fights a ${KINDS[k].name.toLowerCase()} monster` });
  return k === 0 ? tx("MonsterFacet", "monsterFightBasic", args) : k === 1 ? tx("MonsterFacet", "monsterFightMagic", args) : tx("MonsterFacet", "monsterFightTreasure", args);
};
const treasureLabel = async (schemaId) => {
  const t = has("treasure") ? await v("TreasureFacet", "treasureSchema", [BigInt(schemaId)]).catch(() => null) : null;
  return t ? { name: t.name, icon: treasureEmoji(t.name) } : { name: `Treasure #${schemaId}`, icon: "🏺" };
};

let sel = { kind: 0, id: { 0: 1, 1: 1, 2: 1 } };
try {
  sel = { ...sel, ...JSON.parse(sessionStorage.getItem("pl-monster.sel") || "{}") };
} catch {}
const keepSel = () => {
  try {
    sessionStorage.setItem("pl-monster.sel", JSON.stringify(sel));
  } catch {}
};

export default {
  hostWho: 2,
  async host() {
    const { hero } = await activeHero().catch(() => ({}));
    if (!hero) return "Heh. No hero? Then you're the snack. Come back with someone to throw at my pets.";
    return `Ooh, ${hero.name}. Fresh meat for my pets. Pick one you can actually beat, if you can read a number.`;
  },
  intro: [
    { who: 2, text: "Rugger. Yes, THAT Rugger. The Kingdom pays me to keep the monsters fed, and I get to watch heroes get bitten. Win-win." },
    { who: 2, text: "Basic monsters fall to strength or magic, whichever is higher. Magic ones only to magic, and they eat mana. Treasure ones pay out when your luck meter fills." },
    { act: "point", text: "No dice in here: if the preview says your power beats its hp and you can take the hit, you win. If not, the contract stops the fight before it starts." },
  ],

  /** Only something to collect: a stake whose 7-day lock is over. */
  async ready() {
    if (!has("monster")) return null;
    const heroes = await myHeroes();
    const now = await chainClock();
    for (const x of heroes) {
      const st = n(await v("MonsterFacet", "monsterStakeOf", [BigInt(x.id)]));
      if (st && n(await v("MonsterFacet", "monsterStakeUnlockAt", [BigInt(x.id)])) <= now) return { count: 1, text: `${x.name}'s stake at the Monster Lair is unlocked: take it back` };
    }
    return null;
  },

  play(root, ctx) {
    useCss("css/play/hero.css");
    useCss("css/play/monster.css");
    root.append(...layout(heroStrip({ what: "the Monster Lair", extra: async (hero) => h("div.row", await potChip(), await capChip(hero)) }), [pitStation(ctx), stakeStation(), ruggerStation(ctx)], ownerDesk(pensStation())));
  },
};

// --- the pit -------------------------------------------------------------------------------------
function pitStation(ctx) {
  const stage = battleStage({ cls: "pl-mon-stage" });
  let cur = null; // { hero, m, pv, kind }
  const tabs = h("div.pl-mon-tabs", { role: "tablist", "aria-label": "Monster kind" });
  const drawTabs = () =>
    clear(
      tabs,
      KINDS.map((k) => h("button.pl-mon-tab", { type: "button", role: "tab", "aria-selected": String(sel.kind === k.id), "data-tip": `${k.name} monsters: ${k.blurb}`, onclick: () => ((sel.kind = k.id), keepSel(), SFX.play("tab"), drawTabs(), change()) }, h("span", { "aria-hidden": "true" }, k.icon), ` ${k.name}`)),
    );
  drawTabs();
  let seq = 0;
  const change = () => (seq++, stale(body), body.redraw());

  const body = live(async () => {
    const mySeq = seq;
    const out = await drawPit();
    if (mySeq === seq) fresh(body);
    return out;
  });
  async function drawPit() {
    const k = sel.kind;
    const K = KINDS[k];
    const [{ hero }, count] = await Promise.all([activeHero(), countOf(k)]);
    if (!n(count)) return say(2, `No ${K.name.toLowerCase()} monsters in the pens. The owner breeds them at the pens below.`);
    const now = await chainClock();
    const list = [];
    for (let i = 1; i <= n(count); i++) list.push(await monsterAt(k, i));
    if (!list.some((m) => n(m.id) === sel.id[k])) sel.id[k] = n(list[0].id);
    const m = list.find((x) => n(x.id) === sel.id[k]);
    const pvs = hero ? await Promise.all(list.map((x) => v("MonsterFacet", "monsterPreview", [BigInt(k), BigInt(hero.id), x.id]))) : [];
    const lasts = hero ? await Promise.all(list.map((x) => v("MonsterFacet", "monsterLastFight", [BigInt(k), BigInt(hero.id), x.id]))) : [];
    const pv = pvs[list.indexOf(m)] ?? null;
    const luck = hero && k === 2 ? n(await v("MonsterFacet", "monsterTreasureLuck", [BigInt(hero.id), m.id])) : null;
    const drop = k === 2 ? await treasureLabel(m.treasureSchemaId) : null;
    cur = { hero, m, pv, kind: k };

    // the stage (left alone while a fight is playing)
    if (!stage.busy) {
      stage.clearBanner();
      if (hero) stage.set("left", { art: heroArt(hero, { size: 140 }), name: hero.name, hp: hero.currentHealth, max: hero.health });
      else stage.set("left", { art: h("div.pl-mon-empty", "🫥"), name: "No hero", hp: 0, max: 0 });
      stage.set("right", { art: h("div.pl-mon-foe", { "aria-label": m.name, role: "img" }, monsterEmoji(m.name, k)), name: m.name, hp: n(m.hp), max: n(m.hp) });
    }

    const tiles = h(
      "div.loot-grid.pl-mon-tiles",
      list.map((x, i) => {
        const p = pvs[i];
        const fought = n(lasts[i]) > 0;
        const cooling = p && fought && n(p.readyAt) > now;
        const beat = p ? p.strongEnough && p.healthy && p.enoughMana : true;
        return tile({
          icon: monsterEmoji(x.name, k),
          title: x.name,
          sub: `${x.hp} hp · hits ${p ? p.damage : x.damage}`,
          rarity: !p ? "common" : !beat ? "common" : n(x.xpReward) >= 6 ? "epic" : n(x.xpReward) >= 3 ? "rare" : "common",
          tip: `${x.name}: ${x.hp} hp, hits for ${p ? p.damage : x.damage}, ${x.xpReward} xp a win${p && !p.strongEnough ? ` (too strong: your power is ${p.power})` : ""}`,
          selected: n(x.id) === sel.id[k],
          badge: !p ? null : cooling ? "⏱" : !beat ? "✗" : "✓",
          onclick: () => ((sel.id[k] = n(x.id)), keepSel(), SFX.play("select"), change()),
        });
      }),
    );

    if (!hero) return h("div.stack", tiles, say(2, "No hero, no fight. Hero Hall's that way."));
    const fought = n(lasts[list.indexOf(m)]) > 0;
    const cooling = fought && n(pv.readyAt) > now;
    const issues = [];
    if (!pv.idle) issues.push(`${hero.name} is ${statusOf(hero.status).t.toLowerCase()}`);
    if (!pv.strongEnough) issues.push(`too strong: ${k === 1 ? "magic" : "power"} ${pv.power} vs ${pv.hp} hp`);
    if (!pv.healthy) issues.push(`${hero.name} would fall: ${hero.currentHealth} health vs a ${pv.damage} hit`);
    if (!pv.enoughMana) issues.push(`needs ${pv.manaCost} mana (has ${hero.mana})`);
    const good = !issues.length && !cooling;
    // the big button is always one that can work: the fight, or the next useful thing
    const fightBtn = verb(
      good ? `Fight the ${m.name}!` : "Try it anyway",
      `${K.fn}(hero, monster): ${hero.name} fights ${m.name}. ${k === 1 ? "Magic" : "Power"} ${pv.power} against ${pv.hp} hp; it hits back for ${pv.damage}.${good ? "" : " The contract will refuse this fight, and the monster will let you know."}`,
      () => fightRun(ctx, stage, cur),
      { icon: "⚔️", big: good, kind: good ? "flame" : "ghost", step: good ? "k-fight" : null, fn: FIGHT_FNS, xp: 30, quest: "fight-win", sound: "victory-hit", win: true, done: `${hero.name} beat the ${m.name}` },
    );
    let next = null;
    if (!good) {
      const canNow = (i) => {
        const p = pvs[i];
        return p && p.idle && p.strongEnough && p.healthy && p.enoughMana && (!n(lasts[i]) || n(p.readyAt) <= now);
      };
      const alt = list.find((x, i) => n(x.id) !== n(m.id) && canNow(i));
      if (!pv.idle) next = await unblock(hero, { step: "k-fight" });
      else if (alt) next = uiBtn(`Face the ${alt.name} instead`, `${hero.name} can beat the ${alt.name} right now; this picks it`, () => ((sel.id[k] = n(alt.id)), keepSel(), change()), { icon: monsterEmoji(alt.name, k), big: true, step: "k-fight" });
      else if (!pv.healthy) next = goBtn("train", `Rest ${hero.name} at the Training Grounds`, `${hero.name} has ${hero.currentHealth} health and the hit is ${pv.damage}: a rest puts health back`, { icon: "🛌", big: true, step: "k-fight" });
      else if (!pv.enoughMana) next = goBtn("train", `Meditate for mana`, `This fight costs ${pv.manaCost} mana and ${hero.name} has ${hero.mana}; the meditation stone restores it`, { icon: "🧘", big: true, step: "k-fight" });
      else if (cooling) next = skipOr(pv.readyAt, "Skip the cooldown", { big: true, kind: "gold", step: "k-fight" }, await whileWaiting(hero, { place: "quest" }));
      else if (!pv.strongEnough && k !== 0) next = uiBtn("Try the basic monsters", "Basic monsters fall to strength or magic, whichever is higher", () => ((sel.kind = 0), keepSel(), drawTabs(), change()), { icon: "👾", big: true, step: "k-fight" });
      else next = goBtn("hero", "Level up at Hero Hall", "Every monster here is too strong for now: spend xp on strength (or magic) at Hero Hall, or earn it on the quest board", { icon: "⬆️", big: true, step: "k-fight" });
    }
    return h(
      "div.stack",
      tiles,
      h(
        "div.pl-mon-odds",
        stat({ label: k === 1 ? "Your magic" : "Your power", value: String(pv.power), icon: pv.strongEnough ? "💪" : "😰", kind: pv.strongEnough ? "green" : "red", tip: `monsterPreview.power: ${k === 1 ? "the hero's magic" : "the higher of strength and magic"}` }),
        stat({ label: "Its hp", value: String(pv.hp), icon: "❤️", tip: "Power needed to beat it" }),
        stat({ label: "Its hit", value: `−${pv.damage}`, icon: "💥", kind: pv.healthy ? "" : "red", tip: "monsterPreview.damage: health it costs after your defense; you need more health than this" }),
        stat({ label: "A win pays", value: `${pv.xp} xp`, icon: "⭐", kind: "gold", tip: `monsterPreview.xp${k === 1 ? " (plus the hero's stake)" : ""}` }),
        pv.reward === 0n
          ? stat({ label: "Bounty", value: "none", icon: "🪙", tip: "This monster pays xp only: its SEND reward is 0 (monsterPreview.reward)" })
          : stat({ label: "Bounty", value: pv.pot === 0n ? "0 now" : fmt(pv.reward < pv.pot ? pv.reward : pv.pot), unit: pv.pot === 0n ? `of ${fmt(pv.reward)} SEND` : "SEND", icon: "💰", kind: pv.pot === 0n ? "red" : "green", tip: pv.pot === 0n ? `Its bounty is ${fmt(pv.reward)} SEND, but the Kingdom pot is empty, so a win pays 0 until it is filled` : `SEND a win pays from the pot (it holds ${fmt(pv.pot)}), also capped by what is left of the hero's daily cap` }),
        k === 1 ? stat({ label: "Mana cost", value: String(pv.manaCost), icon: "🔮", kind: pv.enoughMana ? "ice" : "red", tip: "Mana a fight spends" }) : null,
      ),
      luck !== null
        ? h(
            "div.pl-mon-luck",
            meter({ label: `Luck against the ${m.name}`, icon: "🍀", kind: "gold", value: Math.min(100, luck), max: 100, text: `${luck} / 100`, tip: `monsterTreasureLuck: each win adds ${pv.dropChance}; at 100 the win drops ${drop.name}` }),
            h("small.dim", luck + n(pv.dropChance) >= 100 ? `${drop.icon} The next win drops ${drop.name}!` : `${drop.icon} ${Math.ceil((100 - luck) / Math.max(1, n(pv.dropChance)))} more wins to ${drop.name}.`),
          )
        : null,
      h(
        "div.row",
        issues.map((t) => h("span.chip.red", t)),
        cooling ? cdown(pv.readyAt, { prefix: "Ready again in", ready: "Ready to fight", onReady: () => body.redraw(), tip: `monsterPreview.readyAt: ${fmtLeft(n(pv.wait))} cooldown after agility` }) : fought ? h("span.chip.green", `⏱ ${fmtLeft(n(pv.wait))} cooldown after a fight`) : null,
      ),
      pv.reward > 0n && pv.pot === 0n ? h("div.pl-hero-why", h("span.chip.red", "The pot is empty: the bounty pays 0 until it is filled"), potBtn()) : null,
      h("div.station-actions", next, fightBtn),
    );
  }
  return station({ icon: "🐉", title: "The pit", desc: "Pick a monster and read the odds: monsterPreview tells you exactly what happens before you swing. No dice in the pit.", wide: true, glow: true, children: [tabs, stage, body] });
}

/** The fight: one transaction, then the stage plays what the chain says happened. */
async function fightRun(ctx, stage, cur) {
  if (!cur?.hero) throw refuse("You need a hero first: Hero Hall mints one");
  const { hero, m, pv, kind } = cur;
  if (kind !== sel.kind || n(m.id) !== sel.id[sel.kind]) throw refuse("The pit is still bringing out your pick: press again in a moment");
  await guard(hero);
  stage.busy = true;
  try {
    let r;
    try {
      r = await fight(kind, hero.id, m.id);
    } catch (e) {
      // the contract stopped the fight: the monster sends the hero packing
      SFX.play("monster-roar");
      shake(stage, 10, 420);
      floatText(stage.at("right"), "ROAR!", { kind: "crit", big: true });
      stage.banner(pv && !pv.strongEnough ? "Too strong!" : pv && !pv.healthy ? "You'd fall!" : "Not now!", "lose");
      await sleep(900);
      stage.clearBanner();
      ctx.host(2, pv && !pv.strongEnough ? `Ha! ${m.name} has ${pv.hp} hp and you swing for ${pv.power}. Level up, hero.` : `Ha! The pit says no. Read the chips, hero.`);
      throw e;
    }
    const e = eventOf(r, "MonsterFought");
    const dmg = n(e?.damage);
    try {
      await playFight(stage, { hero, m, pv, e, dmg });
    } catch (err) {
      console.warn("fight animation", err); // the fight happened on chain; only the show failed
    }
    if (n(e?.treasures) > 0) {
      const t = await treasureLabel(m.treasureSchemaId);
      sting("chest");
      await reveal({ title: t.name, subtitle: `Dropped by the ${m.name}`, icon: t.icon, rarity: "epic", note: "The luck meter paid out: it's in your Treasure Vault" });
    }
    const paidLine = (e?.reward ?? 0n) > 0n ? ((e?.paid ?? 0n) < e.reward ? ` The pot paid ${fmt(e.paid)} of its ${fmt(e.reward)} SEND bounty.` : ` ${fmt(e.paid)} SEND bounty.`) : "";
    ctx.host(2, `Tch. ${hero.name} flattened my ${m.name}: +${n(e?.xp)} xp, −${dmg} health.${paidLine} Don't get cocky.`);
    return r;
  } finally {
    stage.busy = false;
  }
}

async function playFight(stage, { hero, m, pv, e, dmg }) {
    stage.scrollIntoView?.({ block: "center", behavior: "smooth" });
    await sleep(250);
    await stage.lunge("left");
    stage.hit("right", `−${pv.power}`, { crit: n(pv.power) >= n(pv.hp) * 2 });
    await stage.drain("right", 0);
    await sleep(160);
    await stage.lunge("right");
    stage.hit("left", `−${dmg}`);
    await stage.drain("left", Math.max(0, hero.currentHealth - dmg));
    stage.ko("right");
    stage.win("left");
    await sleep(250);
    stage.banner("VICTORY!", "win");
    sting("victory");
    floatText(stage.at("left"), `+${n(e?.xp)} XP`, { kind: "xp", big: true });
    burst(stage, { kind: "stars", count: 40 });
    if ((e?.paid ?? 0n) > 0n) {
      floatText(stage.at("right"), `+${fmt(e.paid)} SEND`, { kind: "gain", big: true });
      flyTo(stage.at("right"), "#hud-send", { icon: "🪙", count: 10 });
    }
    await sleep(1100);
}

// --- the stake altar ------------------------------------------------------------------------------
function stakeStation() {
  const pile = h("div.pl-mon-pile", { "aria-hidden": "true" });
  const body = live(async () => {
    const [{ hero }, unit, total] = await Promise.all([activeHero(), v("MonsterFacet", "monsterStakeUnit"), v("MonsterFacet", "monsterStakedSend")]);
    const lines = [h("p.dim", `Each ${fmt(unit)} SEND staked on a hero adds 1 xp to every magic monster it beats. A stake stays locked 7 days after the hero's last stake; then unstaking refunds one unit at a time.`)];
    if (!hero) return h("div.stack", lines);
    const [st, unlockAt, vault] = await Promise.all([v("MonsterFacet", "monsterStakeOf", [BigInt(hero.id)]).then(n), v("MonsterFacet", "monsterStakeUnlockAt", [BigInt(hero.id)]).then(n), bal(TOKEN.SEND)]);
    const now = await chainClock();
    const locked = st > 0 && unlockAt > now;
    // a short vault is topped up from the wallet in the same press; on the testnet a dry wallet needs the faucet first
    const short = vault < unit;
    const dry = short && NET.testnet && (await sendShort(unit));
    clear(pile, st ? Array.from({ length: Math.min(st, 12) }, (_, i) => h("span", { style: `--i:${i}` }, "🪙")) : h("span.pl-mon-pile-empty", "🕯️"));
    return h(
      "div.stack",
      lines,
      h("div.pl-mon-altar", pile, h("div.stack", stat({ label: `${hero.name}'s stake`, value: `${st} unit${st === 1 ? "" : "s"}`, icon: "🪙", kind: "gold", tip: "monsterStakeOf: units staked on this hero" }), stat({ label: "Magic bonus", value: `+${st} xp`, icon: "🔮", kind: "ice", tip: "Added to every magic win" }), stat({ label: "Staked by everyone", value: fmt(total), unit: "SEND", icon: "🏛️", tip: "monsterStakedSend: all SEND staked on heroes, held in the lair's escrow" }))),
      st ? (locked ? cdown(unlockAt, { prefix: "🔒 Unlocks in", ready: "🔓 Unlocked", tip: "monsterStakeUnlockAt: 7 days after the last stake" }) : h("span.chip.green", "🔓 You can take a unit back")) : null,
      dry ? h("div.pl-hero-why", h("span.chip.red", `A stake is ${fmt(unit)} SEND; your vault and wallet hold less`), faucetBtn({ kind: "ghost" })) : short ? h("small.dim", `Your vault holds ${fmt(vault)} SEND: the stake brings the rest in from your wallet first.`) : null,
      h(
        "div.station-actions",
        dry
          ? null
          : verb(`Stake ${fmt(unit)} SEND`, `monsterStake(hero): locks one unit of SEND on the hero for 7 days (each new stake restarts the lock)${short ? ". Your vault is short, so the difference is deposited from your wallet first (approve + ledgerDepositSend)" : ""}`, async () => (await guard(hero), await ensureSend(unit), tx("MonsterFacet", "monsterStake", [BigInt(hero.id)])), {
              icon: "🪙", kind: "gold", fn: "MonsterFacet.monsterStake", xp: 20, sound: "coins", done: "Staked on the altar",
              after: (r, b) => flyTo(document.querySelector("#hud-send") ?? b, pile, { icon: "🪙", count: 8 }),
            }),
        st && !locked
          ? verb("Take a unit back", "monsterUnstake(hero): refunds one unit to you now that the 7-day lock is over", async () => (await guard(hero), tx("MonsterFacet", "monsterUnstake", [BigInt(hero.id)])), {
              icon: "↩️", kind: "gold", fn: "MonsterFacet.monsterUnstake", xp: 10, sound: "purse", done: "A unit came back", fly: { icon: "🪙", to: "#hud-send", count: 6 },
            })
          : null,
      ),
    );
  });
  return station({ icon: "🕯️", title: "The stake altar", desc: "Mages hunting magic monsters can buy extra xp: stake SEND on the hero, and every magic win pays a little more.", children: [body] });
}

// --- Rugger's corner: the villain hunts too -----------------------------------------------------------
function ruggerStation(ctx) {
  const RUGGER = 2;
  const hunt = (target, label) =>
    verb(label, `Rugger's hero fights the ${target?.name ?? "Slime"} (monsterFightBasic, sent by Rugger; he mints a hero from his own wallet first if he has none)`, async () => {
      const x = await castHero(RUGGER);
      const r = await fight(0, x.id, n(target?.id ?? 1), RUGGER);
      const e = eventOf(r, "MonsterFought");
      ctx.host(RUGGER, `See? Easy. +${n(e?.xp)} xp for my ${x.name}. Your turn, if you dare.`);
      return r;
    }, { icon: "🦹", kind: "ghost", xp: 5, sound: "hit", done: "Rugger's hero hunted", fx: "sparks" });
  const body = live(async () => {
    const theirs = await myHeroes(C.accounts[RUGGER]);
    const x = theirs.find((y) => n(y.status) === 0) ?? theirs[0] ?? null;
    if (!x) return h("div.stack", say(RUGGER, "My hero? I'll mint one when I feel like it. Or when you make me."), h("div.station-actions", hunt(null, "Rugger calls a hero and hunts")));
    // the monster his hero can beat right now, if any
    const now = await chainClock();
    let target = null;
    if (n(x.status) === 0) {
      const count = n(await countOf(0));
      for (let i = 1; i <= count && !target; i++) {
        const [p, last] = await Promise.all([v("MonsterFacet", "monsterPreview", [0n, BigInt(x.id), BigInt(i)]), v("MonsterFacet", "monsterLastFight", [0n, BigInt(x.id), BigInt(i)])]);
        if (p.strongEnough && p.healthy && (!n(last) || n(p.readyAt) <= now)) target = await monsterAt(0, i);
      }
    }
    return h(
      "div.stack",
      h("div.pl-mon-rugger", heroArt(x, { size: 64 }), h("div.stack", h("b", `Rugger's ${x.name}`), h("small.dim", `Lv ${x.level} · ❤️ ${x.currentHealth}/${x.health} · ${x.xp} xp`))),
      target ? h("div.station-actions", hunt(target, `Rugger hunts the ${target.name}`)) : h("small.dim", "Rugger's hero is licking its wounds (or cooling down): nothing it can beat right now."),
    );
  });
  return station({
    icon: "🦹",
    title: "Rugger's corner",
    desc: "Rugger hunts the pit with his own hero, and keeps trying to breed monsters he has no right to. The pens' locks are the contract's.",
    children: [body],
    actions: [
      verb("Rugger breeds a monster", "Rugger tries monsterCreateBasic from his own account. Only the owner may add monsters, so the contract refuses him: that refusal is the point.", () => castTx(RUGGER, "MonsterAdminFacet", "monsterCreateBasic", [{ id: 0n, xpReward: 999n, sendReward: 10n ** 24n, damage: 1n, hp: 1n, cooldown: 0n, name: "Rug Rat", uri: "" }], { label: "tries to breed a Rug Rat" }), {
        icon: "🐀", kind: "danger", expectRevert: true, revertText: "The pens stay locked", xp: 10, done: "Rugger's Rug Rat",
      }),
    ],
  });
}

// --- the breeding pens (owner) ---------------------------------------------------------------------------
function pensStation() {
  const f = (label, value, tip, type = "number") => {
    const input = h("input", { type, min: type === "number" ? 0 : null, step: type === "number" ? "any" : null, value, "aria-label": label, "data-tip": tip });
    return { input, el: h("label.field", label, input) };
  };
  const kindSel = h("select", { "aria-label": "Kind", "data-tip": "Basic, magic or treasure monster" }, KINDS.map((k) => h("option", { value: String(k.id) }, `${k.icon} ${k.name}`)));
  const name = f("Name", "Cave Bat", "Its name in the bestiary", "text");
  const xp = f("xp", "2", "xp a win gives");
  const send = f("SEND bounty", "0", "SEND paid from the pot per win (capped by the pot and each hero's daily cap)");
  const dmg = f("Damage", "4", "Health it costs, before defense");
  const hp = f("hp", "8", "Power (or magic) needed to beat it");
  const cd = f("Cooldown (s)", "120", "Seconds before the same hero may fight it again, before agility");
  const cost = f("Mana cost", "1", "Magic monsters only: mana a fight spends");
  const tre = f("Treasure #", "2", "Treasure monsters only: the treasure it drops");
  const chance = f("Luck per win", "20", "Treasure monsters only: luck each win adds (0 to 100)");
  const mid = f("Monster #", "1", "Which monster to edit");
  const int = (fx) => BigInt(Math.max(0, Math.floor(Number(fx.input.value || 0))));
  const struct = () => {
    const k = Number(kindSel.value);
    const base = { id: 0n, xpReward: int(xp), sendReward: wei(send.input), damage: int(dmg), hp: int(hp), cooldown: int(cd) };
    if (k === 0) return { ...base, name: name.input.value.trim() || "Monster", uri: "" };
    if (k === 1) return { ...base, cost: int(cost), name: name.input.value.trim() || "Monster", uri: "" };
    return { ...base, treasureSchemaId: int(tre), dropChance: int(chance), name: name.input.value.trim() || "Monster", uri: "" };
  };
  const create = () => {
    const k = Number(kindSel.value);
    return k === 0 ? tx("MonsterAdminFacet", "monsterCreateBasic", [struct()]) : k === 1 ? tx("MonsterAdminFacet", "monsterCreateMagic", [struct()]) : tx("MonsterAdminFacet", "monsterCreateTreasure", [struct()]);
  };
  const edit = () => {
    const k = Number(kindSel.value);
    const id = int(mid);
    return k === 0 ? tx("MonsterAdminFacet", "monsterEditBasic", [id, struct()]) : k === 1 ? tx("MonsterAdminFacet", "monsterEditMagic", [id, struct()]) : tx("MonsterAdminFacet", "monsterEditTreasure", [id, struct()]);
  };
  const load = h(
    "button.chip.btnlike",
    { type: "button", "data-tip": "Fills the fields from that monster on chain (monsterBasicAt / monsterMagicAt / monsterTreasureAt)", onclick: async () => {
      const k = Number(kindSel.value);
      const m = await monsterAt(k, Number(mid.input.value || 1)).catch(() => null);
      if (!m) return;
      name.input.value = m.name;
      xp.input.value = String(m.xpReward);
      send.input.value = fmt(m.sendReward).replaceAll(",", "");
      dmg.input.value = String(m.damage);
      hp.input.value = String(m.hp);
      cd.input.value = String(m.cooldown);
      if (k === 1) cost.input.value = String(m.cost);
      if (k === 2) {
        tre.input.value = String(m.treasureSchemaId);
        chance.input.value = String(m.dropChance);
      }
      SFX.play("tap");
    } },
    "📥 Load monster #",
  );
  const owner = isOwner();
  const only = owner ? "" : " Only the owner may: the contract will refuse you.";
  return station({
    icon: "🧬",
    title: "The breeding pens",
    desc: "The owner's pens: add a monster of any kind, or rewrite one (its bounty, its bite, its drop). Magic fields only count for magic monsters, treasure fields for treasure ones.",
    tags: [owner ? { text: "👑 Your pens", kind: "gold" } : { text: "👑 Owner only", kind: "red", tip: "Only the diamond's owner may add or edit monsters" }],
    wide: true,
    children: [h("div.pl-mon-pens", h("label.field", "Kind", kindSel), name.el, xp.el, send.el, dmg.el, hp.el, cd.el, cost.el, tre.el, chance.el), h("div.pl-mon-pens", mid.el, h("div.field.pl-mon-loadwrap", load))],
    actions: [
      verb("Breed it", `monsterCreateBasic / monsterCreateMagic / monsterCreateTreasure: adds the monster to its kind's bestiary.${only}`, create, { icon: "🥚", kind: "gold", fn: ["MonsterAdminFacet.monsterCreateBasic", "MonsterAdminFacet.monsterCreateMagic", "MonsterAdminFacet.monsterCreateTreasure"], xp: 25, sound: "monster-roar", done: "A new monster stalks the pit", fx: "smoke" }),
      verb("Rewrite monster #", `monsterEditBasic / monsterEditMagic / monsterEditTreasure: rewrites that monster with the fields above.${only}`, edit, { icon: "✍️", kind: "ghost", fn: ["MonsterAdminFacet.monsterEditBasic", "MonsterAdminFacet.monsterEditMagic", "MonsterAdminFacet.monsterEditTreasure"], xp: 20, sound: "stamp", done: "The monster is rewritten" }),
    ],
  });
}
