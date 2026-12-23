// The hub (the old home screen; #hub now leads to the world map): daily
// check-in and streak, today's quests, the campaign, and the world's districts.
// The world is built before anyone plays (lib/forge-world.ts), so the hub only
// shows what is in it; nothing here builds or cuts the Send diamond.
import { C } from "../chain.js";
import { campaign, nextStep, settleCampaign } from "../campaign.js";
import { P, checkedInToday, checkIn, dailyQuests, levelOf, rankOf } from "../state.js";
import { btn, h } from "../ui.js";
import { go } from "../nav.js";
import { pathOf } from "../routes.js";

export function render(root) {
  settleCampaign();
  const step = nextStep();
  const lv = levelOf(P.xp);
  root.append(
    h("h1.section-title", `Welcome back, ${P.name || "Sender"}`),
    h("p.section-sub", `${rankOf(lv.level)} · level ${lv.level}. Every button sends a real transaction to a real ERC-2535 diamond: the Send diamond, built with every module of the world.`),
    h(
      "div.card.flat",
      { style: { marginBottom: "1rem" } },
      h(
        "div.row.top",
        h("div.sendy", { "aria-hidden": "true" }),
        h(
          "div.speech",
          { style: { flex: 1 } },
          step
            ? [h("b", `Next: ${step.title}. `), step.text, " ", h("a", { href: pathOf(step.where)?.path ?? "/" }, "Go there →")]
            : "You've done every step of the campaign. Keep your streak going: daily quests change every day, and your farms keep growing while you're away.",
        ),
      ),
    ),
    h("div.grid.cols-3", checkinCard(), questsCard(), campaignCard()),
    h("h2.section-title", { style: { marginTop: "1.6rem" } }, "World map"),
    h("p.section-sub", "Each district is a group of modules, every one already in the Send diamond. Open a district's buildings from the map."),
    worldMap(),
  );
}

function checkinCard() {
  const done = checkedInToday();
  const b = btn(done ? "✅ Checked in today" : "✅ Check in", done ? "Come back tomorrow to keep the streak going" : "Claims today's check-in bonus: XP and shards, more the longer your streak", (e) => {
    if (checkIn(e.currentTarget)) go("hub");
  }, { kind: "primary", disabled: done, cls: "btn-block" });
  return h(
    "div.card.gold-card",
    h("div.card-h", h("span.emoji", "📅"), h("h3", "Daily check-in")),
    h("div.forge-streak", h("span.forge-flame", "🔥"), h("div", h("div.forge-days", String(P.streak.count)), h("div.dim", `day streak · best ${P.streak.best}`))),
    h("div", { style: { marginTop: "0.8rem" } }, b),
    h("p.note-honest", "Once per calendar day. Miss a day and the streak starts again. The time machine moves the chain's clock, not this one."),
  );
}

function questsCard() {
  const qs = dailyQuests();
  return h(
    "div.card",
    h("div.card-h", h("span.emoji", "🎯"), h("h3", "Today's quests")),
    h(
      "div.stack",
      qs.map((q) => h(`div.quest${q.done ? ".done" : ""}`, h("span.check", q.done ? "✓" : ""), h("div", h("div", q.text), h("div.bar", h("i", { style: { width: `${(100 * q.progress) / q.target}%` } }))), h("span.chip.green", `+${q.xp}`))),
    ),
    h("p.note-honest", "Three new quests every day, drawn from the districts you have opened. Finish all three for a bonus."),
  );
}

function campaignCard() {
  const steps = campaign();
  const doneCount = steps.filter((s) => s.done()).length;
  const chapters = [...new Set(steps.map((s) => s.ch))];
  return h(
    "div.card.ice-card",
    h("div.card-h", h("span.emoji", "📜"), h("h3", "Campaign"), h("span.spacer"), h("span.chip.ice", `${doneCount}/${steps.length}`)),
    h("div.bar.ice", h("i", { style: { width: `${(100 * doneCount) / steps.length}%` } })),
    h(
      "div.stack",
      { style: { marginTop: "0.7rem", maxHeight: "330px", overflow: "auto" } },
      chapters.map((ch) =>
        h(
          "div",
          h("div.kicker", ch),
          steps.filter((s) => s.ch === ch).map((s) => h("div.row", { style: { margin: "0.2rem 0" } }, h("span", s.done() ? "✅" : "⬜"), h("a", { href: pathOf(s.where)?.path ?? "/", "data-tip": s.text, style: { color: s.done() ? "var(--text-dim)" : "var(--text)" } }, s.title))),
        ),
      ),
    ),
  );
}

function worldMap() {
  const groups = [...new Set(C.world.modules.map((m) => m.group))];
  return h(
    "div.grid.cols-3",
    groups.map((g) => {
      const mods = C.world.modules.filter((m) => m.group === g);
      const open = mods.filter((m) => P.world.modules[m.id]);
      const emoji = g === "Kingdoms" ? "🏰" : g === "Send Farms" ? "🌾" : g === "Send Frontier" ? "🤠" : "💎";
      return h(
        "div.card.district",
        h("div.row", h("span.big-emoji", emoji), h("div", h("h3", g), h("div.dim", `${open.length} of ${mods.length} modules in the world`))),
        h(
          "div.stack",
          { style: { gap: "0.35rem", marginTop: "0.6rem" } },
          mods.map((m) => h("div.row.between", h("span", { "data-tip": m.summary }, P.world.modules[m.id] ? "✅ " : "⬜ ", m.title), P.world.modules[m.id] ? h("span.chip.green", `${P.world.modules[m.id].selectors} fns`) : null)),
        ),
        h("div.row", { style: { marginTop: "0.8rem" } }, open.length ? btn("Open the map →", "Walk the world map to this district's buildings", () => (go("map")), { kind: "primary" }) : null),
      );
    }),
  );
}
