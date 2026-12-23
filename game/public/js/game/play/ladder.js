// The Lighthouse: Lock SEND for 7 days to
// 4 years; the longer the lock, the more weight it carries (0.4x to 4x) in
// sharing the lamp's oil, the reward pot. Keep your word to the end and you
// leave with everything; leave early and part of your SEND stays in the pot
// for the keepers who stayed. Diamond Dave tends the lamp.
//   The lighthouse     pick a rung (lock length) and climb: ladderStake
//   Your rungs         every lock, its countdown, keep your word or break it
//   The lamp's oil     the pot, the 60-day periods, your share (claim, fund, light)
//   The keepers        the cast climbs too
//   The harbour master's office  open ladders, distributors, strays (owner only)
import { C, TOKEN, fmtAmount, parseUnits, timeTravel } from "../../chain.js";
import { CAST, me, refreshAll, sendAs, view } from "../../game.js";
import { clear, h } from "../../ui.js";
import { eventOf, fmtSend, isOwner, live, pct, refuse } from "../../screens/kit.js";
import { castScale, ensureSend, hasModule, isMe, now, num, tryView, who } from "../../screens/farms/common.js";
import { burst, flash, floatText, flyTo, pulse, shake } from "../../engine/juice.js";
import { castPicker, countdown, fmtLeft, grid, meter, presets, rewards, say, stat, station, tile, useCss, verb } from "../../engine/ui-game.js";
import { timesOf as x } from "../../helpers.js";

const DAVE = 4;
const PAPER = 3;
const FARMER = 5;
const DAY = 86400;
const YEAR = 365 * DAY;
const RUNGS = [7 * DAY, 30 * DAY, 90 * DAY, 182 * DAY, YEAR, 2 * YEAR, 4 * YEAR];
const RUNG_NAME = ["7 days", "30 days", "90 days", "6 months", "1 year", "2 years", "4 years"];
const EXIT = ["Sliding penalty (up to 75%)", "Flat 25% before the lock ends"];
const E18 = 10n ** 18n;
const st = { pool: null, dur: 90 * DAY, chat: null, dist: 0, rule: 0 };
const nm = (i) => `${CAST[i].emoji} ${CAST[i].name()}`;
/** countdown() for a time still ahead; a plain "ready" chip once it has passed (so a redraw never re-rings it). */
const clock = (ts, t, o) => (Number(ts) > t ? countdown(Number(ts), o) : h("span.countdown.chip.is-ready", o.tip ? { "data-tip": o.tip } : {}, o.ready));
/** A collapsed shelf of secondary stations at the bottom of the building. */
const fold = (title, sub, tip, ...stations) => h("details.pl-ladder-fold", h("summary", { "data-tip": tip }, title, h("small", sub)), grid(...stations));
const chat = (who, text) => st.chat && clear(st.chat, say(who, text));
const compact = (n) => n.toLocaleString("en-US", { notation: n >= 1e5 ? "compact" : "standard", maximumFractionDigits: n >= 1e5 ? 1 : 0 });
const lenText = (s) => (s >= YEAR ? `${(s / YEAR).toLocaleString("en-US", { maximumFractionDigits: 1 })} yr` : `${Math.round(s / DAY)} d`);
const wei = (input, what) => {
  try {
    const v = parseUnits(String(input.value || "0").trim(), 18);
    if (v <= 0n) throw 0;
    return v;
  } catch {
    throw refuse(`${what}: "${input.value}" is not an amount above 0`);
  }
};

/** The selected ladder pool id (the first one by default). */
async function pool() {
  const n = await view("LadderViewFacet", "ladderPoolCount");
  if (!n) return (st.pool = null);
  if (st.pool !== null) return st.pool;
  return (st.pool = (await view("LadderViewFacet", "ladderPoolAt", [0n])).id);
}
const need = async () => {
  const id = await pool();
  if (id === null) throw refuse("No ladder stands yet: the harbor master opens one (ladderCreatePool).");
  return id;
};

export default {
  hostWho: DAVE,
  host: () => "Climb as high as your nerve allows. The longer you lock, the brighter your beam, and the bigger your share of the lamp's oil. Just keep your word.",
  intro: [
    { who: DAVE, text: "This is the Lighthouse. Every rung is a promise: lock SEND for 7 days, or 4 years, or anything in between." },
    { who: DAVE, text: "A longer promise weighs more: 0.4x at a week, 4x at four years. Your weight decides your share of the reward pot while a 60-day period burns." },
    { who: DAVE, text: "Keep your word and you leave with every coin. Break it early and part of your SEND stays behind, in the pot, for the keepers who stayed." },
  ],

  async ready() {
    const id = await pool();
    if (id === null) return null;
    const [ps, t] = await Promise.all([view("LadderViewFacet", "ladderPositionDetailsOf", [id, me()]), now()]);
    const due = ps.filter((p) => Number(p.lockEnd) <= t).length;
    if (due) return { count: due, text: `${due} lighthouse lock${due === 1 ? " has" : "s have"} run out: your word is kept, collect it` };
    const earned = await view("LadderViewFacet", "ladderEarned", [id, me()]);
    return earned > 10n ** 21n ? { count: 1, text: `Lighthouse rewards to claim: ${fmtSend(earned, 0)}` } : null;
  },

  play(root) {
    useCss("css/play/ladder.css");
    st.chat = h("div.pl-ladder-chat", { "aria-live": "polite" });
    root.append(grid(lighthouse(), rungs(), oil(), keepers(), fold("👑 Owner's desk", "open ladders, name lamp lighters, sweep strays", "Settings only the diamond's owner can change; anyone else is refused", harbour())));
  },
};

// --- the lighthouse: pick a rung and climb ---------------------------------------------------------------
function lighthouse() {
  const amount = h("input", { type: "number", min: 0, step: "any", value: "1000000", "aria-label": "SEND to lock", "data-tip": "How much of your ledger SEND to lock on this rung (at least 1,000)" });
  const tower = h("div.pl-ladder-tower");
  const ladderEl = h("div.pl-ladder-ladder", { role: "radiogroup", "aria-label": "Lock length" });
  const preview = live(async () => {
    const id = await pool();
    const t = await now();
    let a = 0n;
    try {
      a = wei(amount, "SEND");
    } catch {}
    const boost = await view("LadderViewFacet", "ladderBoostFor", [BigInt(st.dur)]);
    const pen = id !== null && a ? await view("LadderViewFacet", "ladderPenaltyFor", [id, a, BigInt(t + st.dur)]) : 0n;
    const k = Number(boost) / 40000;
    tower.style.setProperty("--beam", String(0.25 + 0.75 * k));
    return h(
      "div.pl-ladder-preview",
      a && pen ? { "data-front-warn": `Leaving early costs up to ${fmtAmount(pen, 18, 0)} SEND` } : {}, // (the simple card's warning: engine/front.js)
      stat({ label: "Weight", value: x(boost), icon: "🔦", kind: "gold", tip: "ladderBoostFor: 0.4x at 7 days up to 4x at 4 years" }),
      stat({ label: "Counts as", value: a ? fmtAmount((a * boost) / 10000n, 18, 0) : "—", unit: "SEND", icon: "⚖️", tip: "Your locked SEND × the weight: your share of the pot is this over everyone's" }),
      stat({ label: "Break your word at once", value: a ? fmtAmount(pen, 18, 0) : "—", unit: "SEND", icon: "💔", kind: "red", tip: "ladderPenaltyFor: what leaving the moment you lock would cost; it shrinks as the lock runs down (or is a flat 25% on flat ladders), and stays in the pot" }),
      stat({ label: "Unlocks in", value: fmtLeft(st.dur), icon: "🔓", kind: "ice", tip: "Counted on the chain's clock from the moment you lock" }),
    );
  });
  const draw = () => {
    clear(
      ladderEl,
      [...RUNGS].reverse().map((s, k) => {
        const i = RUNGS.length - 1 - k;
        return h(`button.pl-ladder-rung${s === st.dur ? ".is-on" : ""}`, { type: "button", role: "radio", "aria-checked": String(s === st.dur), "data-tip": `Lock for ${RUNG_NAME[i]}`, onclick: () => ((st.dur = s), draw(), preview.redraw()) }, h("span.pl-ladder-climber", { "aria-hidden": "true" }, s === st.dur ? "🧗" : ""), h("b", RUNG_NAME[i]));
      }),
    );
  };
  draw();
  clear(tower, h("div.pl-ladder-beam", { "aria-hidden": "true" }), h("div.pl-ladder-lamp", { "aria-hidden": "true" }), h("div.pl-ladder-body", { "aria-hidden": "true" }), h("div.pl-ladder-rocks", { "aria-hidden": "true" }));
  const pools = live(async () => {
    const n = await view("LadderViewFacet", "ladderPoolCount");
    await pool();
    if (n < 2n) return null;
    const out = [];
    for (let i = 0n; i < n; i++) {
      const p = await view("LadderViewFacet", "ladderPoolAt", [i]);
      out.push(h("button.chip.btnlike", { type: "button", "aria-pressed": String(p.id === st.pool), "data-tip": `Climb ladder #${p.id}: ${EXIT[Number(p.exitRule)]}`, onclick: () => ((st.pool = p.id), refreshAll()) }, `🏮 Ladder #${p.id}`));
    }
    return h("div.row", out);
  });
  // the main action: climb, or (with no ladder standing yet) open the first one
  const bar = live(async () => {
    if ((await pool()) === null) return h("div.station-actions", verb("Open the first ladder", "ladderCreatePool: opens a SEND ladder that you light (sliding exit penalty). Only the diamond's owner may.", () => sendAs("LadderFacet", "ladderCreatePool", [me(), 0], { label: "Open a ladder" }), { icon: "🏗️", big: true, fn: "LadderFacet.ladderCreatePool", step: "f-ladder", xp: 20, sound: "hammer", done: "A ladder stands" }));
    return h(
      "div.station-actions",
      verb("Lock SEND", "ladderStake: locks that much of your ledger SEND on the rung picked, as a new position of its own (7 days to 4 years, at least 1,000 SEND, at most 20 open per ladder). Your ledger is topped up from your wallet if short.", async () => {
        const a = wei(amount, "SEND to lock");
        await ensureSend(a);
        return sendAs("LadderFacet", "ladderStake", [await need(), a, BigInt(st.dur)], { label: `Lock SEND for ${RUNG_NAME[RUNGS.indexOf(st.dur)]}` });
      }, {
        icon: "🧗", big: true, fn: "LadderFacet.ladderStake", step: "f-ladder", xp: 40, quest: "stake", sound: "beam", done: "Locked on the ladder",
        after: (r, b) => {
          const e = eventOf(r, "LadderStaked");
          tower.classList.remove("is-flare");
          void tower.offsetWidth;
          tower.classList.add("is-flare");
          flash("rgba(255,243,196,.35)", 380);
          burst(tower.querySelector(".pl-ladder-lamp"), { kind: "stars", count: 34 });
          flyTo(b, tower.querySelector(".pl-ladder-lamp") ?? tower, { icon: "🪙", count: 8 });
          if (e) floatText(b, `Rung #${e.positionId} · weight ${fmtAmount(e.boosted, 18, 0)}`, { kind: "gain" });
          chat(DAVE, st.dur >= 2 * YEAR ? "Now that's a promise. Your beam reaches the far shore." : st.dur <= 7 * DAY ? "A week. Short and sweet. The beam's faint, but it's lit." : "Lit and locked. Keep your word and the lamp keeps you.");
        },
      }),
    );
  });
  return station({
    icon: "🏮",
    title: "The lighthouse",
    desc: "Pick a rung, from a week to four years, and lock your SEND on it. The higher the rung, the brighter your beam and the more your SEND weighs in the pot.",
    wide: true,
    glow: true,
    children: [pools, h("div.pl-ladder-scene", tower, ladderEl, h("div.stack", h("label.field", "SEND to lock", amount), presets(amount, [["1,000", "1000"], ["1M", "1000000"], ["10M", "10000000"]]), preview)), st.chat, bar],
  });
}

// --- your rungs: keep your word, or break it ----------------------------------------------------------------
/** "Climb higher" verbs for a running rung: +1 year on its end, or the full 4 years from today (farmToolsLadderExtend). */
async function stretchVerbs(p, t) {
  const left = Math.max(0, Number(p.lockEnd) - Number(t));
  const options = [
    ["Climb higher: +1 year", "adds a year to when it ends", Math.min(left + YEAR, 4 * YEAR)],
    ["Climb to the top: 4 years", "re-locks it for the full 4 years from today (4.0x weight)", 4 * YEAR],
  ];
  const out = [];
  for (const [label, what, secs] of options) {
    const v = await tryView("FarmToolsFacet", "farmToolsLadderExtendPreview", [p.id, BigInt(secs)]);
    if (!v?.allowed || out.some((o) => o.secs === secs)) continue;
    out.push({ secs, el: verb(label, `farmToolsLadderExtend: ${what}, without leaving the ladder. Your rewards so far are settled at the old weight first; from then on the rung weighs ${fmtAmount(v.newBoosted, 18, 0)} (was ${fmtAmount(v.boosted, 18, 0)}), and leaving early would cost ${fmtSend(v.penaltyAfter, 0)} instead of ${fmtSend(v.penaltyNow, 0)}. No SEND moves.`, () => sendAs("FarmToolsFacet", "farmToolsLadderExtend", [p.id, BigInt(secs)], { label: `Stretch rung #${p.id}` }), {
      icon: "🧗", kind: "ghost", fn: "FarmToolsFacet.farmToolsLadderExtend", xp: 20, sound: "beam", fx: "sparks", done: "Rung stretched higher",
      after: () => chat(DAVE, "Higher up, same SEND. The lamp burns brighter for you now."),
    }) });
  }
  return out.map((o) => o.el);
}

function rungs() {
  const body = live(async () => {
    const id = await pool();
    if (id === null) return h("p.dim", "No ladder yet.");
    const [ps, ids, t] = await Promise.all([view("LadderViewFacet", "ladderPositionDetailsOf", [id, me()]), view("LadderViewFacet", "ladderPositionsOf", [id, me()]), now()]);
    if (!ps.length) return h("div.pl-ladder-none", h("span", { "aria-hidden": "true" }, "🪜"), h("p", "No rungs yet. Climb the lighthouse to make your first promise."));
    const cards = await Promise.all(
      [...ps].map(async (p) => {
        const [ex, one] = await Promise.all([view("LadderViewFacet", "ladderExitPreview", [p.id]), view("LadderViewFacet", "ladderPosition", [p.id])]);
        // Farm tools (optional module): stretch a running lock further out, priced from today, never a lower weight
        const stretch = !ex.matured && hasModule("farmTools") ? await stretchVerbs(p, t) : [];
        const total = Number(p.lockEnd) - Number(p.startedAt);
        const done = total ? Math.min(1, 1 - Number(ex.timeLeft) / total) : 1;
        return h(
          `div.pl-ladder-pos${ex.matured ? ".is-kept" : ""}`,
          h("div.pl-ladder-poshead", h("b", `🪜 Rung #${p.id}`), h("span.chip", { "data-tip": "ladderPosition: the lock's length and weight" }, `${lenText(total)} · weight ${fmtAmount(one.boosted, 18, 0)}`)),
          meter({ label: ex.matured ? "Word kept" : "Promise kept so far", value: done * 100, max: 100, kind: ex.matured ? "gold" : "ice", icon: ex.matured ? "🏆" : "⏳", text: ex.matured ? "100%" : `${(done * 100).toFixed(1)}%`, tip: "How much of the lock has passed (ladderExitPreview.timeLeft)" }),
          h("div.row", clock(p.lockEnd, t, { prefix: "Unlocks in", ready: "🔓 Unlocked: your word is kept", tip: "Counted on the chain's clock", onReady: () => chat(DAVE, `Rung #${p.id} has run its course. Your word is kept: come down and collect.`) })),
          rewards([
            { icon: "🪙", text: `${fmtSend(p.amount, 0)} locked`, kind: "green" },
            ex.matured ? { icon: "✅", text: "leave with all of it", kind: "green" } : { icon: "💔", text: `leaving now costs ${fmtSend(ex.penalty, 0)}` },
            ex.rewardsPayable ? { icon: "🧺", text: `+${fmtSend(ex.rewardsPayable, 2)} rewards`, kind: "ice" } : null,
          ]),
          h(
            "div.station-actions",
            ex.matured
              ? verb("Keep your word: collect", "ladderWithdraw: the lock has run out, so your SEND comes back in full, with your rewards", () => sendAs("LadderFacet", "ladderWithdraw", [p.id], { label: `Collect rung #${p.id}` }), { icon: "🏆", kind: "gold", fn: "LadderFacet.ladderWithdraw", xp: 40, win: true, sound: "cashout", done: "Word kept: collected", fly: { icon: "🪙", to: "#hud-send", count: 12 }, after: () => chat(DAVE, "A promise kept. That's rarer than diamonds round here.") })
              : verb("Break your word", "ladderEarlyExit: leaves before the lock ends; you get your SEND minus the penalty, plus rewards. The penalty stays in the pot for the keepers.", () => sendAs("LadderFacet", "ladderEarlyExit", [p.id], { label: `Break the promise of rung #${p.id}` }), {
                  icon: "💔", kind: "danger", fn: "LadderFacet.ladderEarlyExit", xp: 5, sound: "crash", done: "Promise broken",
                  after: (r, b) => {
                    const e = eventOf(r, "LadderWithdrawn");
                    shake(b.closest(".pl-ladder-pos") ?? b, 8, 320);
                    burst(b, { kind: "smoke", count: 20 });
                    if (e?.penalty) floatText(b, `−${fmtSend(e.penalty, 0)} to the pot`, { kind: "loss", big: true });
                    chat(DAVE, "The pot remembers. Your penalty warms the keepers who stayed.");
                  },
                }),
            ...stretch,
            verb("Emergency hatch", "ladderEmergencyWithdraw: the last resort, open any time: your SEND minus the same penalty while locked, and no reward transfer (rewards stay claimable)", () => sendAs("LadderFacet", "ladderEmergencyWithdraw", [p.id], { label: `Emergency exit from rung #${p.id}` }), { icon: "🆘", kind: "ghost", fn: "LadderFacet.ladderEmergencyWithdraw", xp: 5, sound: "crash", done: "Out through the hatch" }),
          ),
        );
      }),
    );
    return h("div.stack", h("small.mute", { "data-tip": "ladderPositionsOf" }, `${ids.length} open on ladder #${id} (at most 20).`), h("div.pl-ladder-poses", cards));
  });
  return station({
    icon: "🪜",
    title: "Your rungs",
    desc: "Every lock is its own promise with its own countdown. When it runs out, collect everything; leave early and pay the penalty into the pot.",
    wide: true,
    children: [body],
    actions: [
      verb("Wait a week", "Time machine: moves your private chain's clock forward 7 days (one empty block), so locks run down and rewards drip", () => timeTravel(7 * DAY), { icon: "⏩", kind: "ghost", xp: 5, quest: "time", sound: "time", done: "A week passes", local: true }),
      verb("Wait 60 days", "Time machine: moves your private chain's clock forward 60 days, a whole reward period", () => timeTravel(60 * DAY), { icon: "⏩", kind: "ghost", xp: 5, quest: "time", sound: "time", done: "60 days pass", local: true }),
    ],
  });
}

// --- the lamp's oil: the pot and its periods ------------------------------------------------------------
function oil() {
  const fund = h("input", { type: "number", min: 0, step: "any", value: "10000000", "aria-label": "SEND for the pot", "data-tip": "How much of your ledger SEND to pour into the pot" });
  const reward = h("input", { type: "number", min: 0, step: "any", value: "5000000", "aria-label": "Reward for 60 days", "data-tip": "How much the next 60-day period pays out (at most what the pot can back)" });
  const body = live(async () => {
    const id = await pool();
    if (id === null) return null;
    const [p, a, earned, rpt, last, t] = await Promise.all([view("LadderViewFacet", "ladderPool", [id]), view("LadderViewFacet", "ladderAccount", [id, me()]), view("LadderViewFacet", "ladderEarned", [id, me()]), view("LadderViewFacet", "ladderRewardPerToken", [id]), view("LadderViewFacet", "ladderLastTimeRewardApplicable", [id]), now()]);
    const [held, cfg, ever] = await Promise.all([view("LadderViewFacet", "ladderHeld"), view("LadderViewFacet", "ladderConfig"), view("LadderViewFacet", "ladderPositionCount")]);
    const burning = Number(p.periodFinish) > t;
    const share = p.totalBoosted ? Number((a.boosted * 10000n) / p.totalBoosted) / 100 : 0;
    return h(
      "div.stack",
      h(
        "div.pl-ladder-oilrow",
        h("div.pl-ladder-jar", { role: "img", "aria-label": `Pot: ${fmtSend(p.rewardPot, 0)}`, "data-tip": `ladderPool: the pot holds ${fmtSend(p.rewardPot, 0)}; ${fmtSend(p.rewardsOutstanding, 2)} of it is owed to keepers; it can back ${fmtSend(p.fundableBudget, 0)} more` }, h("i", { style: { height: `${Math.min(100, p.rewardPot ? 20 + Number((p.fundableBudget * 80n) / (p.rewardPot || 1n)) : 0)}%` } }), h("b", compact(num(p.rewardPot)))),
        h(
          "div.stack",
          h("div.row", burning ? h("span.chip.gold", { "data-tip": "A 60-day reward period is burning" }, "🔥 Burning: ", clock(p.periodFinish, t, { prefix: "", ready: "out", onReady: () => chat(DAVE, "The lamp's period burned out. Light it again with the pot's oil.") })) : h("span.chip", { "data-tip": "Rewards only flow while a 60-day period burns" }, "🕯️ The lamp is dark"), h("span.chip.ice", { "data-tip": "The ladder's exit rule" }, EXIT[Number(p.exitRule)])),
          rewards([
            { icon: "🔥", text: `${fmtSend(p.rewardRate * 86400n, 0)} a day`, kind: burning ? "green" : "" },
            { icon: "🫴", text: `Your share ${share.toFixed(2)}%`, kind: share ? "ice" : "" },
            { icon: "🧺", text: `Earned ${fmtSend(earned, 2)}`, kind: earned ? "green" : "" },
          ]),
          h("small.mute", { "data-tip": "ladderAccount / ladderRewardPerToken / ladderLastTimeRewardApplicable" }, `Payable now ${fmtSend(a.payableNow, 2)} (capped by the pot). Per weighted SEND ${num(rpt).toPrecision(4)}, as of ${!Number(last) ? "no period yet" : Number(last) >= t ? "now" : `${fmtLeft(t - Number(last))} ago`}.`),
        ),
      ),
      h("small.mute", { "data-tip": "ladderHeld / ladderPositionCount / ladderConfig" }, `🏮 Every ladder together holds ${fmtSend(held, 0)} across ${ever} rungs ever climbed. Distributor here: ${who(p.distributor)}. Periods last ${Math.round(Number(cfg.rewardsDuration) / DAY)} days; nothing accrues below ${fmtAmount(cfg.minBoost, 18, 0)} total weight. Penalties kept so far: ${fmtSend(p.totalPenalties, 0)}.`),
    );
  });
  // claim only when something is earned; only the ladder's distributor sees the lighter
  const oilBar = live(async () => {
    const id = await pool();
    if (id === null) return null;
    const [earned, p] = await Promise.all([view("LadderViewFacet", "ladderEarned", [id, me()]), view("LadderViewFacet", "ladderPool", [id])]);
    return h(
      "div.station-actions",
      earned > 0n
        ? verb("Claim my share", "ladderGetReward: pays what you have earned on this ladder (at most what the pot holds; the rest stays owed)", async () => sendAs("LadderFacet", "ladderGetReward", [await need()], { label: "Claim lighthouse rewards" }), {
        icon: "🧺", kind: "gold", fn: "LadderFacet.ladderGetReward", xp: 25, quest: "claim", sound: "cashout", done: "Rewards claimed", fly: { icon: "🪙", to: "#hud-send", count: 8 },
        after: (r, b) => {
          const e = eventOf(r, "LadderRewardPaid");
          if (e) floatText(b, `+${fmtSend(e.reward, 2)}`, { kind: "gain", big: true });
        },
      })
        : null,
      verb("Pour oil in", "ladderFund: adds that much of your ledger SEND to this ladder's reward pot (topped up from your wallet if short). Anyone may.", async () => {
        const a = wei(fund, "SEND for the pot");
        await ensureSend(a);
        return sendAs("LadderFacet", "ladderFund", [await need(), a], { label: "Pour SEND into the lighthouse pot" });
      }, { icon: "🛢️", kind: "ghost", fn: "LadderFacet.ladderFund", xp: 15, sound: "pour", done: "Oil poured", after: (r, b) => flyTo(b, document.querySelector(".pl-ladder-jar") ?? b, { icon: "🪙", count: 8 }) }),
      isMe(p.distributor)
        ? verb("Light the lamp", "ladderNotifyRewardAmount: starts (or extends) a 60-day period paying that much, never more than the pot can back. Only the ladder's distributor may.", async () => sendAs("LadderFacet", "ladderNotifyRewardAmount", [await need(), wei(reward, "Reward")], { label: "Light a 60-day period" }), {
        icon: "🔥", fn: "LadderFacet.ladderNotifyRewardAmount", xp: 20, sound: "beam", done: "The lamp is lit",
        after: () => {
          const t = document.querySelector(".pl-ladder-tower");
          t?.classList.add("is-lit");
          flash("rgba(255,226,122,.35)", 420);
          chat(DAVE, "The lamp burns for sixty days. Keepers, your share is dripping.");
        },
      })
        : null,
    );
  });
  return station({
    icon: "🛢️",
    title: "The lamp's oil",
    desc: "The pot pays keepers by weight while a 60-day period burns. Anyone may pour oil in; only the ladder's distributor lights a period.",
    children: [body, h("div.pl-ladder-form", h("label.field", "Pour into the pot", fund), h("label.field", "Light 60 days of", reward)), oilBar],
  });
}

// --- the keepers: the cast climbs ------------------------------------------------------------------------
function keepers() {
  const body = live(async () => {
    const id = await pool();
    if (id === null) return null;
    const rows = await Promise.all(
      [DAVE, PAPER, FARMER].map(async (i) => {
        const a = await view("LadderViewFacet", "ladderAccount", [id, C.accounts[i]]);
        return h("div.pl-ladder-keeper", h("span", { "aria-hidden": "true" }, CAST[i].emoji), h("b", CAST[i].name()), h("small.mute", a.positionCount ? `${a.positionCount} rung${a.positionCount === 1n ? "" : "s"} · ${fmtSend(a.balance, 0)} locked` : "on the ground"));
      }),
    );
    return h("div.pl-ladder-keepers", rows);
  });
  const castLock = (i, amt, dur, label) => async () => {
    const from = C.accounts[i];
    await ensureSend(amt, from);
    return sendAs("LadderFacet", "ladderStake", [await need(), amt, BigInt(dur)], { from, label: `${nm(i)} ${label}` });
  };
  const keepBar = live(async () => {
    const id = await pool();
    if (id === null) return null;
    const paperRungs = await view("LadderViewFacet", "ladderPositionsOf", [id, C.accounts[PAPER]]);
    return h(
      "div.station-actions",
      verb("Dave locks 4 years", `Diamond Dave calls ladderStake: ${fmtSend(castScale(20_000_000n * E18), 0)} for 4 years. He never sells.`, castLock(DAVE, castScale(20_000_000n * E18), 4 * YEAR, "locks 4 years"), { icon: "💎", kind: "ghost", fn: "LadderFacet.ladderStake", xp: 10, sound: "beam", done: "Dave climbed to the top", after: () => chat(DAVE, "Four years. See you at the top.") }),
      paperRungs.length
        ? verb("Paper Hands bails", "Paper Hands calls ladderEarlyExit on his newest locked rung: he leaves early and his penalty stays in the pot", async () => {
        const id = await need();
        const ids = await view("LadderViewFacet", "ladderPositionsOf", [id, C.accounts[PAPER]]);
        if (!ids.length) throw refuse("Paper Hands has no rung to bail from. Have him lock a week first.");
        return sendAs("LadderFacet", "ladderEarlyExit", [ids[ids.length - 1]], { from: C.accounts[PAPER], label: `${nm(PAPER)} breaks his promise` });
      }, {
        icon: "💔", kind: "danger", fn: "LadderFacet.ladderEarlyExit", xp: 10, sound: "crash", done: "Paper Hands bailed",
        after: (r, b) => {
          const e = eventOf(r, "LadderWithdrawn");
          if (e?.penalty) floatText(b, `+${fmtSend(e.penalty, 0)} into the pot`, { kind: "gain", big: true });
          chat(PAPER, "I couldn't take it! Keep the penalty, I just want out!");
        },
      })
        : verb("Paper Hands locks a week", `Paper Hands calls ladderStake: ${fmtSend(castScale(1_000_000n * E18), 0)} for 7 days`, castLock(PAPER, castScale(1_000_000n * E18), 7 * DAY, "locks a week"), { icon: "🧻", kind: "ghost", fn: "LadderFacet.ladderStake", xp: 10, done: "Paper Hands climbed a rung", after: () => chat(PAPER, "One week. I can do one week. Probably.") }),
      verb("Farmer pours oil", `Farmer Send calls ladderFund: ${fmtSend(castScale(5_000_000n * E18), 0)} into this ladder's pot from his own account`, async () => {
        const from = C.accounts[FARMER];
        const a = castScale(5_000_000n * E18);
        await ensureSend(a, from);
        return sendAs("LadderFacet", "ladderFund", [await need(), a], { from, label: `${nm(FARMER)} funds the lighthouse` });
      }, { icon: "🧑‍🌾", kind: "ghost", fn: "LadderFacet.ladderFund", xp: 10, sound: "pour", done: "Farmer poured oil", after: () => chat(FARMER, "Good harvest this year. Share it with the keepers.") }),
    );
  });
  return station({
    icon: "👥",
    title: "The keepers",
    desc: "The cast climbs too, from their own accounts. Their weight shares the same pot as yours, and their broken promises fill it.",
    children: [body, keepBar],
  });
}

// --- the harbour master's office (owner) ---------------------------------------------------------------
function harbour() {
  const picker = castPicker({ value: st.dist, onPick: (i) => (st.dist = i), label: "Distributor" });
  const ruleRow = h("div.row");
  const drawRule = () => clear(ruleRow, EXIT.map((l, i) => h("button.chip.btnlike", { type: "button", "aria-pressed": String(st.rule === i), "data-tip": `New ladders charge early exits: ${l}`, onclick: () => ((st.rule = i), drawRule()) }, l)));
  drawRule();
  const info = live(async () => {
    const cfg = await view("LadderViewFacet", "ladderConfig");
    return h("small.mute", { "data-tip": "ladderConfig" }, `Locks run ${Math.round(Number(cfg.minLockDuration) / DAY)} days to ${Math.round(Number(cfg.maxLockDuration) / YEAR)} years, weights ${x(cfg.minBoostBps)} to ${x(cfg.maxBoostBps)}, at least ${fmtSend(cfg.minStake, 0)} a rung, ${cfg.maxPositions} open per ladder. Early exits cost up to ${pct(cfg.maxEarlyExitPenaltyBps)} (flat ladders ${pct(cfg.livePoolsFlatPenaltyBps)}). Escrow: ${who(cfg.escrow)}.`);
  });
  return station({
    icon: "⚓",
    title: "The harbor master's office",
    desc: "The diamond's owner opens new ladders, names who lights their lamps, and returns SEND that washed into the escrow outside any pot.",
    tags: [{ text: "👑 Owner only", kind: "gold", tip: "Anyone else is refused (NotContractOwner)" }],
    children: [info, picker, ruleRow],
    actions: [
      verb("Open a new ladder", "ladderCreatePool: a new SEND ladder whose periods the picked character lights, with the exit rule picked. Only the diamond's owner may.", () => sendAs("LadderFacet", "ladderCreatePool", [C.accounts[st.dist], st.rule], { label: "Open a new ladder" }), { icon: "🏗️", kind: "ghost", fn: "LadderFacet.ladderCreatePool", xp: 20, sound: "hammer", done: "A new ladder stands", after: (r) => { const e = eventOf(r, "LadderPoolCreated"); if (e) st.pool = e.poolId; refreshAll(); } }),
      verb("Name the distributor", "ladderSetDistributor: the picked character lights this ladder's periods from now on. Only the diamond's owner may.", async () => sendAs("LadderFacet", "ladderSetDistributor", [await need(), C.accounts[st.dist]], { label: "Name the lamp lighter" }), { icon: "🔑", kind: "ghost", fn: "LadderFacet.ladderSetDistributor", xp: 10, done: "Distributor named" }),
      verb("Wash 10,000 SEND in", "A plain ledger transfer (LedgerFacet.transfer) of 10,000 SEND straight into the ladders' escrow: no pot counts it, so the owner's sweep beside this can return it. Only the owner may sweep, so only the owner may wash SEND in here.", async () => {
        if (!isOwner()) throw refuse("Only the diamond's owner can sweep stray SEND back out of the escrow, so yours would be lost: this is the owner's demonstration.");
        return sendAs("LedgerFacet", "transfer", [(await view("LadderViewFacet", "ladderConfig")).escrow, TOKEN.SEND, 10_000n * E18], { label: "Drop SEND into the ladder escrow" });
      }, { icon: "🌊", kind: "ghost", xp: 5, done: "SEND washed in" }),
      verb("Sweep the strays", "ladderSweepStranded: returns SEND that reached the escrow outside the pools to you (never principal or pots). Only the diamond's owner may.", () => sendAs("LadderFacet", "ladderSweepStranded", [me()], { label: "Sweep stranded SEND" }), { icon: "🧹", kind: "ghost", fn: "LadderFacet.ladderSweepStranded", xp: 10, sound: "coins", done: "Strays swept home" }),
    ],
  });
}
