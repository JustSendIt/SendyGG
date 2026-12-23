// The Staking Temple: lock SEND for veSEND. Diamond Dave keeps the altar.
//   The altar          stakeLock / stakeLockWithHero: a new relic (a staking position)
//   Your relics        each position as a glowing relic: lock countdown, boost meter,
//                      the reward waiting (re-read from the chain every few seconds),
//                      claim, withdraw, leave early, extend, top up, auto-max, sync,
//                      emergency exit, hand it to someone
//   The offering bowl  the SEND stream: pot, rate, catch-up, the time machine
//   The veSEND board   everyone's voting power, now and a day ago
//   The pilgrims       the cast lock up too; Rugger tries to pry a relic loose
//   The lectern        the owner's settings (fund the pot, rate, caps, notifiers,
//                      sweep, and the irreversible emergency)
// The helpers at the top are shared by the Valley's other governance buildings
// (farm, gauge, bribe, grant, bounty), which all run on veSEND.
import { C, NET, chainTime, fmtAmount, formatUnits, nameOf, parseUnits, timeTravel } from "../../chain.js";
import { CAST, castOf, me, sendAs, view } from "../../game.js";
import { P } from "../../state.js";
import { clear, h } from "../../ui.js";
import { isOwner, live, refuse, TOKEN, now } from "../../screens/kit.js";
import { castScale, ensureSend, hasModule, tryView } from "../../screens/farms/common.js";
import { heroesOf, classOf } from "../../screens/kingdom/common.js";
import { burst, countUp, flash, flyTo, floatText, reveal, shake } from "../../engine/juice.js";
import { Story } from "../../engine/story.js";
import { castPicker, countdown, grid, meter, presets, rewards, say, stat, station, tile, useCss, verb } from "../../engine/ui-game.js";
import { go } from "../../nav.js";

// --- shared helpers (the other Valley governance buildings import these) ------------------
export const DAY = 86400;
export const HOUR = 3600;
export const WEEK = 7 * DAY;
export const YEAR = 365 * DAY;
export const E18 = 10n ** 18n;
export const SEND_ID = TOKEN.SEND;
export const ETH_ID = TOKEN.ETH;
/** wei → "1,234,567" (d decimals). */
export const fmt = (w, d = 0) => fmtAmount(w ?? 0n, 18, d);
/** ETH wei → text with d decimals, three more on the testnet (its ETH is spent in thousandths, so 4 decimals would read 0). */
export const fmtE = (w, d = 4) => fmtAmount(w ?? 0n, 18, NET.testnet ? d + 3 : d);
/** wei → a JS number (display only). */
export const num = (w) => Number(formatUnits(BigInt(w ?? 0n), 18));
/** wei → "1.25M", "40K", "950" (display only). */
export function compact(w) {
  const n = num(w);
  const cut = (v, s) => `${v.toLocaleString("en-US", { maximumFractionDigits: v >= 100 ? 0 : v >= 10 ? 1 : 2 })}${s}`;
  if (n >= 1e9) return cut(n / 1e9, "B");
  if (n >= 1e6) return cut(n / 1e6, "M");
  if (n >= 1e4) return cut(n / 1e3, "K");
  if (n >= 1) return n.toLocaleString("en-US", { maximumFractionDigits: 2 });
  return n === 0 ? "0" : n.toLocaleString("en-US", { maximumSignificantDigits: 3 });
}
/** basis points → "4.0x". */
export const x = (bps) => `${(Number(bps) / 10000).toLocaleString("en-US", { minimumFractionDigits: 1, maximumFractionDigits: 2 })}x`;
export const pct = (bps) => `${(Number(bps) / 100).toLocaleString("en-US", { maximumFractionDigits: 2 })}%`;
export const cname = (i) => `${CAST[i].emoji} ${CAST[i].name()}`;
/** "🧑‍🌾 Farmer Send" for a cast address, else the chain's name for it. */
export const whoName = (addr) => {
  const i = castOf(addr);
  return CAST[i] ? cname(i) : nameOf(addr); // practice accounts past the cast have no character
};
export const isMe = (addr) => String(addr).toLowerCase() === me().toLowerCase();
export const playerIndex = () => P.player ?? 0;
/** A number input for whole tokens (every control carries a tip). */
export const amountInput = (value, label, tip) => h("input", { type: "number", min: 0, step: "any", value, "aria-label": label, "data-tip": tip });
/** Whole tokens in an input → wei; a friendly refusal on junk. */
export function readWei(input, label = "Amount") {
  const v = String(input.value || "0").trim();
  let w;
  try {
    w = parseUnits(v, 18);
  } catch {
    throw refuse(`${label}: "${v}" is not an amount`);
  }
  if (w <= 0n) throw refuse(`${label}: type an amount above zero`);
  return w;
}
/** The latest mined block's time (the time machine adds to this). */
export const blockTime = async () => (await chainTime()).time;
/** "in 3d 4h" / "2h ago" text from seconds. */
export function span(sec) {
  const s = Math.abs(Math.round(Number(sec)));
  const t = s >= DAY ? `${Math.floor(s / DAY)}d ${Math.floor((s % DAY) / HOUR)}h` : s >= HOUR ? `${Math.floor(s / HOUR)}h ${Math.floor((s % HOUR) / 60)}m` : s >= 60 ? `${Math.floor(s / 60)}m` : `${s}s`;
  return t;
}
export const durLabel = (s) => {
  const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;
  if (s >= YEAR) return plural(+(s / YEAR).toFixed(2), "year");
  if (s >= DAY) return plural(Math.round(s / DAY), "day");
  if (s >= HOUR) return plural(Math.round(s / HOUR), "hour");
  if (s >= 60) return plural(Math.round(s / 60), "minute");
  return plural(s, "second");
};

/** A time-machine verb: moves the private chain's clock forward (one empty block, no transaction). Hidden on the testnet, which runs on real time. */
export function timeVerb(seconds, label, tip, o = {}) {
  return verb(label ?? `+${durLabel(seconds)}`, tip ?? `Time machine: moves your private chain's clock forward ${durLabel(seconds)} (it mines one empty block)`, () => timeTravel(seconds), { icon: "⏩", kind: "ghost", sound: "time", xp: 5, quest: "time", done: `Time machine: +${durLabel(seconds)}`, local: true, ...o });
}
/**
 * A time-machine verb to a chain moment: target() → unix seconds (it lands just after it).
 * On the testnet (real time, no time machine) a big one becomes the wait itself: a countdown
 * to that moment, worded by o.wait ("Reveals open in"), carrying the step tag so the story
 * still points at it; a small one is hidden.
 */
export function hopVerb(label, tip, target, o = {}) {
  if (!NET.timeMachine) return o.big ? waitChip(o.wait ?? `${label.replace(/^(Skip|To|Jump) (to )?(the )?/i, "").replace(/^./, (c) => c.toUpperCase())} in`, target, o) : verb(label, tip, async () => true, { local: true });
  return verb(
    label,
    tip,
    async () => {
      const [to, t] = await Promise.all([target(), blockTime()]);
      if (!to) throw refuse("There is nothing to wait for right now.");
      const s = Number(to) - t + (o.pad ?? 2);
      if (s <= 0) throw refuse("That moment has already come.");
      return timeTravel(s);
    },
    { icon: "⏩", kind: "ghost", sound: "time", xp: 5, quest: "time", done: o.done ?? "Time machine", ...o },
  );
}

/**
 * The testnet's stand-in for a time skip: a live countdown (on the chain's real clock) to
 * target() → unix seconds, with o.ready when it arrives and o.step on it for the story.
 */
export function waitChip(prefix, target, o = {}) {
  const box = h("span.pl-staking-wait", { "data-step": o.step ? [o.step].flat().join(" ") : null, "data-tip": o.tip ?? "The testnet runs on real time: this happens when the clock gets there. Come back then." }, h("span.chip", "⏳ …"));
  (async () => {
    const at = Number(await target());
    clear(box, at ? countdown(at, { prefix: `⏳ ${prefix}`, ready: o.ready ?? "✅ Ready now: reopen this place", tip: o.tip ?? "The testnet runs on real time: no time machine. This counts down on the chain's own clock.", onReady: o.onReady }) : h("span.chip", "Nothing to wait for"));
  })().catch(() => clear(box));
  return box;
}

/** A verb that walks to another building (the next useful thing happens there). */
export function goVerb(label, tip, loc, o = {}) {
  const b = verb(label, tip, async () => true, { icon: "🧭", big: true, kind: "gold", done: label, ...o, after: () => (go(`loc/${loc}`)) });
  b.dataset.first = loc; // (as the page's main action, it is what to do first: engine/front.js)
  return b;
}

/** Running staking positions an account holds (StakingViewFacet.stakePositionViewsOf). */
export async function relicsOf(addr = me()) {
  return [...((await view("StakingViewFacet", "stakePositionViewsOf", [addr])) ?? [])].filter((p) => p.exists);
}
export const runningOf = (ps) => ps.filter((p) => !p.expired && p.votingPower > 0n);

/** A cast member locks `amount` SEND for `duration` from their own account (topping up from their wallet first). */
export async function castLock(i, amount, duration) {
  const from = C.accounts[i];
  await ensureSend(amount, from);
  return sendAs("StakingFacet", "stakeLock", [amount, BigInt(duration)], { from, label: `${cname(i)} locks SEND at the Staking Temple` });
}
/** Who rallies and how much they lock: big, long locks for the believers, a short one for Pepe (a tenth on the testnet, where the cast's SEND is shared). */
export const RALLY = [
  [4, 50_000_000n * E18, 4 * YEAR],
  [6, 20_000_000n * E18, YEAR],
  [5, 10_000_000n * E18, YEAR],
  [1, 10_000_000n * E18, 182 * DAY],
  [7, 5_000_000n * E18, 30 * DAY],
  [3, 3_000_000n * E18, 90 * DAY],
];
/** Every rally member (not the player) without a running lock opens one. Returns how many locked. */
export async function rallyCast() {
  let n = 0;
  let last = null;
  for (const [i, amount, d] of RALLY) {
    if (i === playerIndex()) continue;
    if (runningOf(await relicsOf(C.accounts[i])).length) continue;
    last = await castLock(i, castScale(amount), d);
    n++;
  }
  if (!n) throw refuse("Everyone in the rally already holds a running lock.");
  return last;
}
/**
 * When `need` of the cast `indices` will each have held a running lock for `lookback` seconds
 * (votes that read veSEND from before a proposal or a bounty): the need-th earliest of their
 * earliest running locks (stakePosition.stakeTimestamp), plus the look-back. 0 when they lack locks.
 */
export async function settledAt(indices, need, lookback) {
  const firsts = [];
  for (const i of indices) {
    const run = runningOf(await relicsOf(C.accounts[i]));
    if (!run.length) continue;
    const ts = await Promise.all(run.map((p) => view("StakingViewFacet", "stakePosition", [p.id]).then((x) => Number(x.stakeTimestamp))));
    firsts.push(Math.min(...ts));
  }
  firsts.sort((a, b) => a - b);
  return firsts.length >= need ? firsts[need - 1] + Number(lookback) + 60 : 0;
}
/** The rally verb: the cast lock up so votes have voters. */
export function rallyVerb(note = "Their veSEND counts at once on the board; each vote reads it from a snapshot taken before the ballot opens, so give it an hour (grants, bounties) or the next epoch (gauges).") {
  return verb("Rally the cast", `stakeLock, sent by each of Diamond Dave, Merlina, Farmer Send, Sendy, Pepe and Paper Hands who has no running lock, from their own SEND (deposited from their wallet first). ${note}`, () => rallyCast(), { icon: "📯", kind: "ghost", fn: "StakingFacet.stakeLock", xp: 20, sound: "powerup", fx: "magic", done: "The cast locked up" });
}
/** A row of cast faces with their live veSEND (stakeVotingPower). */
export function castPowerRow() {
  return live(async () => {
    const pw = await Promise.all(CAST.map((_, i) => view("StakingViewFacet", "stakeVotingPower", [C.accounts[i]])));
    return h(
      "div.pl-staking-faces",
      CAST.map((c, i) => h(`span.pl-staking-face${pw[i] ? ".on" : ""}`, { "data-tip": `${c.name()}: ${fmt(pw[i])} veSEND now (stakeVotingPower)` }, h("span.pl-staking-face-e", c.emoji), h("small", pw[i] ? compact(pw[i]) : "—"))),
    );
  });
}

/**
 * The owner's settings of a building, gathered in one folded "👑 Owner's desk" at the bottom.
 * Everyone sees it and may try; the contract refuses anyone but the diamond's owner.
 */
export function ownerDesk(...stations) {
  return h(
    "details.pl-staking-desk",
    h("summary", { "data-tip": "This building's owner-only settings. Anyone may try them: the contract refuses everyone but the diamond's owner." }, h("span.pl-staking-desk-t.display", "👑 Owner's desk"), h("small", isOwner() ? "You hold the crown: these levers are yours" : "Only the diamond's owner may pull these")),
    h("div.pl-staking-desk-in", grid(...stations)),
  );
}
/** Phones: every station but the glowing one keeps its description to a few lines (the whole text is its tip). */
export function phoneTidy(root) {
  for (const d of root.querySelectorAll(".station:not(.station-glow) .station-desc")) {
    d.classList.add("pl-staking-clamp");
    d.dataset.tip = d.textContent;
  }
}

// --- the play layer ----------------------------------------------------------------------------
const RUNGS = [7 * DAY, 30 * DAY, 90 * DAY, 182 * DAY, YEAR, 2 * YEAR, 4 * YEAR];
const rungName = (s) => (s >= YEAR ? `${s / YEAR}y` : s >= 30 * DAY ? `${Math.round(s / (30 * DAY))}mo` : `${s / DAY}d`);
const rarityOf = (bps) => (Number(bps) >= 40000 ? "legendary" : Number(bps) >= 20000 ? "epic" : Number(bps) >= 10000 ? "rare" : "common");
const MAX_BOOST = 45000; // 4.0x from the lock plus 0.5x from a hero (stakeConfig says so too)

export default {
  hostWho: 4,
  host: async (ctx) => {
    const ps = await relicsOf().catch(() => []);
    if (!ps.length) return "Welcome to the Temple. Lay SEND on the altar and it becomes a relic: veSEND that earns from the stream and votes across Send Farms. The longer the lock, the brighter it burns.";
    const ripe = ps.filter((p) => p.pendingReward > 0n).length;
    return ripe ? `Your relics have been gathering SEND. ${ripe === 1 ? "One is" : `${ripe} are`} ready to claim.` : `You keep ${ps.length} relic${ps.length > 1 ? "s" : ""} here. Diamond hands, friend. Diamond hands.`;
  },
  intro: [
    { who: 4, text: "Diamond Dave. I never sell. I lock." },
    { who: 4, text: "Put SEND on the altar for 7 days up to 4 years. A 7-day lock burns at 0.4x; four years burns at 4.0x. Offer an idle hero with it and you get another 0.5x." },
    { act: "point", text: "Each lock is a relic: it earns from the SEND stream and it is your veSEND, your vote at the Town Hall, the Council and the Billboard. Leave before it ends and the Temple keeps 25%." },
  ],

  async ready() {
    const ps = await relicsOf().catch(() => []);
    const ripe = ps.filter((p) => p.pendingReward >= 1000n * E18).length; // worth the trip: at least 1,000 SEND waiting
    const done = ps.filter((p) => p.canWithdraw).length;
    if (done) return { count: done, text: `${done} relic${done > 1 ? "s have" : " has"} unlocked: withdraw at the Staking Temple` };
    if (ripe) return { count: ripe, text: `Your relics hold SEND from the stream: claim it at the Staking Temple` };
    return null;
  },

  play(root) {
    useCss("css/play/staking.css");
    const pending = new Map(); // position id → { el, last } for the live reward readouts
    const relics = relicStation(pending);
    root.append(grid(altar(), relics, bowl(), board(), pilgrims()), ownerDesk(lectern()));
    phoneTidy(root);
    // Re-read each relic's waiting reward every few seconds: the chain's clock runs, the reward grows.
    let busy = false;
    const iv = setInterval(async () => {
      if (busy || document.hidden) return;
      busy = true;
      try {
        for (const [id, o] of pending) {
          if (!o.el.isConnected) {
            pending.delete(id);
            continue;
          }
          const v = await view("StakingViewFacet", "stakePending", [id]).catch(() => null);
          if (v === null || v === o.last) continue;
          countUp(o.el, num(o.last), num(v), { ms: 1600, format: (n) => n.toLocaleString("en-US", { maximumFractionDigits: 2 }) });
          o.last = v;
        }
      } finally {
        busy = false;
      }
    }, 3000);
    return () => clearInterval(iv);
  },
};

// --- the altar: open a relic ---------------------------------------------------------------------
function altar() {
  const st = { dur: YEAR, hero: 0 };
  const amount = amountInput("1000000", "SEND to lock", "How much SEND to lock, in whole tokens (at least 1,000)");
  const rungRow = h("div.pl-staking-rungs", { role: "radiogroup", "aria-label": "Lock length" });
  const heroRow = h("div.stack");
  const preview = h("div.pl-staking-preview");
  let boosts = [];
  const drawRungs = () =>
    clear(
      rungRow,
      RUNGS.map((s, i) =>
        h(
          "button.pl-staking-rung",
          { type: "button", role: "radio", "aria-checked": String(s === st.dur), "data-tip": `Lock for ${durLabel(s)}${boosts[i] ? `: ${x(boosts[i])} boost (stakeCalculateBoost)` : ""}`, onclick: () => ((st.dur = s), drawRungs(), drawPreview()) },
          h("b", rungName(s)),
          h("small", boosts[i] ? x(boosts[i]) : "…"),
        ),
      ),
    );
  const drawPreview = async () => {
    try {
      const [b, cfg, pot] = await Promise.all([view("StakingViewFacet", "stakeCalculateBoost", [BigInt(st.dur)]), view("StakingViewFacet", "stakeConfig"), view("StakingViewFacet", "stakeStats")]);
      const a = (() => {
        try {
          return parseUnits(String(amount.value || "0"), 18);
        } catch {
          return 0n;
        }
      })();
      const boost = b + (st.hero ? cfg.heroBonusBps : 0n);
      const t = await now();
      // what it would earn today: the pot's daily stream, shared by amount × boost (this lock's among them)
      const mine = (a * boost) / 10000n;
      const stream = pot.rewardRate * 86400n < pot.rewardPot ? pot.rewardRate * 86400n : pot.rewardPot; // (never more than the pot holds)
      const aDay = mine ? (stream * mine) / (BigInt(pot.totalBoosted) + mine) : 0n;
      const leave = (a * BigInt(cfg.earlyWithdrawalPenaltyBps)) / 10000n;
      const unlocks = stat({ label: "Unlocks", value: new Date((t + st.dur) * 1000).toLocaleDateString("en-US", { day: "numeric", month: "short", year: "numeric" }), icon: "🔓", tip: `In ${durLabel(st.dur)}, on the chain's clock. Leaving earlier costs ${pct(cfg.earlyWithdrawalPenaltyBps)} of the SEND.` });
      unlocks.dataset.frontWarn = `Leaving early costs ${pct(cfg.earlyWithdrawalPenaltyBps)}${leave ? `: ${fmt(leave, 0)} SEND` : ""}`; // (the simple card's warning: engine/front.js)
      unlocks.dataset.frontWarnFirst = `Leaving early costs ${pct(cfg.earlyWithdrawalPenaltyBps)} of it`;
      const earn = stat({ label: aDay ? "You earn now" : "You earn", value: aDay ? `About ${compact(aDay)} SEND a day` : "Nothing until the reward pot is filled", icon: "✨", kind: "gold", tip: `At today's rate and with today's lockers: it changes as others join or leave, and stops when the reward pot is empty. The longer the lock, the bigger your share. Your boost is ${x(boost)}: stakeCalculateBoost(${durLabel(st.dur)}): 0.4x at 7 days up to 4.0x at 4 years${st.hero ? ", plus 0.5x for the hero" : ""}` });
      clear(
        preview,
        earn,
        stat({ label: "veSEND", value: compact((a * boost) / 10000n), icon: "🗳️", kind: "ice", tip: "Voting power = amount × boost, until the lock ends; then it is 0" }),
        unlocks,
        aDay ? h("p.pl-staking-rate", "Today's rate: it drops as more people lock") : null, // (a rate, not a promise: said on the card itself)
      );
    } catch {
      clear(preview);
    }
  };
  amount.addEventListener("input", drawPreview);
  (async () => {
    boosts = await Promise.all(RUNGS.map((s) => view("StakingViewFacet", "stakeCalculateBoost", [BigInt(s)]))).catch(() => []);
    drawRungs();
    drawPreview();
  })();
  drawRungs();
  const ui = { lead: null };
  const drawHeroes = async () => {
    const heroes = await heroesOf().catch(() => []);
    const idle = heroes.filter((x) => Number(x.status) === 0);
    if (st.hero && !idle.some((x) => x.id === st.hero)) {
      st.hero = 0;
      ui.lead?.redraw();
    }
    clear(
      heroRow,
      idle.length
        ? h(
            "div.loot-grid",
            idle.slice(0, 8).map((hero) =>
              tile({ icon: classOf(hero).emoji, title: hero.name || `Hero #${hero.id}`, sub: `Lv ${hero.level} ${classOf(hero).name}`, rarity: st.hero === hero.id ? "legendary" : "rare", selected: st.hero === hero.id, tip: `Offer hero #${hero.id} with the lock for +0.5x. It waits in the Temple's escrow and comes back to whoever closes the relic.`, onclick: () => ((st.hero = st.hero === hero.id ? 0 : hero.id), drawHeroes(), drawPreview(), ui.lead?.redraw()) }),
            ),
          )
        : h("p.dim", "No idle hero to offer (an idle hero from the Hero Hall adds +0.5x)."),
    );
  };
  drawHeroes();
  // The main verb, chosen from the chain: the lock (with the hero when one is picked), or, after an
  // emergency, the way out.
  const lockVerb = (big) =>
    verb("Lock SEND", "stakeLock(amount, duration): opens a new relic at that lock's boost. If your vault holds less than the amount, the difference is deposited from your wallet first (approve + ledgerDepositSend).", async () => {
      const a = readWei(amount, "SEND to lock");
      await ensureSend(a);
      return sendAs("StakingFacet", "stakeLock", [a, BigInt(st.dur)], { label: "Lock SEND at the altar" });
    }, { icon: "🔒", big, kind: big ? "primary" : "ghost", step: big ? "f-stake" : null, fn: "StakingFacet.stakeLock", xp: 50, quest: "stake", sound: "powerup", done: "Relic forged", after: (r, b) => relicReveal(r, b) });
  const heroVerb = () =>
    verb(`Lock with hero #${st.hero}`, "stakeLockWithHero(amount, duration, heroId): the same lock with your chosen idle hero deposited for +0.5x. The hero comes back when the relic closes.", async () => {
      const a = readWei(amount, "SEND to lock");
      await ensureSend(a);
      return sendAs("StakingFacet", "stakeLockWithHero", [a, BigInt(st.dur), BigInt(st.hero)], { label: `Lock SEND with hero #${st.hero}` });
    }, { icon: "🦸", big: true, kind: "gold", step: "f-stake", fn: "StakingFacet.stakeLockWithHero", xp: 60, quest: "stake", sound: "powerup", done: "Relic forged with a hero", after: (r, b) => (relicReveal(r, b), drawHeroes()) });
  const lead = (ui.lead = live(async () => {
    const s = await view("StakingViewFacet", "stakeStats");
    if (s.emergency) {
      const ps = await relicsOf();
      return ps.length
        ? verb("Leave in the emergency", `stakeEmergencyWithdraw(${ps[0].id}): an emergency is declared, so relic #${ps[0].id} leaves with everything and no penalty`, () => sendAs("StakingExitFacet", "stakeEmergencyWithdraw", [ps[0].id], { label: `Emergency exit of relic #${ps[0].id}` }), { icon: "🆘", big: true, kind: "gold", fn: "StakingExitFacet.stakeEmergencyWithdraw", xp: 10, done: "Left in the emergency", fly: { icon: "🪙", to: "#hud-send", count: 10 } })
        : h("p.dim", "An emergency has been declared: the Temple takes no new locks, ever.");
    }
    return st.hero ? [heroVerb(), lockVerb(false)] : [lockVerb(true)];
  }, "div.pl-staking-lead"));
  return station({
    icon: "🛕",
    title: "The Altar",
    desc: "Lay SEND on the altar for 7 days to 4 years. It becomes a relic: a staking position you can hold or hand on, earning from the SEND stream and voting as veSEND.",
    wide: true,
    glow: true,
    children: [
      h("div.pl-staking-altar", h("label.field", "SEND to lock", amount), presets(amount, [["10K", "10000"], ["1M", "1000000"], ["10M", "10000000"], ["50M", "50000000"]])),
      h("div.stack", h("small.pl-staking-k", "Lock length"), rungRow),
      h("div.stack", { "data-more": "" }, h("small.pl-staking-k", "Offer a hero (optional)"), heroRow),
      preview,
    ],
    actions: [lead],
  });
}

async function relicReveal(r, b) {
  const e = r?.logs?.find((l) => l.name === "StakeLocked")?.args;
  flash("rgba(185,140,255,.35)", 360);
  burst(b, { kind: "magic", count: 40 });
  if (!e) return;
  await reveal({ title: `Relic #${e.positionId}`, subtitle: `${fmt(e.amount)} SEND locked for ${durLabel(Number(e.lockDuration))}`, icon: e.heroId ? "🦸" : "🔮", rarity: rarityOf(e.boostBps), note: `${x(e.boostBps)} boost · ${fmt((e.amount * e.boostBps) / 10000n)} veSEND` });
}

// --- your relics ------------------------------------------------------------------------------------
function relicStation(pending) {
  const body = live(async () => {
    const [ps, cfg] = await Promise.all([relicsOf(), view("StakingViewFacet", "stakeConfig")]);
    pending.clear();
    if (!ps.length) return h("div.pl-staking-empty", h("span", { "aria-hidden": "true" }, "🕯️"), h("p", "No relics yet. Lock SEND at the altar and one will glow here."));
    const extra = await Promise.all(ps.map((p) => Promise.all([view("StakingViewFacet", "stakeLedgerId", [p.id]), view("StakingViewFacet", "stakePosition", [p.id])])));
    return h("div.pl-staking-relics", ps.map((p, k) => relicCard(p, cfg, pending, extra[k])));
  });
  return station({ icon: "🔮", title: "Your relics", desc: "Every lock you hold, burning brighter the bigger its boost. Rewards gather by the second; claim them any time. When a lock ends, its veSEND goes out with it.", wide: true, children: [body] });
}

function relicCard(p, cfg, pending, [lid, pv]) {
  const boostPct = Math.min(100, (Number(p.boostBps) / MAX_BOOST) * 100);
  const lockPct = p.lockDuration ? Math.max(0, Math.min(100, (1 - Number(p.timeLeft) / Number(p.lockDuration)) * 100)) : 100;
  const reward = h("b.stat-value.pl-staking-reward", fmt(p.pendingReward, 2));
  pending.set(p.id, { el: reward, last: p.pendingReward });
  const card = h(`article.pl-staking-relic.rarity-${rarityOf(p.boostBps)}${p.expired ? ".is-done" : ""}`, { style: { "--glow": `${0.25 + boostPct / 140}`, "--lock": `${lockPct}%` } });
  const later = RUNGS.filter((s) => s > Number(p.timeLeft) + 60);
  const ext = h("select", { "aria-label": "New lock length", "data-tip": "stakeExtendLock restarts the lock from now at this length; it must end later than the current lock" }, later.length ? later.map((s) => h("option", { value: String(s) }, `${durLabel(s)}`)) : h("option", { value: "" }, "Already at the longest lock"));
  const top = amountInput("1000000", "Top up", "SEND to add to this relic (at least 1,000)");
  let to = playerIndex() === 4 ? 1 : 4;
  const pick = castPicker({ value: to, skip: [playerIndex()], onPick: (i) => (to = i), label: "Hand it to" });
  const id = p.id;
  const main = [
    verb("Claim", "stakeClaim(positionId): pays this relic's SEND from the stream into your vault", () => sendAs("StakingFacet", "stakeClaim", [id], { label: `Claim relic #${id}` }), {
      icon: "🧺", fn: "StakingFacet.stakeClaim", xp: 25, quest: "claim", sound: "cashout", done: "Reward claimed",
      fly: { icon: "🪙", to: "#hud-send", count: 10 },
      float: (r) => {
        const e = r?.logs?.find((l) => l.name === "StakeRewardPaid")?.args;
        return e ? `+${fmt(e.amount, 2)} SEND` : "+ SEND";
      },
      after: (r) => {
        const s = r?.logs?.find((l) => l.name === "StakePotShortfall")?.args;
        if (s) Story.say([{ who: 4, text: `The offering bowl ran short by ${fmt(s.unpaid, 2)} SEND. The stream pauses until the owner refills it at the lectern.` }]);
      },
    }),
    p.canWithdraw
      ? verb("Withdraw", "stakeWithdraw(positionId): the lock has ended: your SEND, the reward and any hero come back, and the relic is burned", () => sendAs("StakingExitFacet", "stakeWithdraw", [id], { label: `Withdraw relic #${id}` }), { icon: "🔓", kind: "gold", fn: "StakingExitFacet.stakeWithdraw", xp: 30, sound: "unlock", done: "Relic redeemed", fly: { icon: "🪙", to: "#hud-send", count: 14 }, after: (r, b) => burst(b, { kind: "coins", count: 34 }) })
      : verb(`Leave early (−${compact(p.earlyExitPenalty)})`, `stakeEarlyWithdraw(positionId): out now, but ${fmt(p.earlyExitPenalty)} SEND (${pct(cfg.earlyWithdrawalPenaltyBps)}) goes to the treasury. You keep the rest and the reward.`, () => sendAs("StakingExitFacet", "stakeEarlyWithdraw", [id], { label: `Leave relic #${id} early` }), {
          icon: "🏃", kind: "danger", fn: "StakingExitFacet.stakeEarlyWithdraw", xp: 10, sound: "crash", done: "Left early",
          after: (r, b) => {
            const e = r?.logs?.find((l) => l.name === "StakeEarlyWithdrawn")?.args;
            shake(card.closest(".station") ?? card, 7, 360);
            burst(b, { kind: "smoke", count: 18 });
            if (e) floatText(b, `−${fmt(e.penalty)} SEND penalty`, { kind: "loss", big: true });
          },
        }),
    verb("Extend", "stakeExtendLock(positionId, newDuration): restarts the lock from now at the length chosen under More rites, and re-rates its boost", () => {
      if (!ext.value) throw refuse("This relic is already locked as long as it can be.");
      return sendAs("StakingFacet", "stakeExtendLock", [id, BigInt(ext.value)], { label: `Extend relic #${id}` });
    }, { icon: "⏫", kind: "ghost", fn: "StakingFacet.stakeExtendLock", xp: 20, sound: "boost", done: "Lock extended", fx: "magic" }),
  ];
  const more = h(
    "details.pl-staking-more",
    h("summary", { "data-tip": "Extend, top up, auto-max, sync, the emergency exit, or hand the relic to someone" }, "More rites"),
    h(
      "div.stack",
      h("div.pl-staking-two", h("label.field", "Extend to", ext), h("label.field", "Top up (SEND)", top)),
      h(
        "div.station-actions",
        verb("Top up", "stakeIncreaseAmount(positionId, amount): claims first, adds SEND, then re-rates the WHOLE relic to the smaller of its boost and the boost its time left would earn. Extend first to keep a high boost.", async () => {
          const a = readWei(top, "Top up");
          await ensureSend(a);
          return sendAs("StakingFacet", "stakeIncreaseAmount", [id, a], { label: `Top up relic #${id}` });
        }, { icon: "➕", kind: "ghost", fn: "StakingFacet.stakeIncreaseAmount", xp: 20, quest: "stake", sound: "coin", done: "Relic topped up", fx: "coins" }),
        verb(p.autoMaxLock ? "Auto-max off" : "Auto-max on", p.autoMaxLock ? "stakeToggleAutoMaxLock(positionId): stops re-extending the lock on every claim (it is not shortened)" : "stakeToggleAutoMaxLock(positionId): the lock jumps to 4 years at 4.0x, and every claim re-extends it. This commits the SEND for four years.", () => sendAs("StakingFacet", "stakeToggleAutoMaxLock", [id], { label: `Toggle auto-max on relic #${id}` }), { icon: "♾️", kind: "ghost", fn: "StakingFacet.stakeToggleAutoMaxLock", xp: 15, sound: "magic", done: "Auto-max toggled" }),
        verb("Sync", "stakeSync(positionId): brings the relic's voting record up to date after it changed hands by a plain ledger transfer", () => sendAs("StakingFacet", "stakeSync", [id], { label: `Sync relic #${id}` }), { icon: "🔄", kind: "ghost", fn: "StakingFacet.stakeSync", xp: 10, done: "Relic synced" }),
        verb("Emergency exit", "stakeEmergencyWithdraw(positionId): only after the owner has declared an emergency at the lectern; then everything comes back with no penalty. Until then the Temple refuses.", () => sendAs("StakingExitFacet", "stakeEmergencyWithdraw", [id], { label: `Emergency exit of relic #${id}` }), { icon: "🆘", kind: "ghost", fn: "StakingExitFacet.stakeEmergencyWithdraw", xp: 10, done: "Emergency exit" }),
      ),
      h("small.pl-staking-k", "Hand the relic to"),
      pick,
      h(
        "div.station-actions",
        verb("Hand it over", "LedgerFacet.transfer of the relic's ledger id: they hold it from then on, unclaimed reward included; they adopt its votes with Sync", () => sendAs("LedgerFacet", "transfer", [C.accounts[to], p.ledgerId, 1n], { label: `Hand relic #${id} to ${CAST[to].name()}` }), { icon: "🎁", kind: "ghost", xp: 15, sound: "swap", done: "Relic handed over", after: (r, b) => flyTo(b, document.querySelector('.cast-chip[aria-checked="true"]') ?? b, { icon: "🔮", count: 3 }) }),
      ),
      h("small.dim", `Ledger id 0x${lid.toString(16).slice(0, 4)}…${lid.toString(16).slice(-6)} (stakeLedgerId). Its votes are recorded under ${whoName(pv.votingHolder)} (stakePosition); locked on ${new Date(Number(pv.stakeTimestamp) * 1000).toLocaleDateString("en-US")}.`),
    ),
  );
  return clear(
    card,
    h(
      "div.pl-staking-relic-in",
      h(
        "div.stack.pl-staking-relic-a",
    h(
      "div.pl-staking-relic-top",
      h("div.pl-staking-orb", { "aria-hidden": "true" }, h("span", p.heroId ? "🦸" : p.expired ? "🪨" : "🔮")),
      h(
        "div.stack.pl-staking-relic-head",
        h("h4.display", `Relic #${id}`),
        h(
          "div.row",
          p.expired ? h("span.chip.gold", { "data-tip": "The lock has ended: no voting power and no boost. Withdraw it." }, "Lock ended") : countdown(Number(p.lockEnd), { prefix: "Unlocks in", ready: "🔓 Unlocked", tip: "The lock's end, on the chain's clock", onReady: () => (floatText(card, "Unlocked!", { kind: "crit", big: true }), burst(card, { kind: "stars", count: 30 })) }),
          p.autoMaxLock ? h("span.chip.gold", { "data-tip": "Every claim re-extends the lock to 4 years" }, "♾️ Auto-max") : null,
          p.heroId ? h("span.chip.green", { "data-tip": "+0.5x while the hero sits in the lock" }, `🦸 Hero #${p.heroId}`) : null,
        ),
      ),
    ),
    h(
      "div.pl-staking-stats",
      stat({ label: "Locked", value: compact(p.amount), unit: "SEND", icon: "🪙", tip: `${fmt(p.amount)} SEND in the lock` }),
      stat({ label: "veSEND", value: compact(p.votingPower), icon: "🗳️", kind: "ice", tip: "This relic's voting power: amount × boost while the lock runs" }),
      h("div.stat.stat-green", { "data-tip": "stakePending: SEND from the stream, re-read from the chain every few seconds" }, h("span.stat-icon", { "aria-hidden": "true" }, "🧺"), h("div.stat-body", h("small.stat-label", "Reward waiting"), reward)),
    ),
      ),
      h(
        "div.stack.pl-staking-relic-b",
    meter({ label: "Boost", value: Number(p.boostBps), max: MAX_BOOST, kind: "gold", icon: "✨", text: `${x(p.boostBps)} of ${x(MAX_BOOST)}`, tip: "The boost against the most there is: 4.0x from a 4-year lock plus 0.5x from a hero" }),
    meter({ label: "Lock", value: lockPct, max: 100, kind: "ice", icon: "⏳", text: `${Math.round(lockPct)}% of ${durLabel(Number(p.lockDuration))}`, tip: "How much of the lock has passed" }),
    h("div.station-actions", main),
    more,
      ),
    ),
  );
}

// --- the offering bowl: the SEND stream ---------------------------------------------------------
function bowl() {
  const fund = amountInput("10000000", "SEND for the pot", "SEND from your vault into the reward pot (at least 10,000)");
  const body = live(async () => {
    const s = await view("StakingViewFacet", "stakeStats");
    const lasts = s.rewardPot && s.rewardRate ? Number(s.rewardPot / s.rewardRate) : 0;
    return h(
      "div.stack",
      h(
        "div.pl-staking-bowl",
        { "data-tip": "The reward pot: SEND not yet streamed out" },
        h("div.pl-staking-bowl-fill", { style: { "--fill": `${Math.min(100, lasts ? 20 + Math.log10(lasts) * 12 : 0)}%` } }),
        h("span.pl-staking-bowl-n.display", s.rewardPot ? compact(s.rewardPot) : "Empty"),
      ),
      h(
        "div.pl-staking-stats",
        stat({ label: "Per day", value: compact(s.rewardRate * 86400n), unit: "SEND", icon: "🌊", tip: `${fmt(s.rewardRate, 3)} SEND per second, shared by boosted amount` }),
        stat({ label: "Owed", value: compact(s.rewardsReserved), unit: "SEND", icon: "📒", tip: "Streamed out and waiting in relics to be claimed" }),
        stat({ label: "Locked", value: compact(s.totalStaked), unit: "SEND", icon: "🔒", tip: `${s.positionCount} relics; boosted weight ${fmt(s.totalBoosted)}` }),
      ),
      s.emergency
        ? h("div.msg.bust", h("h4", "Emergency declared"), "No new locks. Every relic may leave with no penalty (stakeEmergencyWithdraw).")
        : lasts
          ? h("p.dim", `At this rate the pot lasts about ${span(lasts)}. Paid out so far: ${fmt(s.totalRewardsPaid, 2)} SEND; penalties kept: ${fmt(s.totalPenalties)} SEND.`)
          : h("div.msg.warn", h("h4", "The bowl is empty"), "Nothing streams until the owner (or an approved notifier) fills it with stakeNotifyReward."),
    );
  });
  return station({
    icon: "🏺",
    title: "The offering bowl",
    desc: "Relics earn a fixed stream of SEND per second, shared by boosted amount, paid from this pot. When it runs dry the stream pauses: nothing is ever promised twice.",
    children: [body, h("label.field", "Fill it with (SEND)", fund), presets(fund, [["100K", "100000"], ["1M", "1000000"], ["10M", "10000000"]])],
    actions: [
      verb("Fill the bowl", "stakeNotifyReward(amount): moves SEND from your vault into the reward pot. Only the owner or an approved notifier may.", async () => {
        const a = readWei(fund, "SEND for the pot");
        await ensureSend(a);
        return sendAs("StakingAdminFacet", "stakeNotifyReward", [a], { label: "Fill the Temple's offering bowl" });
      }, { icon: "🏺", kind: "gold", fn: "StakingAdminFacet.stakeNotifyReward", xp: 20, sound: "pour", done: "The bowl is filled", fx: "coins" }),
      // Farm tools (optional module): fill it so the whole pot, old and new, streams out over four years
      hasModule("farmTools")
        ? verb("Fill it for four years", "farmToolsStakeFund(amount): moves SEND from your vault into the pot like stakeNotifyReward, then sets the stream so the whole pot (what was left plus this) pays out over four years. Only the owner or an approved notifier may.", async () => {
            const a = readWei(fund, "SEND for the pot");
            const v = await tryView("FarmToolsFacet", "farmToolsStakeFundPreview", [a]);
            await ensureSend(a);
            const r = await sendAs("FarmToolsFacet", "farmToolsStakeFund", [a], { label: "Fill the Temple's bowl for four years" });
            if (v) Story.say([{ who: "sendy", text: `The bowl now streams ${compact(v.rate * 86400n)} SEND a day: the whole pot over four years.` }]);
            return r;
          }, { icon: "⏳", kind: "ghost", fn: "FarmToolsFacet.farmToolsStakeFund", xp: 20, sound: "pour", done: "The bowl streams for four years", fx: "coins" })
        : null,
      verb("Catch up", "stakeCatchUp(128): walks a long backlog of lock ends so the next call fits in a block. Anyone may; it never changes a result.", () => sendAs("StakingFacet", "stakeCatchUp", [128n], { label: "Temple catch-up" }), { icon: "⚙️", kind: "ghost", fn: "StakingFacet.stakeCatchUp", xp: 10, done: "Stream caught up" }),
      timeVerb(DAY, "+1 day"),
      timeVerb(30 * DAY, "+30 days"),
    ],
  });
}

// --- the veSEND board -------------------------------------------------------------------------------
function board() {
  const body = live(async () => {
    const [n, total, mine, t] = await Promise.all([view("StakingViewFacet", "stakeCount"), view("StakingViewFacet", "stakeTotalVotingPower"), view("StakingViewFacet", "stakeVotingPower", [me()]), now()]);
    const [dayAgo, dayTotal, boostOf, held, voting, cps] = await Promise.all([
      view("StakingViewFacet", "stakeVotingPowerAt", [me(), BigInt(t - DAY)]).catch(() => 0n),
      view("StakingViewFacet", "stakeTotalVotingPowerAt", [BigInt(t - DAY)]).catch(() => 0n),
      view("StakingViewFacet", "stakeBoostOf", [me()]),
      view("StakingViewFacet", "stakePositionsOf", [me()]),
      view("StakingViewFacet", "stakeVotingPositionsOf", [me()]),
      view("StakingViewFacet", "stakeNumCheckpoints", [me()]),
    ]);
    const by = new Map();
    for (let i = 0n; i < n && i < 80n; i++) {
      const p = await view("StakingViewFacet", "stakeAt", [i]);
      if (!p.exists) continue;
      const k = p.owner.toLowerCase();
      const cur = by.get(k) ?? { addr: p.owner, power: 0n, n: 0 };
      cur.power += p.votingPower;
      cur.n++;
      by.set(k, cur);
    }
    const rows = [...by.values()].sort((a, b) => (b.power > a.power ? 1 : b.power < a.power ? -1 : 0)).slice(0, 8);
    const max = rows[0]?.power || 1n;
    return h(
      "div.stack",
      h(
        "div.pl-staking-stats",
        stat({ label: "Your veSEND", value: compact(mine), icon: "🗳️", kind: "ice", tip: `stakeVotingPower. A day ago: ${fmt(dayAgo)} (stakeVotingPowerAt)` }),
        stat({ label: "Everyone", value: compact(total), icon: "🌍", tip: `stakeTotalVotingPower. A day ago: ${fmt(dayTotal)} (stakeTotalVotingPowerAt)` }),
        stat({ label: "Your boost", value: boostOf.boostBps ? x(boostOf.boostBps) : "1.0x", icon: "🚜", kind: "gold", tip: `stakeBoostOf: what your locks give your farms${boostOf.until ? `, until ${new Date(Number(boostOf.until) * 1000).toLocaleDateString("en-US")}` : ""}` }),
      ),
      rows.length
        ? h(
            "ol.pl-staking-board",
            rows.map((r, i) =>
              h(
                `li${isMe(r.addr) ? ".me" : ""}`,
                h("span.pl-staking-rank", ["🥇", "🥈", "🥉"][i] ?? `${i + 1}.`),
                h("span.pl-staking-who", whoName(r.addr), h("small.dim", ` · ${r.n} relic${r.n > 1 ? "s" : ""}`)),
                h("span.pl-staking-bar", { "data-tip": `${fmt(r.power)} veSEND` }, h("i", { style: { width: `${Math.max(2, Number((r.power * 100n) / max))}%` } })),
                h("b", compact(r.power)),
              ),
            ),
          )
        : h("p.dim", "Nobody has locked any SEND yet."),
      h("small.dim", `You hold relic${held.length === 1 ? "" : "s"} ${[...held].map((i) => `#${i}`).join(", ") || "none"} (stakePositionsOf); ${voting.length} vote for you (stakeVotingPositionsOf); ${cps} voting checkpoints (stakeNumCheckpoints).`),
    );
  });
  return station({ icon: "🏆", title: "The veSEND board", desc: "Who carries the most weight right now, read from every relic on the chain.", children: [body] });
}

// --- the pilgrims: the cast lock up too, and Rugger tries his luck -------------------------------------
function pilgrims() {
  let who = playerIndex() === 6 ? 7 : 6;
  let dur = YEAR;
  const amount = amountInput(String(castScale(5_000_000n)), "SEND they lock", "How much SEND they lock (from their own wallet; on the testnet the cast's SEND is shared by every player, so keep it modest)");
  const durSel = h("select", { "aria-label": "Their lock", "data-tip": "How long they lock for" }, RUNGS.map((s) => h("option", { value: String(s), selected: s === dur }, durLabel(s))));
  durSel.addEventListener("change", () => (dur = Number(durSel.value)));
  return station({
    icon: "🧎",
    title: "The pilgrims",
    desc: "Votes need voters. The cast lock their own SEND here, so the Town Hall, the Council and the Billboard have more than one voice.",
    children: [
      say(4, "Every relic on that board is a vote. Bring friends."),
      castPowerRow(),
      castPicker({ value: who, skip: [playerIndex()], onPick: (i) => (who = i), label: "Pilgrim" }),
      h("div.pl-staking-two", h("label.field", "SEND they lock", amount), h("label.field", "For", durSel)),
    ],
    actions: [
      verb("They lock up", "stakeLock, sent by the pilgrim you picked from their own SEND (deposited from their wallet first)", () => castLock(who, readWei(amount, "SEND they lock"), dur), { icon: "🔒", fn: "StakingFacet.stakeLock", xp: 15, sound: "powerup", fx: "magic", done: "A pilgrim locked up" }),
      rallyVerb(),
      verb("Rugger pries a relic", "Rugger calls stakeWithdraw on your first relic. Only the relic's holder may close it, so the Temple refuses him (StakeNotPositionOwner).", async () => {
        const ps = await relicsOf();
        if (!ps.length) throw refuse("You have no relic for Rugger to try. Lock one first.");
        return sendAs("StakingExitFacet", "stakeWithdraw", [ps[0].id], { from: C.accounts[2], label: `🦹 Rugger tries to pry relic #${ps[0].id}` });
      }, { icon: "🦹", kind: "danger", expectRevert: true, revertText: "The Temple holds", xp: 15, quest: "raid", after: () => shake(undefined, 6, 300) }),
    ],
  });
}

// --- the lectern: the owner's settings ------------------------------------------------------------
function lectern() {
  const rate = amountInput("8.243", "SEND per second", "The stream's rate, SEND per second (at most 10)");
  const capP = amountInput("100000000", "Per-relic cap", "Most SEND one relic may hold");
  const capT = amountInput("2000000000", "Total cap", "Most SEND the Temple may hold");
  let notifier = 1;
  const status = live(async () => {
    const [c, ok] = await Promise.all([view("StakingViewFacet", "stakeConfig"), view("StakingViewFacet", "stakeIsNotifier", [C.accounts[notifier]])]);
    return h(
      "div.stack",
      rewards([
        { icon: "🌊", text: `${fmt(c.rewardRate, 3)} SEND/s (max ${fmt(c.maxRewardRate)})` },
        { icon: "🔒", text: `${compact(c.minStake)} to ${compact(c.maxStakePerPosition)} per relic`, kind: "ice" },
        { icon: "🏛️", text: `${compact(c.maxTotalStaked)} total cap`, kind: "ice" },
        { icon: "⏳", text: `${durLabel(Number(c.minLockDuration))} to ${durLabel(Number(c.maxLockDuration))}`, kind: "green" },
        { icon: "💸", text: `${pct(c.earlyWithdrawalPenaltyBps)} early-exit penalty` },
      ]),
      h("small.dim", `${cname(notifier)} ${ok ? "may" : "may not"} fill the bowl (stakeIsNotifier). Up to ${c.maxPositionsPerHolder} relics per holder; the escrow is ${nameOf(c.escrow)}; penalties go to ${whoName(c.treasury)} (stakeConfig).`),
    );
  });
  let armed = 0;
  const emergency = verb("Declare an emergency", "stakeDeclareEmergency(): IRREVERSIBLE. Stops new locks for good and lets every relic leave with no penalty. Only the owner may. Press twice to confirm.", () => {
    if (Date.now() - armed > 5000) {
      armed = Date.now();
      throw refuse("This is forever: no new locks, ever. Press again within 5 seconds to declare it.");
    }
    armed = 0;
    return sendAs("StakingAdminFacet", "stakeDeclareEmergency", [], { label: "Declare a staking emergency" });
  }, { icon: "🆘", kind: "danger", fn: "StakingAdminFacet.stakeDeclareEmergency", xp: 10, sound: "crash", done: "Emergency declared", after: () => flash("rgba(255,93,93,.35)", 500) });
  return station({
    icon: "📜",
    title: "The High Priest's lectern",
    wide: true,
    desc: "The Temple's settings. Only the diamond's owner may change them: anyone else who tries is refused by the contract.",
    children: [
      status,
      h("div.pl-staking-three", h("label.field", "Stream (SEND/s)", rate), h("label.field", "Per-relic cap", capP), h("label.field", "Total cap", capT)),
      castPicker({ value: notifier, onPick: (i) => ((notifier = i), status.redraw()), label: "Notifier" }),
    ],
    actions: [
      verb("Set the stream", "stakeSetRewardRate(rate): SEND streamed per second across all running relics. Only the owner may.", () => sendAs("StakingAdminFacet", "stakeSetRewardRate", [readWei(rate, "Rate")]), { icon: "🌊", kind: "ghost", fn: "StakingAdminFacet.stakeSetRewardRate", xp: 10, done: "Stream set" }),
      verb("Set relic cap", "stakeSetMaxStakePerPosition(cap). Only the owner may.", () => sendAs("StakingAdminFacet", "stakeSetMaxStakePerPosition", [readWei(capP, "Per-relic cap")]), { icon: "📏", kind: "ghost", fn: "StakingAdminFacet.stakeSetMaxStakePerPosition", xp: 10, done: "Relic cap set" }),
      verb("Set total cap", "stakeSetMaxTotalStaked(cap). Only the owner may.", () => sendAs("StakingAdminFacet", "stakeSetMaxTotalStaked", [readWei(capT, "Total cap")]), { icon: "🏛️", kind: "ghost", fn: "StakingAdminFacet.stakeSetMaxTotalStaked", xp: 10, done: "Total cap set" }),
      verb("Allow notifier", "stakeSetNotifier(notifier, true): the character you picked may fill the bowl too. Only the owner may.", () => sendAs("StakingAdminFacet", "stakeSetNotifier", [C.accounts[notifier], true]), { icon: "✅", kind: "ghost", fn: "StakingAdminFacet.stakeSetNotifier", xp: 10, done: "Notifier allowed" }),
      verb("Revoke notifier", "stakeSetNotifier(notifier, false). Only the owner may.", () => sendAs("StakingAdminFacet", "stakeSetNotifier", [C.accounts[notifier], false]), { icon: "✖", kind: "ghost", fn: "StakingAdminFacet.stakeSetNotifier", xp: 10, done: "Notifier revoked" }),
      verb("Sweep strays", "stakeSweep(SEND): sends SEND the escrow holds beyond principal and pots to the treasury. Only the owner may.", () => sendAs("StakingAdminFacet", "stakeSweep", [SEND_ID]), { icon: "🧹", kind: "ghost", fn: "StakingAdminFacet.stakeSweep", xp: 10, done: "Swept" }),
      emergency,
    ],
  });
}
