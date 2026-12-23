// A new Sendling's stats as its first present reveals them (present.js): the rarity it rolled (1–10; every Sendling
// starts at level 1 with 0 XP, the owner 2026-12-14) on a row
// of ten pips a light runs along, slowing, until it lands and the pips up to it fill; its base Shine (its base rarity)
// counting up; Frenship, 0 for a new one (+1 a day you play and earn XP); its element and its element gear (the tier
// it shows: a new one wears the plain base set, a tier more every 10 levels by a skill-tree pick), once the world has
// the elements module; and every one of the Sendlands' thirteen skills with its value (stats.js skillsEl). Original
// art: lime and white, pink never more than an accent.
//
//   const card = statCard(s);  parent.append(card.el);  await card.play();   // s: stats.js statsOf(id)
import { h } from "../../ui.js";
import { SFX } from "../../sfx.js";
import { rarityOfShine } from "./data.js";
import { SKILLS, skillsEl } from "./stats.js";
import { ELEMENTS, gearTitle } from "./elements.js";
import { START_LEVELS, rollRun, rollWord } from "./pickplan.js";
import { sleep, reducedMotion as still } from "../../helpers.js";

const RARITY = { common: "Common", rare: "Rare", epic: "Epic", legendary: "Legendary" };

/**
 * Its element (its box's: 0 Fire … 5 Ice, elements.js) and the element gear it shows (`gearTier` 0–9), as one fact; none
 * when the stats carry no element (a world without the elements module).
 */
function elementFact(s) {
  const E = ELEMENTS[Number(s.element)];
  if (s.element == null || !E) return null;
  const tier = Math.max(0, Math.min(9, Number(s.gearTier ?? 0)));
  const paths = E.branches.map((b) => b.name).join(" or ");
  return h(
    "span.fs-fact.fs-element",
    { "data-stat": "element", style: { "--el": E.palette.body }, "data-tip": `A ${E.name} Sendling. Its gear: ${gearTitle(s.element, tier)}, ${E.lines[tier]}. It grows a tier every 10 levels, by a skill-tree pick (${paths}).` },
    h("i", { "aria-hidden": "true" }, E.icon),
    h("small", `${s.elementName || E.name} Sendling`),
    h("b", gearTitle(s.element, tier)),
    h("em", `Gear tier ${tier}${tier ? "" : " · grows from Lv 10"}`),
  );
}

/**
 * The card for stats `s` (stats.js statsOf: { baseLevel, level, baseShine, skills[13], boosts[13], gearBoosts?, frenship,
 * element?, elementName?, gearTier? }).
 * play() rolls the level and counts the Shine up (at once with reduced motion); onLand(level, big) fires as it lands.
 */
export function statCard(s, { onLand = () => {} } = {}) {
  const level = Math.max(1, Math.min(START_LEVELS, Number(s.baseLevel || s.level || 1)));
  const frenship = Number(s.frenship ?? s.pats ?? 0);
  const rar = rarityOfShine(Number(s.baseShine));
  const pips = Array.from({ length: START_LEVELS }, (_, i) => h("i.fs-pip", { "data-n": String(i + 1), style: { "--i": String(i) } }, String(i + 1)));
  const num = h("b.fs-roll-num", "?");
  const word = h("span.fs-roll-word", { "aria-live": "polite" }, "Rolling its rarity…");
  const shine = h("b.fs-shine-num", "0");
  const roll = h(
    "div.fs-roll",
    { role: "group", "aria-label": `Rarity: ${level} of ${START_LEVELS}` },
    h("div.fs-roll-head", h("span.fs-roll-lv", "★"), num, h("div.fs-roll-side", h("small", "Rarity, rolled 1–10"), word)),
    h("div.fs-pips", { "aria-hidden": "true" }, pips),
  );
  const facts = h(
    "div.fs-facts",
    h("span.fs-fact", { "data-tip": `Base Shine: 300 + 30 × its rarity roll (${rar}). What it wears adds more.` }, h("i", { "aria-hidden": "true" }, "✨"), h("small", "Base Shine"), shine, h(`em.fs-rar.rar-${rar}`, RARITY[rar] ?? rar)),
    h("span.fs-fact", { "data-stat": "level", "data-tip": "Its level: every Sendling starts at level 1 with 0 XP and grows with the XP it earns" }, h("i", { "aria-hidden": "true" }, "🌱"), h("small", "Level"), h("b", "1"), h("em", "grows as you play")),
    h("span.fs-fact", { "data-tip": "Frenship: +1 each day you play and earn XP with it" }, h("i", { "aria-hidden": "true" }, "💚"), h("small", "Frenship"), h("b", String(frenship)), h("em", "+1 a day you play")),
    elementFact(s),
  );
  const skills = skillsEl({ ...s, boosts: s.boosts ?? s.skills.map(() => 0) });
  [...skills.children].forEach((c, i) => c.style.setProperty("--d", `${i * 45}ms`));
  const el = h("section.fs-stats", { "aria-label": "Its stats" }, roll, facts, h("h4.fs-stats-sub", `Skills · all ${SKILLS.length}`), skills);

  async function play() {
    const quick = still();
    if (!quick) {
      for (const { level: l, ms } of rollRun(level)) {
        pips.forEach((p, i) => p.classList.toggle("lit", i === l - 1));
        num.textContent = String(l);
        SFX.play("tap");
        await sleep(ms);
        if (!el.isConnected) return;
      }
    }
    const w = rollWord(level);
    pips.forEach((p, i) => (p.classList.remove("lit"), p.classList.toggle("on", i < level)));
    num.textContent = String(level);
    word.textContent = w.word;
    roll.classList.add("landed", w.big ? "big" : "ok");
    SFX.play(w.sound);
    onLand(level, w.big);
    // the Shine counts up from the floor every Sendling starts at
    const to = Number(s.baseShine), from = 300, t0 = performance.now(), dur = quick ? 0 : 700;
    await new Promise((done) => {
      const step = () => {
        const k = dur ? Math.min(1, (performance.now() - t0) / dur) : 1;
        shine.textContent = String(Math.round(from + (to - from) * (1 - (1 - k) ** 3)));
        if (k < 1 && el.isConnected) setTimeout(step, 30);
        else done();
      };
      step();
    });
    el.classList.add("shown");
  }
  return { el, play, level };
}
