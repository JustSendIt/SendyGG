// The Training Grounds: Sendy's yard, where heroes heal and train their mana.
//   The yard              the active hero in the bunk, on the stone or ready to go,
//                         with the session's countdown and the one thing to do next
//   The bunkhouse         rest: +3 health a session, 30 s less agility (trainStartHealth / trainEndHealth)
//   The meditation stone  meditate: +1 mana a 5-minute session (trainStartMana / trainEndMana)
//   The stable            every hero you hold and when each is free again (trainPreview)
//   Training partners     the cast's heroes rest in the next bunks (sent by them)
import { C } from "../../chain.js";
import { h } from "../../ui.js";
import { eventOf, live } from "../../screens/kit.js";
import { burst, floatText } from "../../engine/juice.js";
import { grid, meter, say, station, useCss, verb } from "../../engine/ui-game.js";
import { castTx, has, n, statusOf, tx, v } from "../../screens/kingdom/common.js";
import { activeHero, castName, cdown, chainClock, fmtLeft, goBtn, guard, heroArt, heroStrip, layout, myHeroes, pickHero, poseOf, skipOr, statusTag, unblock, whileWaiting } from "./hero.js";

const RESTING = 1;
const MEDITATING = 3;

export default {
  hostWho: 1,
  async host() {
    const { hero } = await activeHero().catch(() => ({}));
    if (!hero) return "No hero, no training! Mint one at Hero Hall and bring them back here.";
    const s = n(hero.status);
    if (s === RESTING) return `${hero.name} is snoring in the bunkhouse. Wake them when the timer's done.`;
    if (s === MEDITATING) return `Shh. ${hero.name} is meditating. Five minutes, one point of mana.`;
    if (hero.currentHealth < hero.health) return `${hero.name} looks beaten up. A rest puts three health back.`;
    return `${hero.name} is fighting fit. Go and get a few bruises, then come back!`;
  },
  intro: [
    { who: 1, text: "Welcome to the Training Grounds! I'm Sendy, and I run the yard." },
    { who: 1, text: "Quests, monsters and the arena all cost health. A rest in the bunkhouse gives three back, and it's quicker the more agile your hero is." },
    { act: "point", text: "Mages want the meditation stone: five minutes for a point of mana. You start a session, wait it out, then end it to collect. Two transactions, a real timer." },
  ],

  async ready() {
    if (!has("train")) return null;
    const heroes = await myHeroes();
    const now = await chainClock();
    const done = [];
    for (const x of heroes) {
      const s = n(x.status);
      if (s !== RESTING && s !== MEDITATING) continue;
      const p = await v("TrainFacet", "trainPreview", [BigInt(x.id)]);
      if (n(s === RESTING ? p.healthReadyAt : p.manaReadyAt) <= now) done.push(x);
    }
    return done.length ? { count: done.length, text: `${done[0].name} finished training: end the session to collect` } : null;
  },

  play(root) {
    useCss("css/play/hero.css");
    useCss("css/play/train.css");
    root.append(...layout(heroStrip({ what: "the Training Grounds" }), [yardStation(), bunkStation(), stoneStation(), stableStation(), partnersStation()]));
  },
};

// --- the verbs -------------------------------------------------------------------------------
// Each verb is drawn only when the contract would accept it; otherwise the
// place shows why, and the next useful thing to do.
function restVerb(hero, o = {}) {
  return verb("Rest in the bunkhouse", `trainStartHealth: ${hero.name} lies down for a session and gets +3 health when you end it`, async () => (await guard(hero), tx("TrainFacet", "trainStartHealth", [BigInt(hero.id)])), {
    icon: "🛌", kind: o.kind ?? "primary", big: o.big, step: o.step, sub: `${hero.health - hero.currentHealth} health to heal`, fn: "TrainFacet.trainStartHealth", xp: 15, sound: "time", done: `${hero.name} is resting`, fx: "smoke",
  });
}
function wakeVerb(hero, o = {}) {
  return verb("Wake up", "trainEndHealth: ends the rest and adds the health", async () => (await guard(hero), tx("TrainFacet", "trainEndHealth", [BigInt(hero.id)])), {
    icon: "☀️", kind: "gold", big: o.big, step: o.step, fn: "TrainFacet.trainEndHealth", xp: 25, quest: "train", sound: "powerup", fx: "hearts", done: `${hero.name} is rested`,
    float: (r) => {
      const e = eventOf(r, "TrainHealthEnded");
      return `+${Math.max(0, n(e?.currentHealth) - hero.currentHealth)} ❤️`;
    },
    floatKind: "heal",
  });
}
function meditateVerb(hero, o = {}) {
  return verb("Meditate on the stone", "trainStartMana: a 5-minute session for +1 mana", async () => (await guard(hero), tx("TrainFacet", "trainStartMana", [BigInt(hero.id)])), {
    icon: "🧘", kind: o.kind ?? "primary", big: o.big, step: o.step, sub: `${hero.maxMana - hero.mana} mana to restore`, fn: "TrainFacet.trainStartMana", xp: 15, sound: "magic", done: `${hero.name} is meditating`, fx: "magic",
  });
}
function endMeditateVerb(hero, o = {}) {
  return verb("End meditation", "trainEndMana: ends the session and adds the mana", async () => (await guard(hero), tx("TrainFacet", "trainEndMana", [BigInt(hero.id)])), {
    icon: "🌅", kind: "gold", big: o.big, step: o.step, fn: "TrainFacet.trainEndMana", xp: 25, quest: "train", sound: "powerup", fx: "magic", done: `${hero.name} meditated`,
    float: (r) => `+${Math.max(0, n(eventOf(r, "TrainManaEnded")?.mana) - hero.mana)} 🔮`,
    floatKind: "info",
  });
}
const why = (...t) => h("div.pl-hero-why", t.filter(Boolean).map((x) => (typeof x === "string" ? h("span.chip", x) : x)));
const troubleBtn = (o = {}) => goBtn("monster", "Find some trouble in the Monster Lair", "A hero at full health and mana has nothing to train. Fights in the Monster Lair cost health and pay xp; then come back and rest.", { icon: "🐉", ...o });

/** A bar that fills from now to the end of the session, on the chain's clock. */
function sessionBar(start, end, now, kind) {
  const total = Math.max(1, end - start);
  const done = Math.min(total, Math.max(0, now - start));
  const left = Math.max(0, end - now);
  const pct = (100 * done) / total;
  return h("div.pl-train-prog", { "data-tip": "The session, on the chain's clock", role: "progressbar", "aria-valuemin": "0", "aria-valuemax": "100", "aria-valuenow": String(Math.round(pct)) }, h(`i.${kind}`, { style: `--from:${pct}%;animation-duration:${Math.max(0.1, left)}s` }));
}

// --- the yard ---------------------------------------------------------------------------------
function yardStation() {
  const yard = live(async () => {
    const { hero } = await activeHero();
    if (!hero) return h("div.pl-train-yard.is-empty", say(1, "The yard is empty. Mint a hero at Hero Hall and I'll show them around."));
    const id = BigInt(hero.id);
    const [p, hs, ms] = await Promise.all([v("TrainFacet", "trainPreview", [id]), v("TrainFacet", "trainHealthStart", [id]), v("TrainFacet", "trainManaStart", [id])]);
    const now = await chainClock();
    const s = n(hero.status);
    let where = "yard";
    let caption = null;
    let actions = [];
    let bar = null;
    const celebrate = () => setTimeout(() => yard.redraw(), 300);
    if (s === RESTING) {
      where = "bunk";
      const at = n(p.healthReadyAt);
      const ready = now >= at;
      bar = sessionBar(n(hs), at, now, "hp");
      caption = ready ? h("span.chip.green.pl-train-cd", "✅ Rested: wake them up") : cdown(at, { prefix: "Rested in", ready: "✅ Rested!", onReady: celebrate, cls: "pl-train-cd", tip: "trainPreview.healthReadyAt: when the rest may end" });
      // waking early is refused, so until the timer is done the useful thing is the time machine
      // (on the testnet, which runs on real time: the countdown, and something else to do meanwhile)
      actions = ready ? [wakeVerb(hero, { big: true, step: "k-wake" })] : [skipOr(at, "Skip the nap", { big: true, kind: "gold", step: "k-wake" }, await whileWaiting(hero))];
    } else if (s === MEDITATING) {
      where = "stone";
      const at = n(p.manaReadyAt);
      const ready = now >= at;
      bar = sessionBar(n(ms), at, now, "mp");
      caption = ready ? h("span.chip.green.pl-train-cd", "✅ Done: end the session") : cdown(at, { prefix: "Done in", ready: "✅ Enlightened!", onReady: celebrate, cls: "pl-train-cd", tip: "trainPreview.manaReadyAt: when the meditation may end" });
      actions = ready ? [endMeditateVerb(hero, { big: true, step: "k-wake" })] : [skipOr(at, "Skip the wait", { big: true, kind: "gold", step: "k-wake" }, await whileWaiting(hero))];
    } else if (s === 0) {
      const hurt = hero.currentHealth < hero.health;
      const thirsty = hero.mana < hero.maxMana;
      const cooling = n(p.nextManaAt) > now;
      caption = h("span.chip.pl-train-cd", hurt ? `❤️ ${hero.health - hero.currentHealth} health to heal` : thirsty ? `🔮 ${hero.maxMana - hero.mana} mana to restore` : "💪 Fighting fit");
      const steps = ["k-train", "k-wake"]; // a session has to start before it can end
      const canMeditate = thirsty && !cooling;
      if (hurt) actions = [restVerb(hero, { big: true, step: steps }), canMeditate ? meditateVerb(hero, { kind: "ghost" }) : null];
      else if (canMeditate) actions = [meditateVerb(hero, { big: true, step: steps })];
      else if (thirsty) actions = [cdown(p.nextManaAt, { prefix: "The stone is free in", ready: "The stone is free", onReady: celebrate }), skipOr(p.nextManaAt, "Skip ahead", { big: true, kind: "gold", step: steps }, await whileWaiting(hero))];
      else actions = [troubleBtn({ big: true, step: steps }), h("small.dim", "Full health and mana: the bunk and the stone would refuse (trainStartHealth, trainStartMana).")];
    } else {
      caption = h("span.chip.gold.pl-train-cd", `${statusOf(s).e} ${hero.name} is ${statusOf(s).t.toLowerCase()}`);
      actions = [await unblock(hero, { step: ["k-train", "k-wake"] })];
    }
    return h(
      "div.stack",
      h(
        `div.pl-train-yard.at-${where}`,
        h("div.pl-train-bunk", { "aria-hidden": "true" }, h("span", "🛏️"), h("small", "Bunkhouse")),
        h("div.pl-train-dummy", { "aria-hidden": "true" }, h("span", "🎯"), h("small", "Sparring post")),
        h("div.pl-train-stone", { "aria-hidden": "true" }, h("span", "🪨"), h("small", "Meditation stone")),
        h("div.pl-train-hero", heroArt(hero, { size: 118, pose: poseOf(hero) })),
        h("div.pl-train-cap", caption),
      ),
      bar,
      h("div.station-actions", actions),
    );
  });
  return station({ icon: "🏋️", title: "The yard", desc: "Your active hero, and the one thing to do next. A session is two transactions: start it, wait out the timer on the chain's clock, end it to collect.", wide: true, glow: true, children: [yard] });
}

// --- the bunkhouse ------------------------------------------------------------------------------
function bunkStation() {
  const body = live(async () => {
    const [{ hero }, cfg] = await Promise.all([activeHero(), v("TrainFacet", "trainConfig")]);
    const rule = h("p.dim", `+${n(cfg.healthGain)} health a session. A session takes ${n(cfg.healthBaseTime)} seconds less the hero's agility, never under ${n(cfg.healthMinTime)} (trainConfig).`);
    if (!hero) return rule;
    const id = BigInt(hero.id);
    const [p, hs] = await Promise.all([v("TrainFacet", "trainPreview", [id]), v("TrainFacet", "trainHealthStart", [id])]);
    const now = await chainClock();
    const s = n(hero.status);
    const ready = s === RESTING && now >= n(p.healthReadyAt);
    return h(
      "div.stack",
      rule,
      meter({ label: `${hero.name}'s health`, icon: "❤️", kind: "hp", value: hero.currentHealth, max: hero.health, tip: "Current health out of max health" }),
      h("div.row", h("span.chip.ice", { "data-tip": "trainPreview.healthTime: this hero's session length" }, `⏱ ${n(p.healthTime)} s a session for ${hero.name}`), s === RESTING ? h("span.chip", { "data-tip": "trainHealthStart: when this rest began (chain time)" }, `🛌 Lay down ${fmtLeft(Math.max(1, Math.round(now - n(hs))))} ago`) : null),
      s === RESTING
        ? ready
          ? h("div.station-actions", wakeVerb(hero))
          : why(cdown(p.healthReadyAt, { prefix: "Rested in", ready: "✅ rested" }), "waking early is refused")
        : s !== 0
          ? why(`${hero.name} is ${statusOf(s).t.toLowerCase()}`)
          : hero.currentHealth < hero.health
            ? h("div.station-actions", restVerb(hero, { kind: "ghost" }))
            : why("❤️ Full health: nothing to heal (trainStartHealth would refuse)"),
    );
  });
  return station({ icon: "🛌", title: "The bunkhouse", desc: "Rest is how heroes heal between fights. Ending the rest early is refused, so the timer is real.", children: [body] });
}

// --- the meditation stone ---------------------------------------------------------------------------
function stoneStation() {
  const body = live(async () => {
    const [{ hero }, cfg] = await Promise.all([activeHero(), v("TrainFacet", "trainConfig")]);
    const rule = h("p.dim", `+${n(cfg.manaGain)} mana a session of ${fmtLeft(n(cfg.manaTime))}. The next session can start ${n(cfg.manaCooldown)} s after the last one ended (trainConfig).`);
    if (!hero) return rule;
    const id = BigInt(hero.id);
    const [p, ms] = await Promise.all([v("TrainFacet", "trainPreview", [id]), v("TrainFacet", "trainManaStart", [id])]);
    const now = await chainClock();
    const s = n(hero.status);
    const ready = s === MEDITATING && now >= n(p.manaReadyAt);
    const cooling = n(p.nextManaAt) > now;
    return h(
      "div.stack",
      rule,
      meter({ label: `${hero.name}'s mana`, icon: "🔮", kind: "mp", value: hero.mana, max: hero.maxMana, tip: "Mana out of max mana: magic monsters spend it" }),
      h(
        "div.row",
        s === MEDITATING ? h("span.chip", { "data-tip": "trainManaStart: when this meditation began (chain time)" }, `🧘 Sat down ${fmtLeft(Math.max(1, Math.round(now - n(ms))))} ago`) : null,
        s !== MEDITATING && cooling ? cdown(p.nextManaAt, { prefix: "Next session in", ready: "Ready for another", tip: "trainPreview.nextManaAt" }) : null,
      ),
      s === MEDITATING
        ? ready
          ? h("div.station-actions", endMeditateVerb(hero))
          : why(cdown(p.manaReadyAt, { prefix: "Done in", ready: "✅ done" }), "ending early is refused")
        : s !== 0
          ? why(`${hero.name} is ${statusOf(s).t.toLowerCase()}`)
          : hero.mana >= hero.maxMana
            ? why("🔮 Full mana: nothing to restore (trainStartMana would refuse)")
            : cooling
              ? null
              : h("div.station-actions", meditateVerb(hero, { kind: "ghost" })),
    );
  });
  return station({ icon: "🧘", title: "The meditation stone", desc: "Mages live on mana: magic monsters spend it and it only comes back here, one point a session.", children: [body] });
}

// --- the stable ---------------------------------------------------------------------------------------
function stableStation() {
  const body = live(async () => {
    const heroes = await myHeroes();
    if (!heroes.length) return h("p.dim", "No heroes in the stable yet.");
    const now = await chainClock();
    const rows = await Promise.all(
      heroes.map(async (x) => {
        const s = n(x.status);
        let when = null;
        if (s === RESTING || s === MEDITATING) {
          const p = await v("TrainFacet", "trainPreview", [BigInt(x.id)]);
          when = n(s === RESTING ? p.healthReadyAt : p.manaReadyAt);
        }
        return { x, when };
      }),
    );
    return h(
      "div.pl-train-stable",
      rows.map(({ x, when }) =>
        h(
          "button.pl-train-stall",
          { type: "button", "data-tip": `Makes ${x.name} your active hero`, onclick: () => pickHero(x.id) },
          heroArt(x, { size: 54, pose: poseOf(x), label: false }),
          h("span.pl-train-stall-main", h("b", x.name), h("small", `❤️ ${x.currentHealth}/${x.health} · 🔮 ${x.mana}/${x.maxMana}`)),
          when ? (when > now ? cdown(when, { prefix: "done in", ready: "✅ done" }) : h("span.chip.green", "✅ done")) : statusTag(x),
        ),
      ),
    );
  });
  return station({ icon: "🐴", title: "The stable", desc: "Every hero you hold, and when each one finishes its session (trainPreview). Pick one to bring it into the yard.", children: [body] });
}

// --- training partners: the cast in the next bunks ---------------------------------------------------
function partnersStation() {
  const body = live(async () => {
    const now = await chainClock();
    const out = [];
    for (const i of [1, 6, 4, 2, 5, 3, 7]) {
      if (!C.accounts[i]) continue;
      const theirs = await myHeroes(C.accounts[i]);
      for (const x of theirs) {
        const s = n(x.status);
        const hurt = x.currentHealth < x.health;
        if (s === RESTING) {
          const p = await v("TrainFacet", "trainPreview", [BigInt(x.id)]);
          const ready = n(p.healthReadyAt) <= now;
          out.push(
            partnerRow(i, x, ready ? h("span.chip.green", "✅ rested") : cdown(p.healthReadyAt, { prefix: "up in", ready: "✅ rested" }), !ready ? null : verb(x.name === castName(i) ? `${castName(i)} wakes up` : `${castName(i)} wakes ${x.name}`, `${castName(i)} ends the rest (trainEndHealth, sent by them)`, () => castTx(i, "TrainFacet", "trainEndHealth", [BigInt(x.id)], { label: `wakes ${x.name}` }), { icon: "☀️", kind: ready ? "gold" : "ghost", xp: 5, sound: "powerup", fx: "hearts", done: `${castName(i)}'s hero is rested` })),
          );
        } else if (s === 0 && hurt) {
          out.push(partnerRow(i, x, h("span.chip", `❤️ ${x.currentHealth}/${x.health}`), verb(x.name === castName(i) ? `${castName(i)} takes a rest` : `${castName(i)} rests ${x.name}`, `${castName(i)} puts their hero to bed (trainStartHealth, sent by them)`, () => castTx(i, "TrainFacet", "trainStartHealth", [BigInt(x.id)], { label: `rests ${x.name}` }), { icon: "🛌", kind: "ghost", xp: 5, sound: "time", done: `${castName(i)}'s hero is resting` })));
        }
        if (out.length >= 4) break;
      }
      if (out.length >= 4) break;
    }
    return out.length ? h("div.pl-train-partners", out) : say(1, "Nobody else needs a bunk right now. After a day in the Colosseum they will!");
  });
  return station({ icon: "🤝", title: "Training partners", desc: "The cast's heroes heal here too. When one is hurt, its holder puts it to bed and wakes it, from their own account.", wide: true, children: [body] });
}
const partnerRow = (i, x, chip, act) => h("div.pl-train-partner", heroArt(x, { size: 48, pose: poseOf(x), label: false }), h("div.pl-train-stall-main", h("b", `${x.name}`), h("small", `${castName(i)}'s hero`), chip), act);
