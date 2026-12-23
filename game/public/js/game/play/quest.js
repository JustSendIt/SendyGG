// The Adventurers' Gate: Farmer Send's gate out of the Kingdom.
//   The road                the active hero out on a quest: a walk along the road on the
//                           chain's clock, then home to a loot reveal (questEndGold / questEndGem)
//   The quest board         gold quests that pay SEND from the Kingdom pot (questStartGold)
//   The gem mine            gem quests that bring back a Gem treasure (questStartGem)
//   Fellow adventurers      the cast set out and come home too (sent by them)
//   The questmaster's desk  the owner posts and edits quests, and picks the gem treasure
import { C } from "../../chain.js";
import { h } from "../../ui.js";
import { bal, eventOf, isOwner, live } from "../../screens/kit.js";
import { burst, flyTo, reveal, spotlight } from "../../engine/juice.js";
import { grid, presets, rewards, say, station, useCss, verb } from "../../engine/ui-game.js";
import { castTx, has, n, statusOf, tx, v } from "../../screens/kingdom/common.js";
import { activeHero, capChip, castHero, castName, cdown, chainClock, fmt, fmtLeft, goBtn, guard, heroArt, heroStrip, layout, myHeroes, ownerDesk, poseOf, potBtn, potChip, potNow, skipOr, sting, unblock, wei, whileWaiting } from "./hero.js";

const GOLD = 2;
const GEM = 5;
const treasureName = async (schemaId) => {
  if (!n(schemaId)) return null;
  if (!has("treasure")) return `Treasure #${schemaId}`;
  const t = await v("TreasureFacet", "treasureSchema", [BigInt(schemaId)]).catch(() => null);
  return t?.name || `Treasure #${schemaId}`;
};

export default {
  hostWho: 5,
  async host() {
    const { hero } = await activeHero().catch(() => ({}));
    if (!hero) return "Howdy! No hero, no adventure. Merlina at Hero Hall can fix that.";
    const s = n(hero.status);
    if (s === GOLD || s === GEM) return `${hero.name} is out on the road. Gate opens when they're back, not a second sooner.`;
    return `Board's full of work, ${hero.name}. Errands pay honest SEND from the Kingdom pot. Mind your health: the road bites.`;
  },
  intro: [
    { who: 5, text: "Farmer Send. I keep the gate and the quest board, and I keep 'em honest." },
    { who: 5, text: "A gold quest pays SEND out of the Kingdom's pot when your hero comes home. The road costs health, so your hero needs more than the quest hits for." },
    { who: 5, text: "Gem quests bring back a Gem treasure instead. Either way: send 'em off, wait out the clock, then welcome 'em home to collect." },
  ],

  async ready() {
    if (!has("quest")) return null;
    const heroes = await myHeroes();
    const now = await chainClock();
    for (const x of heroes) {
      const s = n(x.status);
      if (s !== GOLD && s !== GEM) continue;
      const p = await v("QuestFacet", "questPreview", [BigInt(x.id)]);
      if (n(s === GOLD ? p.goldReadyAt : p.gemReadyAt) <= now) return { count: 1, text: `${x.name} is back at the gate: collect the reward` };
    }
    return null;
  },

  play(root, ctx) {
    useCss("css/play/hero.css");
    useCss("css/play/quest.css");
    root.append(...layout(heroStrip({ what: "the Adventurers' Gate", extra: async (hero) => h("div.row", await potChip(), await capChip(hero)) }), [roadStation(ctx), boardStation(ctx), mineStation(ctx), fellowsStation()], ownerDesk(deskStation())));
    // the Treasure Vault's "dig up Gems" signpost lands on the gem mine, not on the road's gold quest
    if (ctx.picked?.() === "gem") spotMine(root);
  },
};

/** Spotlights the gem quest verb (or, while the hero can't go, the gem mine and its reasons). */
async function spotMine(root) {
  for (let i = 0; i < 30; i++) {
    await new Promise((r) => setTimeout(r, 200));
    if (!root.isConnected) return;
    const b = [...root.querySelectorAll('[data-fn~="QuestFacet.questStartGem"]')].find((e) => e.offsetParent !== null);
    if (b) return void spotlight(b, "A gem quest brings back a Gem for the Treasure Vault");
  }
  const mine = [...root.querySelectorAll(".station")].find((s) => /gem mine/i.test(s.querySelector(".station-title")?.textContent ?? ""));
  if (mine) spotlight(mine, "The gem mine: a gem quest brings back a Gem once your hero is free");
}

// --- the road ------------------------------------------------------------------------------------
/** Can this hero set out on quest q right now? [] when yes, else the reasons (and what fixes them). */
function questIssues(hero, q, dmg) {
  const out = [];
  if (n(hero.status) !== 0) out.push({ t: statusOf(hero.status).t.toLowerCase(), fix: "busy" });
  if (hero.level < n(q.level)) out.push({ t: `needs level ${q.level}`, fix: "level" });
  if (hero.currentHealth <= dmg) out.push({ t: `needs more than ${dmg} health`, fix: "rest" });
  if (q.maxReward < q.reward) out.push({ t: "budget spent", fix: "budget" });
  return out;
}
/** What a gold reward will really pay, from the pot and the hero's cap today (heroPot, heroDailyCapLeft). */
async function payLine(hero, reward) {
  const [{ pot, empty }, [left]] = await Promise.all([potNow(), v("HeroViewFacet", "heroDailyCapLeft", [BigInt(hero.id)])]);
  if (empty) return { kind: "red", text: `Up to ${fmt(reward)} SEND, but the pot is empty, so it pays 0 until it is filled`, empty };
  const cap = [];
  if (pot < reward) cap.push(`the pot holds ${fmt(pot)}`);
  if (left < reward) cap.push(`${hero.name} may draw ${fmt(left)} more today`);
  return { kind: "green", text: cap.length ? `Up to ${fmt(reward)} SEND (${cap.join(", ")})` : `Pays ${fmt(reward)} SEND from the pot`, empty };
}

function roadStation(ctx) {
  const road = live(async () => {
    const { hero } = await activeHero();
    if (!hero) return h("div.pl-quest-road.is-empty", say(5, "No hero at the gate yet."));
    const id = BigInt(hero.id);
    const p = await v("QuestFacet", "questPreview", [id]);
    const now = await chainClock();
    const s = n(hero.status);
    const refresh = () => setTimeout(() => road.redraw(), 300);
    if (s === GOLD) {
      const qid = p.goldQuestId;
      const [q, start] = await Promise.all([v("QuestFacet", "questGoldAt", [qid]), v("QuestFacet", "questGoldStart", [id, qid])]);
      const at = n(p.goldReadyAt);
      const ready = now >= at;
      const pay = await payLine(hero, q.reward);
      return drawRoad({
        hero, ready, start: n(start), at, now, title: q.name, dest: "⛰️", pay,
        countdown: ready ? null : cdown(at, { prefix: "Back in", ready: "✅ Back at the gate!", onReady: refresh, cls: "pl-quest-cd", tip: "questPreview.goldReadyAt: when the quest may end" }),
        // coming home early is refused: until the road's timer is done, the time machine is the useful thing
        // (on the testnet, which runs on real time: the countdown, and something else to do meanwhile)
        actions: [ready ? homeGoldVerb(hero, q, ctx) : skipOr(at, "Skip the road", { big: true, kind: "gold", step: "k-quest-end" }, await whileWaiting(hero)), pay.empty ? potBtn() : null],
      });
    }
    if (s === GEM) {
      const start = await v("QuestFacet", "questGemStart", [id]);
      const at = n(p.gemReadyAt);
      const ready = now >= at;
      const t = await treasureName((await v("QuestFacet", "questConfig")).gemTreasure);
      return drawRoad({
        hero, ready, start: n(start), at, now, title: "The gem mine", dest: "💎", pay: { kind: t ? "green" : "red", text: t ? `Brings back 1 × ${t}` : "Brings back nothing: no gem treasure is set" },
        countdown: ready ? null : cdown(at, { prefix: "Back in", ready: "✅ Back with the gem!", onReady: refresh, cls: "pl-quest-cd", tip: "questPreview.gemReadyAt: when the gem quest may end" }),
        actions: [ready ? homeGemVerb(hero, ctx) : skipOr(at, "Skip the road", { big: true, kind: "gold", step: "k-quest-end" }, await whileWaiting(hero))],
      });
    }
    // at the gate: the best quest this hero can take right now, or what stands in the way
    const all = [...(await v("QuestFacet", "questGoldAll"))];
    const dmgs = await Promise.all(all.map((q) => v("QuestFacet", "questGoldDamage", [id, q.id]).then(n)));
    const scored = all.map((q, i) => ({ q, dmg: dmgs[i], issues: questIssues(hero, q, dmgs[i]) }));
    const ok = scored.filter((x) => !x.issues.length).sort((a, b) => (b.q.reward > a.q.reward ? 1 : b.q.reward < a.q.reward ? -1 : 0))[0];
    const steps = ["k-quest", "k-quest-end"]; // coming home needs a quest first
    let lead = null;
    let acts = [];
    if (s !== 0) {
      lead = h("p.dim", `${hero.name} is ${statusOf(s).t.toLowerCase()}, so the road waits.`);
      acts = [await unblock(hero, { step: steps, onDone: refresh })];
    } else if (ok) {
      const pay = await payLine(hero, ok.q.reward);
      lead = rewards([{ icon: "🗺️", text: `${ok.q.name}: hits for ${ok.dmg}`, kind: "ice" }, { icon: "💰", text: pay.text, kind: pay.kind }]);
      acts = [startVerb(ctx, hero, ok.q, { big: true, step: steps }), pay.empty ? potBtn() : null];
    } else if (!scored.length) {
      lead = say(5, "The board's bare: nothing to set out on. The owner posts quests at the Owner's desk below.");
    } else {
      const first = scored[0];
      const fix = first?.issues.find((x) => x.fix === "rest") ? "rest" : first?.issues.find((x) => x.fix === "level") ? "level" : null;
      lead = h("div.pl-hero-why", (first?.issues ?? []).map((x) => h("span.chip.red", x.t)));
      acts = [
        fix === "rest"
          ? goBtn("train", `Rest ${hero.name} at the Training Grounds`, `Every quest hits harder than ${hero.name}'s ${hero.currentHealth} health; a rest puts health back`, { icon: "🛌", big: true, step: steps })
          : goBtn("monster", "Earn xp in the Monster Lair", "Every quest on the board needs a higher level; monsters pay xp, and Hero Hall turns it into levels", { icon: "🐉", big: true, step: steps }),
      ];
    }
    return h(
      "div.stack",
      h(
        "div.pl-quest-road.is-idle",
        h("span.pl-quest-gate", { "aria-hidden": "true" }, "🏰"),
        h("span.pl-quest-path", { "aria-hidden": "true" }),
        h("span.pl-quest-dest", { "aria-hidden": "true" }, "⛰️"),
        h("div.pl-quest-walker", { style: "--at:12%" }, heroArt(hero, { size: 104, pose: poseOf(hero) })),
        h("div.pl-quest-cap", h("span.chip.pl-quest-cd", s === 0 ? `🗺️ ${hero.name} waits at the gate` : `${statusOf(s).e} ${hero.name} is ${statusOf(s).t.toLowerCase()}`)),
      ),
      lead,
      h("div.station-actions", acts),
    );
  });
  return station({ icon: "🛤️", title: "The road", desc: "Where your hero is right now, and the next thing to do. A quest is two transactions: setting out fixes its time, damage and reward; coming home pays it.", wide: true, glow: true, children: [road] });
}

function startVerb(ctx, hero, q, o = {}) {
  return verb(o.label ?? `Send ${hero.name} on ${q.name}`, `questStartGold(hero, quest): ${hero.name} sets out on ${q.name}. Its time, damage and reward are fixed now.`, async () => (await guard(hero), tx("QuestFacet", "questStartGold", [BigInt(hero.id), q.id])), {
    icon: "🗺️", kind: o.kind ?? "gold", big: o.big, step: o.step, fn: "QuestFacet.questStartGold", xp: 30, quest: "quest", sound: "launch", fx: "smoke", done: `${hero.name} set out on ${q.name}`,
    after: () => depart(ctx, hero, q.name),
  });
}

function drawRoad({ hero, ready, start, at, now, title, dest, pay, countdown, actions }) {
  const total = Math.max(1, at - start);
  const pct = Math.min(1, Math.max(0, (now - start) / total));
  const pos = ready ? 86 : 12 + pct * 70;
  const left = Math.max(0, at - now);
  return h(
    "div.stack",
    h(
      `div.pl-quest-road${ready ? ".is-ready" : ".is-out"}`,
      h("span.pl-quest-gate", { "aria-hidden": "true" }, "🏰"),
      h("span.pl-quest-path", { "aria-hidden": "true" }, h("i", { style: `--from:${pct * 100}%;animation-duration:${Math.max(0.1, left)}s` })),
      h("span.pl-quest-dest", { "aria-hidden": "true" }, dest),
      h("div.pl-quest-walker", { style: `--at:${pos}%;--to:${ready ? 86 : 82}%;animation-duration:${Math.max(0.1, left)}s` }, heroArt(hero, { size: 104, pose: ready ? "win" : "walk" }), ready ? h("span.pl-quest-sack", { "aria-hidden": "true" }, "💰") : null),
      h("div.pl-quest-cap", h("b.pl-quest-title.display", title), countdown ?? h("span.chip.green.pl-quest-cd", "✅ Back at the gate: collect!")),
    ),
    rewards([{ icon: "🎁", text: pay.text, kind: pay.kind }]), // (how long is left is on the road itself)
    h("div.station-actions", actions),
  );
}

function homeGoldVerb(hero, q, ctx) {
  const b = verb(
    "Welcome them home",
    `questEndGold: ends the quest. ${hero.name} takes the road's damage and the pot pays the reward (capped by the pot and today's cap).`,
    async () => {
      await guard(hero);
      const r = await tx("QuestFacet", "questEndGold", [BigInt(hero.id), q.id]);
      const e = eventOf(r, "QuestGoldEnded");
      const paid = e?.paid ?? 0n;
      const reward = e?.reward ?? q.reward;
      if (paid > 0n) flyTo(b.isConnected ? b : null, "#hud-send", { icon: "🪙", count: 12 });
      sting(paid > 0n ? "chest" : "achievement");
      await reveal({
        title: paid > 0n ? `+${fmt(paid)} SEND` : "No SEND this time",
        subtitle: `${q.name} · ${hero.name} is home`,
        icon: paid > 0n ? "💰" : "🎒",
        rarity: paid >= 100_000n * 10n ** 18n ? "epic" : paid > 0n ? "rare" : "common",
        note: `−${n(e?.damage)} health${paid < reward ? ` · ${paid === 0n ? "the pot or today's cap paid nothing" : "capped by the pot or today's cap"}; the rest went back to the quest's budget` : ""}`,
      });
      ctx.host(5, paid > 0n ? `${fmt(paid)} SEND, straight out of the pot. Honest work, ${hero.name}.` : `Back safe, but the pot paid nothing. The owner needs to fill it at Hero Hall.`);
      return r;
    },
    { icon: "🏁", big: true, kind: "gold", fn: "QuestFacet.questEndGold", step: "k-quest-end", xp: 40, quest: "quest", sound: "quest-complete", done: `${hero.name} is home` },
  );
  return b;
}
function homeGemVerb(hero, ctx) {
  return verb(
    "Welcome them home",
    "questEndGem: ends the gem quest and mints the gem treasure to you",
    async () => {
      await guard(hero);
      const r = await tx("QuestFacet", "questEndGem", [BigInt(hero.id)]);
      const e = eventOf(r, "QuestGemEnded");
      const got = n(e?.amount);
      const name = got ? await treasureName(e.schemaId) : null;
      sting(got ? "chest" : "achievement");
      await reveal({ title: got ? `+${got} ${name}` : "Empty-handed", subtitle: `The gem mine · ${hero.name} is home`, icon: got ? "💎" : "🪨", rarity: got ? "epic" : "common", note: got ? "In your Treasure Vault" : "This world's gem quests give no treasure (the owner sets one)" });
      ctx.host(5, got ? `A ${name}! Take it to the Treasure Vault, they trade 'em up there.` : "Nothing in the sack. The owner can set the gem treasure at my desk.");
      return r;
    },
    { icon: "💎", big: true, kind: "gold", fn: "QuestFacet.questEndGem", step: "k-quest-end", xp: 35, quest: "quest", sound: "gem", done: `${hero.name} is home` },
  );
}

// --- the quest board -------------------------------------------------------------------------------
function boardStation(ctx) {
  const body = live(async () => {
    const [{ hero }, all, count, cfg] = await Promise.all([activeHero(), v("QuestFacet", "questGoldAll"), v("QuestFacet", "questGoldCount"), v("QuestFacet", "questConfig")]);
    if (!n(count)) return say(5, "The board's bare. The owner posts quests at my desk.");
    const rows = await Promise.all(
      [...all].map(async (q) => {
        if (!hero) return { q };
        const [dmg, time] = await Promise.all([v("QuestFacet", "questGoldDamage", [BigInt(hero.id), q.id]), v("QuestFacet", "questGoldTime", [BigInt(hero.id), q.id])]);
        return { q, dmg: n(dmg), time: n(time) };
      }),
    );
    const empty = cfg.pot === 0n;
    return h(
      "div.stack",
      empty ? h("div.pl-hero-why", say(5, "Heads up: the Kingdom pot is empty, so every gold quest pays 0 SEND until the owner fills it at Hero Hall."), potBtn()) : null,
      h(
        "div.pl-quest-notes",
        rows.map(({ q, dmg, time }, k) => {
          const issues = hero ? questIssues(hero, q, dmg).map((x) => x.t) : [];
          const runs = q.reward > 0n ? q.maxReward / q.reward : 0n;
          return h(
            "article.pl-quest-note",
            { style: `--tilt:${[-1.2, 0.8, -0.5, 1.1][k % 4]}deg` },
            h("div.pl-quest-pin", { "aria-hidden": "true" }),
            h("h4.pl-quest-name.display", q.name),
            h("div.pl-quest-reward", { "data-tip": "SEND paid from the pot when the hero comes home (never more than the pot holds or today's cap allows)" }, `💰 ${fmt(q.reward)}`, h("small", empty ? " SEND · pays 0 while the pot is empty" : " SEND")),
            h(
              "ul.pl-quest-terms",
              h("li", { "data-tip": "The lowest hero level that may go" }, `⭐ Level ${q.level}+`),
              h("li", { "data-tip": "questGoldDamage: the quest's damage after the hero's defense (at least 1)" }, `💥 Hits for ${hero ? dmg : n(q.damage)}`),
              h("li", { "data-tip": "questGoldTime: the quest's time, shortened by agility" }, `⏱ ${fmtLeft(hero ? time : n(q.time))}`),
              h("li", { "data-tip": "SEND this quest may still pay in total; each start reserves one reward" }, `📦 ${runs.toLocaleString("en-US")} runs left`),
            ),
            // a quest the hero can't take shows why instead of a button the contract would refuse
            issues.length ? h("div.row", issues.map((t) => h("span.chip.red", t))) : hero ? startVerb(ctx, hero, q, { label: `Send ${hero.name}`, kind: "primary" }) : null,
          );
        }),
      ),
    );
  });
  return station({ icon: "📜", title: "The quest board", desc: "Gold quests pay SEND from the Kingdom pot when your hero comes home. Health must stay above the quest's damage to set out; defense softens it, agility shortens the road.", wide: true, children: [body] });
}

function depart(ctx, hero, where) {
  const road = document.querySelector(".pl-quest-road");
  if (road) burst(road, { kind: "smoke", count: 26 });
  ctx.host(5, `And off goes ${hero.name} to ${where}! Mind the potholes.`);
  road?.scrollIntoView?.({ block: "center", behavior: "smooth" });
}

// --- the gem mine ------------------------------------------------------------------------------------
function mineStation(ctx) {
  const body = live(async () => {
    const [{ hero }, cfg] = await Promise.all([activeHero(), v("QuestFacet", "questConfig")]);
    const tName = await treasureName(cfg.gemTreasure);
    let have = null;
    if (n(cfg.gemTreasure) && has("treasure")) {
      const t = await v("TreasureFacet", "treasureSchema", [cfg.gemTreasure]).catch(() => null);
      if (t) have = await bal(t.ledgerId);
    }
    const lines = [
      h("p.dim", `A gem quest takes ${cfg.gemBaseTime} seconds less the hero's agility (at least ${cfg.gemMinTime}) and brings back ${cfg.gemReward} × ${tName ?? "nothing (no gem treasure is set)"}. The next one can start that long after the last came home. It costs no health.`),
      have !== null ? rewards([{ icon: "💎", text: `You hold ${have} × ${tName}`, kind: "ice" }]) : null,
    ];
    if (!hero) return h("div.stack", lines);
    const [p, last] = await Promise.all([v("QuestFacet", "questPreview", [BigInt(hero.id)]), v("QuestFacet", "questGemCooldown", [BigInt(hero.id)])]);
    const now = await chainClock();
    const cooling = n(last) > 0 && n(p.nextGemAt) > now;
    const busy = n(hero.status) !== 0;
    // the verb shows only when the mine will take the hero; otherwise the chips say why
    const b = cooling || busy
      ? null
      : verb(`Gem quest with ${hero.name}`, `questStartGem: ${hero.name} heads down the mine for ${fmtLeft(n(p.gemTime))}${tName ? ` and brings back a ${tName}` : " (no gem treasure is set, so it brings back nothing)"}`, async () => (await guard(hero), tx("QuestFacet", "questStartGem", [BigInt(hero.id)])), {
          icon: "⛏️", kind: "primary", fn: "QuestFacet.questStartGem", step: "k-quest", xp: 30, quest: "quest", sound: "launch", fx: "smoke", done: `${hero.name} went down the mine`,
          after: () => depart(ctx, hero, "the gem mine"),
        });
    return h(
      "div.stack",
      lines,
      h("div.row", h("span.chip.ice", { "data-tip": "questPreview.gemTime" }, `⏱ ${fmtLeft(n(p.gemTime))} for ${hero.name}`), h("span.chip", { "data-tip": "questGemCooldown: when this hero last came home from the mine" }, n(last) ? `Last home ${fmtLeft(Math.max(1, Math.round(now - n(last))))} ago` : "Never been down"), cooling ? cdown(p.nextGemAt, { prefix: "Mine opens in", ready: "Mine open", onReady: () => body.redraw() }) : h("span.chip.green", "⛏️ The mine is open"), busy ? h("span.chip.red", `${hero.name} is ${statusOf(hero.status).t.toLowerCase()}`) : null),
      h("div.station-actions", b),
    );
  });
  return station({ icon: "💎", title: "The gem mine", desc: "No SEND down here: a gem quest brings back a treasure for the Treasure Vault, where gems trade up.", children: [body] });
}

// --- fellow adventurers: the cast quest too -------------------------------------------------------------
function fellowsStation() {
  const body = live(async () => {
    const now = await chainClock();
    // the board's first quest (Village Errands in a fresh world): the one a fellow's hero sets out on
    const first = [...(await v("QuestFacet", "questGoldAll"))][0] ?? null;
    if (!first) return say(5, "The board's bare, so nobody's on the road.");
    const rows = [];
    for (const i of [5, 1, 6, 4]) {
      if (!C.accounts[i]) continue;
      const theirs = await myHeroes(C.accounts[i]);
      const x = theirs.find((y) => n(y.status) === GOLD) ?? theirs.find((y) => n(y.status) === 0) ?? null;
      if (!x) {
        if (i === 5) rows.push(h("div.pl-quest-fellow", h("span.pl-quest-face", "🧑‍🌾"), h("div.stack", h("b", "Farmer Send"), h("small.dim", "No hero yet")), fellowGo(i, null, first)));
        continue;
      }
      if (n(x.status) === GOLD) {
        const p = await v("QuestFacet", "questPreview", [BigInt(x.id)]);
        const q = await v("QuestFacet", "questGoldAt", [p.goldQuestId]);
        const ready = n(p.goldReadyAt) <= now;
        rows.push(
          h(
            "div.pl-quest-fellow",
            heroArt(x, { size: 48, pose: ready ? "win" : "walk", label: false }),
            h("div.stack", h("b", `${castName(i)}'s ${x.name}`), h("small.dim", `on ${q.name}`), ready ? h("span.chip.green", "✅ back") : cdown(p.goldReadyAt, { prefix: "back in" })),
            ready ? verb(`${castName(i)} collects`, `${castName(i)} brings ${x.name} home (questEndGold, sent by them): the pot pays them, not you`, () => castTx(i, "QuestFacet", "questEndGold", [BigInt(x.id), p.goldQuestId], { label: `brings ${x.name} home` }), { icon: "🏁", kind: "gold", xp: 5, sound: "coins", done: `${castName(i)} came home` }) : null,
          ),
        );
      } else {
        const dmg = n(await v("QuestFacet", "questGoldDamage", [BigInt(x.id), first.id]).catch(() => 1n));
        const fit = x.currentHealth > dmg && x.level >= n(first.level);
        rows.push(h("div.pl-quest-fellow", heroArt(x, { size: 48, label: false }), h("div.stack", h("b", `${castName(i)}'s ${x.name}`), h("small.dim", `❤️ ${x.currentHealth}/${x.health} · ${fit ? "idle at the gate" : "too hurt for the road"}`)), fit ? fellowGo(i, x, first) : null));
      }
      if (rows.length >= 3) break;
    }
    return rows.length ? h("div.stack", rows) : say(5, "Nobody else on the road today.");
  });
  return station({ icon: "🧑‍🌾", title: "Fellow adventurers", desc: "The cast take quests too, paid from the same pot. Watch the board's budget shrink as they go.", children: [body] });
}
function fellowGo(i, x, q) {
  return verb(`${castName(i)} sets out`, `${castName(i)} sends their hero on ${q.name} (questStartGold, sent by them; if they have no hero they get one first: minted from their wallet, or on the testnet called from the cast's free drop)`, async () => {
    const hero = x ?? (await castHero(i));
    return castTx(i, "QuestFacet", "questStartGold", [BigInt(hero.id), q.id], { label: `sends ${hero.name} on ${q.name}` });
  }, { icon: "🗺️", kind: "ghost", xp: 5, sound: "launch", fx: "smoke", done: `${castName(i)} set out` });
}

// --- the questmaster's desk (owner) ----------------------------------------------------------------------
function deskStation() {
  const f = (label, value, tip, type = "number") => {
    const input = h("input", { type, min: type === "number" ? 0 : null, step: type === "number" ? "any" : null, value, "aria-label": label, "data-tip": tip });
    return { input, el: h("label.field", label, input) };
  };
  const name = f("Name", "Dragon's Lair", "The quest's name on the board", "text");
  const reward = f("Reward (SEND)", "10000", "SEND paid per run, from the pot (the contract caps it at 10,000,000)");
  const budget = f("Budget (SEND)", "100000000", "The most SEND this quest pays in total");
  const level = f("Min level", "1", "Lowest hero level that may go");
  const dmg = f("Damage", "2", "Health it costs, before defense");
  const time = f("Time (s)", "600", "Seconds it takes, before agility (at most 7 days)");
  const qid = f("Quest #", "1", "Which quest to edit");
  const gem = f("Gem treasure #", "1", "The treasure a gem quest brings back (0 = none)");
  const int = (fx) => BigInt(Math.max(0, Math.floor(Number(fx.input.value || 0))));
  const load = h(
    "button.chip.btnlike",
    { type: "button", "data-tip": "Fills the fields from that quest on chain (questGoldAt)", onclick: async () => {
      const q = await v("QuestFacet", "questGoldAt", [int(qid)]).catch(() => null);
      if (!q) return;
      name.input.value = q.name;
      reward.input.value = fmt(q.reward).replaceAll(",", "");
      budget.input.value = fmt(q.maxReward).replaceAll(",", "");
      level.input.value = String(q.level);
      dmg.input.value = String(q.damage);
      time.input.value = String(q.time);
    } },
    "📥 Load quest #",
  );
  const owner = isOwner();
  const only = owner ? "" : " Only the owner may: the contract will refuse you.";
  return station({
    icon: "🪶",
    title: "The questmaster's desk",
    desc: "The owner's quill: post new quests, rewrite old ones (a refill of the budget, say) and choose what the gem mine yields. Runs already on the road keep the numbers they set out with.",
    tags: [owner ? { text: "👑 Your quill", kind: "gold" } : { text: "👑 Owner only", kind: "red", tip: "Only the diamond's owner may post or edit quests" }],
    wide: true,
    children: [
      h("div.pl-quest-desk", name.el, reward.el, budget.el, level.el, dmg.el, time.el),
      presets(reward.input, [["1K", "1000"], ["10K", "10000"], ["100K", "100000"]]),
      h("div.pl-quest-desk", qid.el, h("div.field.pl-quest-loadwrap", load), gem.el),
    ],
    actions: [
      verb("Post the quest", `questCreateGold(reward, budget, level, damage, time, name): pins a new gold quest to the board.${only}`, () => tx("QuestFacet", "questCreateGold", [wei(reward.input), wei(budget.input), int(level), int(dmg), int(time), name.input.value.trim() || "Quest"]), { icon: "📌", kind: "gold", fn: "QuestFacet.questCreateGold", xp: 25, sound: "stamp", done: "A new quest is on the board", fx: "sparks" }),
      verb("Rewrite quest #", `questEditGold(quest, …): rewrites that quest with the fields above. Runs already out keep their numbers.${only}`, () => tx("QuestFacet", "questEditGold", [int(qid), wei(reward.input), wei(budget.input), int(level), int(dmg), int(time), name.input.value.trim() || "Quest"]), { icon: "✍️", kind: "ghost", fn: "QuestFacet.questEditGold", xp: 20, sound: "stamp", done: "The quest is rewritten" }),
      verb("Set the gem treasure", `questSetGemTreasure(schema): which treasure a gem quest brings back (0 = none).${only}`, () => tx("QuestFacet", "questSetGemTreasure", [int(gem)]), { icon: "💎", kind: "ghost", fn: "QuestFacet.questSetGemTreasure", xp: 15, sound: "gem", done: "The mine's yield is set" }),
    ],
  });
}
