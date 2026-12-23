// playtest.mjs steps for Season Hall's pass (game/public/js/game/play/season.js): every item shows the season XP it
// asks (seasonItem(id).xpNeeded), and none is offered to claim below it. As a guest (no season XP) or a Send ID:
//   node game/tools/playtest.mjs --url <origin>/season --script game/tools/season-pass-steps.js --shots <dir>
// Opens the weeks one by one. Returns the cards by state, those without an XP number, any Claim offered for an item the
// XP doesn't reach, and the "For you" lists a Send ID lands on.
const pass = await until(() => document.querySelector(".pl-season-strip [data-tab]"), 90000);
if (!pass) return { noPass: true, path: location.pathname, text: document.body.innerText.slice(0, 400) };
await sleep(2000);
const { view } = await import("/js/game.js");
const [season, week] = await view("SeasonsViewFacet", "seasonNow");
const rules = (await view("SeasonsViewFacet", "seasonRules")).rules;
const num = (s) => Number(String(s).replace(/[^\d]/g, ""));
const text = (el) => el?.innerText.replace(/\s+/g, " ").trim() ?? null;
const lists = [...document.querySelectorAll(".pl-season-list")].map(text);
await shot("season-for-you");
const cards = [];
const tabs = [...document.querySelectorAll(".pl-season-strip [data-tab]")].map((t) => t.dataset.tab).filter((t) => /^\d+$/.test(t));
for (const t of tabs) {
  document.querySelector(`.pl-season-strip [data-tab="${t}"]`).click();
  await sleep(150);
  for (const c of document.querySelectorAll(".pl-season-panel .pl-season-item")) {
    const lv = c.querySelector(".pl-season-lv")?.textContent ?? "";
    const foot = c.lastElementChild?.textContent ?? "";
    const xp = /([\d,]+) XP/.exec(lv)?.[1] ?? null;
    cards.push({ week: Number(t), name: c.querySelector(".pl-season-name")?.textContent, state: [...c.classList].find((x) => x.startsWith("is-"))?.slice(3), lv, foot, xp: xp && num(xp), claim: Boolean(c.querySelector("button")) && /Claim/.test(foot) });
  }
  if (Number(t) === Number(week)) await shot("season-week");
}
const mine = await import("/js/sendrh/rh.js").then((m) => m.RH?.account).catch(() => null);
const have = mine ? Number(await view("SeasonsViewFacet", "seasonXp", [season, BigInt(mine)])) : 0;
const by = {};
for (const c of cards) by[c.state] = (by[c.state] ?? 0) + 1;
return {
  season: Number(season),
  week: Number(week),
  curve: [rules.itemsPerWeek, rules.dayXp, rules.firstDays100, rules.weekDays100, rules.weekSqDays100, rules.idxDays100].map(Number),
  account: mine ? Number(mine) : null,
  seasonXp: have,
  lists,
  foot: text(document.querySelector(".pl-season-lead")),
  cards: cards.length,
  byState: by,
  withoutXp: cards.filter((c) => !c.xp).map((c) => c.name),
  claimBelowXp: cards.filter((c) => c.claim && c.xp > have).map((c) => `${c.name} (${c.xp})`),
  sample: cards.slice(0, 6).concat(cards.slice(-3)),
};
