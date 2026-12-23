// The Codex Library: the book of every function in the realm. Sendy is the librarian.
//   The great book         how much of the realm you have mastered, with its milestones
//   Function of the day    one function a day to master, for a bonus
//   Almost there           the buildings closest to done, with what's left in each
//   The shelves            every building as a book: its progress, and a way in
// It has no facets of its own: it reads the Codex (P.done) the other buildings fill.
// Functions only the Send diamond's owner may call are marked "👑 owner only";
// on the testnet, where the owner is the world's keeper, they don't count
// against a player who isn't (meta.js counts()).
import { C, NET } from "../../chain.js";
import { P, gainXP, mastered, save, stepDone, today } from "../../state.js";
import { SFX } from "../../sfx.js";
import { clear, h } from "../../ui.js";
import { burst, countUp, reveal } from "../../engine/juice.js";
import { DAY_MS, nextReset } from "../../engine/dayclock.js";
import { achievementState, codexStats, counts, isOwnerOnly, moduleFns, moduleMastery, roleLabel } from "../../engine/meta.js";
import { LOCATIONS, placeOf } from "../../engine/locations.js";
import { areaName, byArea } from "../../meta/area.js";
import { grid, meter, rewards, say, stat, station, tile, useCss } from "../../engine/ui-game.js";

const MILESTONES = [[10, "Codex Apprentice"], [25, "Codex Journeyman"], [50, "Codex Adept"], [75, "Codex Master"], [100, "Codex Grandmaster"]];
const CORE_HOME = { DiamondLoupeFacet: "forge", DiamondCutFacet: "lab", OwnershipFacet: "crown" };
const FOTD_XP = 60;
const FOTD_SHARDS = 10;

const split = (id) => {
  const [facet, name] = id.slice(3).split(".");
  return { facet, name };
};
const fragOf = (facet, name) => C.ifaces[facet]?.fragments.find((f) => f.type === "function" && f.name === name) ?? null;
const sigOf = (id) => {
  const { facet, name } = split(id);
  return fragOf(facet, name)?.format("sighash") ?? `${name}()`;
};
const kindOf = (id) => {
  const f = fragOf(split(id).facet, split(id).name);
  return !f ? "send" : ["view", "pure"].includes(f.stateMutability) ? "view" : f.stateMutability === "payable" ? "payable" : "send";
};
function hash(s) {
  let x = 2166136261;
  for (const c of s) x = Math.imul(x ^ c.charCodeAt(0), 16777619) >>> 0;
  return x;
}
const pct = (d, a) => (a ? Math.round((100 * d) / a) : 0);
const rarityOf = (p, built) => (!built ? "common" : p >= 100 ? "legendary" : p >= 60 ? "epic" : p > 0 ? "rare" : "common");

/** Every module with its location, whether it's in the world, and its Codex progress (what counts for you). */
function books() {
  return (C.world?.modules ?? []).map((m) => {
    const fns = [...new Set(moduleFns(m))].filter(counts);
    const st = moduleMastery(m.id);
    return { m, loc: LOCATIONS[placeOf(m.id) ?? m.id], built: Boolean(P.world.modules[m.id]), fns, done: st.done, all: st.all, ownerOnly: st.ownerOnly };
  });
}
/** A "👑" mark for an owner-only function. */
const crown = (id) => (isOwnerOnly(id) ? "👑 " : "");
/**
 * The diamond's core (cut, loupe, ownership), as codexStats() counts it: whatever
 * the engine's total holds beyond the buildings' modules. 0 / 0 while the engine
 * counts modules only, and then the core book stays off the shelf.
 */
function coreBook() {
  const s = codexStats();
  let all = 0;
  let done = 0;
  for (const m of C.world?.modules ?? []) {
    const fns = moduleFns(m).filter(counts); // counted exactly as codexStats counts them
    all += fns.length;
    done += fns.filter(mastered).length;
  }
  return { all: Math.max(0, s.all - all), done: Math.max(0, s.done - done) };
}
/** Where to master a function: the building's Codex tab (core functions: the Forge Peak building that plays them). */
const homeOf = (id, modId) => {
  const { facet } = split(id);
  if (CORE_HOME[facet]) return [CORE_HOME[facet], "play"];
  if (facet === "AdminFacet") return ["watchtower", "codex"];
  return [placeOf(modId) ?? modId, "codex"]; // a SendRH module's home is its Send Town place
};

/** Today's function: picked once a day from what you haven't mastered in the buildings you've built. */
function functionOfTheDay() {
  const day = (P.days[today()] ??= { quests: [], bonus: false });
  if (!day.fotd) {
    const pool = books().filter((b) => b.built).flatMap((b) => b.fns.filter((id) => !mastered(id)).map((id) => ({ id, mod: b.m.id })));
    if (!pool.length) return null;
    day.fotd = { ...pool[hash(today() + (P.name || "")) % pool.length], claimed: false };
    save();
  }
  return day.fotd;
}

export default {
  hostWho: "sendy",
  host: () => {
    const s = codexStats();
    return `Welcome to the Library! Every function in Sendy Universe has a page here. You've mastered ${s.done} of ${s.all}${s.ownerOnly ? ` (and ${s.ownerOnly} more are the owner's alone)` : ""}. Use a function once, for real, and its page fills in.`;
  },
  intro: [
    { act: "point", text: "This is the Codex: one page for every function of every facet in the Send diamond." },
    { act: "grin", text: "A page fills in the first time you use that function for real, anywhere: in a building's Play tab, its Workbench or its Codex forms." },
    { act: "wink", text: "Every day I pick one function for you. Master it and come back for a bonus." },
  ],

  /** The badge: only a reward that is really waiting (today's function mastered, bonus unclaimed). */
  async ready() {
    const f = P.days[today()]?.fotd;
    return f && mastered(f.id) && !f.claimed ? { count: 1, text: "Today's function is mastered: claim your bonus at the Codex Library" } : null;
  },

  play(root, ctx) {
    useCss("css/play/codex.css");
    const g = grid(greatBook(), dailyPage(ctx), almostThere(ctx), shelves(ctx));
    g.classList.add("pl-codex-grid");
    root.append(g);
  },
};

// --- the great book: overall progress --------------------------------------------------------------
function greatBook() {
  const s = codexStats();
  const core = coreBook();
  const all = books();
  const p = pct(s.done, s.all);
  const full = all.filter((b) => b.all && b.done === b.all).length;
  const start = nextReset() - DAY_MS; // today's 00:00 UTC, as every daily thing (engine/dayclock.js)
  const todayN = Object.entries(P.done).filter(([k, t]) => k.startsWith("fn:") && t >= start).length;
  const ach = achievementState();
  const next = MILESTONES.find(([v]) => p < v);
  const need = next ? Math.ceil((next[0] / 100) * s.all) - s.done : 0;
  const R = 52;
  const C2 = 2 * Math.PI * R;
  const ring = h("div.pl-codex-ring", { "data-tip": `${s.done} of ${s.all} functions of every building mastered` });
  ring.innerHTML = `<svg viewBox="0 0 120 120" aria-hidden="true"><circle cx="60" cy="60" r="${R}" class="pl-codex-ring-bg"/><circle cx="60" cy="60" r="${R}" class="pl-codex-ring-fg" stroke-dasharray="${C2.toFixed(1)}" stroke-dashoffset="${C2.toFixed(1)}"/></svg>`;
  const num = h("b.pl-codex-ring-num", "0%");
  ring.append(h("div.pl-codex-ring-text", num, h("small", "mastered")));
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      ring.querySelector(".pl-codex-ring-fg")?.setAttribute("stroke-dashoffset", (C2 * (1 - s.pct)).toFixed(1));
      countUp(num, 0, p, { format: (n) => `${Math.round(n)}%` });
    }),
  );
  return station({
    icon: "📖",
    title: "The great book",
    desc: `One page for every function in Sendy Universe. A page fills in the first time you use that function for real. (The Cutting Lab's practice functions aren't in the book.${s.ownerOnly ? ` ${s.ownerOnly} functions only the Send diamond's owner may call are marked 👑 and not counted for you.` : ""})`,
    wide: true,
    children: [
      h(
        "div.pl-codex-hero",
        ring,
        h(
          "div.stack",
          h("div.pl-codex-stats", stat({ label: "Functions mastered", value: `${s.done} / ${s.all}`, icon: "📚", kind: "ice", tip: "Every function in the book (the Codex's own count)" }), stat({ label: "Buildings complete", value: `${full} / ${all.length}`, icon: "🏛️", kind: "gold", tip: "Buildings where you've used every function" }), core.all ? stat({ label: "Core functions", value: `${core.done} / ${core.all}`, icon: "💎", tip: "The basics every diamond has: changing it, looking inside it, and owning it (the Cut, Loupe and Ownership facets)" }) : null, stat({ label: "Mastered today", value: todayN, icon: "🔥", kind: todayN ? "green" : "", tip: "Pages filled in since midnight" }), s.ownerOnly ? stat({ label: "👑 Owner only", value: s.ownerOnly, icon: "👑", tip: NET.testnet ? "Functions only the Send diamond's owner (its keeper) may call. They aren't counted against you: for you they are refusals, never progress. The core's own (cut, nominate, renounce) still count, played on your pocket diamond." : "Functions only the Send diamond's owner may call" }) : null),
          h("div.pl-codex-miles", MILESTONES.map(([v, name]) => h(`span.pl-codex-mile${p >= v || ach[`codex-${v}`] ? ".is-done" : ""}`, { "data-tip": `${name}: master ${v}% of every function (${Math.ceil((v / 100) * s.all)} of ${s.all})` }, p >= v ? "✓ " : "", `${v}%`, h("small", name)))),
          say(1, next ? `${need} more function${need === 1 ? "" : "s"} and you're a ${next[1]}.` : "Every page filled. You are the Codex Grandmaster."),
        ),
      ),
    ],
  });
}

// --- function of the day ---------------------------------------------------------------------------------
function dailyPage(ctx) {
  const body = h("div.stack");
  const draw = () => {
    const f = functionOfTheDay();
    if (!f) return clear(body, h("p.dim", "You've mastered every function you can call in every building. Remarkable."));
    const { facet, name } = split(f.id);
    const loc = LOCATIONS[f.mod];
    const done = mastered(f.id);
    const [goLoc, goTab] = homeOf(f.id, f.mod);
    const page = h(
      `div.pl-codex-page${done ? ".is-done" : ""}`,
      h("div.pl-codex-page-head", h("span.pl-codex-page-icon", { "aria-hidden": "true" }, loc?.emoji ?? "📜"), h("div", h("small", `${today()} · ${loc?.name ?? f.mod}`), h("b.pl-codex-page-name", `${name}()`))),
      h("code.pl-codex-sig", sigOf(f.id)),
      h("div.row", h(`span.chip.${kindOf(f.id) === "view" ? "ice" : kindOf(f.id) === "payable" ? "gold" : "green"}`, { "data-tip": kindOf(f.id) === "view" ? "A free read" : "A transaction" }, kindOf(f.id)), h("span.chip", { "data-tip": "The facet contract that serves it" }, facet), roleLabel(f.id) ? h("span.chip.red", { "data-tip": roleLabel(f.id)[1] }, roleLabel(f.id)[0]) : null, done ? h("span.chip.green", "✓ mastered") : null),
      rewards([{ icon: "⭐", text: `+${FOTD_XP} XP`, kind: "green" }, { icon: "💎", text: `+${FOTD_SHARDS} shards`, kind: "ice" }]),
    );
    let action;
    if (!done) {
      action = h(
        "div.row",
        h("button.btn.btn-primary", { type: "button", "data-tip": `Walk to ${LOCATIONS[goLoc]?.name ?? goLoc}${goTab === "codex" ? "'s Codex tab, where every function has a form" : ""}`, onclick: () => ctx.go(goLoc, goTab) }, `Go to ${LOCATIONS[goLoc]?.name ?? goLoc} ▶`),
        goTab === "codex" ? h("button.btn.btn-ghost.btn-sm", { type: "button", "data-tip": `Play it in ${loc?.name ?? f.mod}'s Play tab instead`, onclick: () => ctx.go(f.mod, "play") }, "Or play it there") : null,
      );
    } else if (!f.claimed) {
      const b = h("button.btn.btn-gold", { type: "button", "data-tip": `Claims today's bonus: +${FOTD_XP} XP and ${FOTD_SHARDS} shards`, "data-step": "codex-fotd" }, "🎁 Claim the bonus");
      b.addEventListener("click", async () => {
        if (f.claimed) return;
        f.claimed = Date.now();
        P.shards += FOTD_SHARDS;
        SFX.play("chest");
        burst(b, { kind: "stars", count: 34 });
        gainXP(FOTD_XP, b);
        stepDone("fotd");
        save();
        await reveal({ title: "Function of the day", subtitle: `${name}() mastered`, icon: loc?.emoji ?? "📜", rarity: "epic", note: `+${FOTD_XP} XP · +${FOTD_SHARDS} 💎` });
        draw();
      });
      action = b;
    } else {
      action = h("p.dim", "✓ Claimed. A new page opens tomorrow.");
    }
    clear(body, page, action);
  };
  draw();
  ctx.G.refreshers.add(draw);
  return station({
    icon: "🌅",
    title: "Function of the day",
    desc: "Every day the librarian opens one page you haven't filled in. Use that function for real, anywhere in Sendy Universe, then come back for the bonus.",
    glow: !P.days[today()]?.fotd?.claimed,
    children: [body],
  });
}

// --- almost there: the next functions to master ------------------------------------------------------------
function almostThere(ctx) {
  const body = h("div.pl-codex-nears");
  const draw = () => {
    const open = books().filter((b) => b.built && b.done < b.all);
    const started = open.filter((b) => b.done > 0).sort((a, b) => b.done / b.all - a.done / a.all);
    const fresh = open.filter((b) => b.done === 0);
    const pick = [...started, ...fresh].slice(0, 4);
    if (!pick.length) return clear(body, h("p.dim", "Every building is complete: every function you can call, used for real."));
    clear(
      body,
      pick.map((b) => {
        const left = b.fns.filter((id) => !mastered(id));
        return h(
          "div.pl-codex-near",
          h("div.row.between", h("b", `${b.loc?.emoji ?? "🏛️"} ${b.loc?.name ?? b.m.title}`), h("button.btn.btn-ghost.btn-sm", { type: "button", "data-tip": `Open ${b.loc?.name ?? b.m.title}'s Codex tab: a form for every function`, onclick: () => ctx.go(placeOf(b.m.id) ?? b.m.id, "codex") }, "Go ▶")),
          meter({ label: `${left.length} left`, value: b.done, max: b.all, kind: b.done ? "ice" : "xp", text: `${b.done} / ${b.all}`, tip: `${b.done} of ${b.all} functions of ${b.loc?.name ?? b.m.title} mastered` }),
          h("div.pl-codex-chips", left.slice(0, 5).map((id) => { const [l, t] = homeOf(id, b.m.id); return h("button.chip.btnlike", { type: "button", "data-tip": `${sigOf(id)}${isOwnerOnly(id) ? " (owner only)" : ""}: master it in ${LOCATIONS[l]?.name ?? l}`, onclick: () => ctx.go(l, t) }, `${crown(id)}${split(id).name}()`); }), left.length > 5 ? h("span.chip", `+${left.length - 5} more`) : null),
        );
      }),
    );
  };
  draw();
  ctx.G.refreshers.add(draw);
  const el = station({ icon: "🎯", title: "Almost there", desc: "The buildings you're closest to completing, and the functions still missing from each. Tap one to go and use it.", children: [body] });
  el.classList.add("pl-codex-span2");
  return el;
}

// --- the shelves: every building as a book --------------------------------------------------------------------
function shelves(ctx) {
  const body = h("div.stack");
  const draw = () => {
    const all = books();
    const core = coreBook();
    const home = areaName("forge"), rows = byArea(all, (b) => placeOf(b.m.id) ?? b.m.id);
    const book = ({ icon, title, done, n, built, go, tip }) => {
      const p = pct(done, n);
      const t = tile({ icon, title, sub: built ? `${done} / ${n}` : "not in this world", rarity: rarityOf(p, built), badge: built && p >= 100 ? "★" : null, onclick: () => (SFX.play("open"), go()), tip });
      t.classList.add("pl-codex-book");
      if (!built) t.classList.add("is-unbuilt");
      t.append(h("span.pl-codex-bar", { "aria-hidden": "true" }, h("i", { style: { width: `${p}%` } })));
      return t;
    };
    clear(
      body,
      rows.map(([r, list]) => {
        const d = list.reduce((k, b) => k + b.done, 0) + (r === home ? core.done : 0);
        const n = list.reduce((k, b) => k + b.all, 0) + (r === home ? core.all : 0);
        return h(
          "div.pl-codex-shelf",
          h("div.pl-codex-shelf-h", h("span", r), h("small", `${d} / ${n} · ${pct(d, n)}%`)),
          h(
            "div.loot-grid",
            r === home && core.all ? book({ icon: "💎", title: "The diamond's core", done: core.done, n: core.all, built: true, go: () => ctx.go("forge"), tip: "Cut, loupe and ownership: played at the Forge, the Cutting Lab and Crown Hall" }) : null,
            list.map((b) => book({ icon: b.loc?.emoji ?? "🏛️", title: b.loc?.name ?? b.m.title, done: b.done, n: b.all, built: b.built, go: () => (b.built ? ctx.go(placeOf(b.m.id) ?? b.m.id, "codex") : ctx.go("map")), tip: b.built ? `${b.loc?.name}: ${b.done} of ${b.all} functions mastered${b.ownerOnly ? ` (${b.ownerOnly} more are owner only)` : ""}. Open its Codex.` : `${b.loc?.name ?? b.m.title} isn't in this world's diamond` })),
          ),
        );
      }),
    );
  };
  draw();
  ctx.G.refreshers.add(draw);
  return station({ icon: "📚", title: "The shelves", desc: "Every building is a book. Gold spines are complete. Open one to fill in its pages in that building's Codex.", wide: true, children: [body] });
}
