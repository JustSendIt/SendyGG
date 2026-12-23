// The Compounding Shrine: hand in a running veSEND relic (a staking position)
// and the shrine harvests its SEND for you, pouring it back into the lock (or
// paying it out, your choice), while the relic also drinks from an ETH bonus
// spring. Relics glow brighter the more they have compounded. Diamond Dave
// keeps the shrine.
//   The shrine         the brightest relic and the one thing to do next
//   Your glowing relics  every relic here: what a harvest would add and the boost
//                      it would leave (restakingProjection), harvest, payout or
//                      compound, take it back
//   The bonus spring   the ETH stream relics share by weight: fund it, catch up
//   The pilgrims       the cast hand in relics too; Rugger tries to grab one
//   Owner's desk       the spring's rate, stray sweeps
import { C, NET, TOKEN, ethAmount, formatUnits, timeTravel } from "../../chain.js";
import { CAST, me, sendAs, view } from "../../game.js";
import { clear, h } from "../../ui.js";
import { eventOf, live, now, refuse } from "../../screens/kit.js";
import { ensureSend } from "../../screens/farms/common.js";
import { burst, countUp, flash, floatText, flyTo, pulse, shake } from "../../engine/juice.js";
import { countdown, grid, meter, presets, rewards, say, stat, station, tile, useCss, verb } from "../../engine/ui-game.js";
import { DAY, E18, YEAR, amountInput, castLock, cname, compact, fmt, goVerb, isMe, num, ownerDesk, phoneTidy, readWei, relicsOf, runningOf, timeVerb, whoName, x } from "./staking.js";

const DAVE = 4;
const RUGGER = 2;
const FARMER = 5;
const MERLINA = 6;
const ETH_UNIT = 10n ** 18n;
/** What Farmer Send pours into the spring: half an ETH; on the testnet a fifth of a game ETH (he keeps his test ETH for gas). */
const FARMER_ETH = () => (NET.testnet ? ethAmount(0.2) : ETH_UNIT / 2n);
/** RestakingBlocker, in order: what a harvest of that relic does with its SEND. */
const BLOCKER = [
  "compounds into the lock",
  "is paid to you (payout mode)",
  "waits here: under the Temple's 1,000 SEND top-up floor",
  "waits here: the lock has ended",
  "waits here: the Staking Temple is paused",
  "waits here: the shrine is paused",
  "waits here: the Temple declared an emergency",
  "waits here: the staking caps leave no room",
];
const st = { pick: null, chat: null };
/** n game ETH as text for an amount box (0.001 ETH each on the testnet, whose ETH comes from a faucet). */
const ethText = (n) => formatUnits(ethAmount(n), 18).replace(/\.0$/, "");
/** SEND the cast lock: their testnet wallets hold 20,000,000, so a tenth there. */
const castSend = (local, testnet) => (NET.testnet ? testnet : local) * E18;
const chat = (who, text) => st.chat && clear(st.chat, say(who, text));
const eth = (w, d = 4) => `${(num(w) || 0).toLocaleString("en-US", { maximumFractionDigits: d })} ETH`;
const mine = (addr = me()) => view("RestakingViewFacet", "restakingDepositViewsOf", [addr]);
/** How brightly a relic glows: 0.25 when handed in, full once compounding grew it by a tenth. */
const glowOf = (d) => {
  const base = num(d.amount) - num(d.compounded);
  const grown = base > 0 ? num(d.compounded) / base : 0;
  return Math.min(1, 0.25 + 7.5 * grown);
};
const wei = (input, what) => readWei(input, what);

export default {
  hostWho: DAVE,
  host: async () => {
    const ds = await mine().catch(() => []);
    if (!ds.length) return "Bring me a relic from the Temple. I'll tend it: every harvest goes back into the lock, and the spring pays it ETH on top.";
    const ripe = ds.filter((d) => d.pendingReward > 0n).length;
    return ripe ? `${ripe === 1 ? "A relic of yours is" : `${ripe} of your relics are`} heavy with SEND. Harvest, and watch it glow.` : "Your relics are resting in the shrine. The longer they stay, the brighter they burn.";
  },
  intro: [
    { who: DAVE, text: "The Compounding Shrine. Hand me a running relic from the Staking Temple and I keep it for you." },
    { who: DAVE, text: "Each harvest takes the SEND your relic earned and pours it back into the lock. Bigger lock, bigger share of the stream, bigger glow. Or have it paid out: your call." },
    { act: "point", text: "Topping a lock up re-rates it to the time it has left, just as at the Temple, so the shrine shows the boost a harvest would leave before you do it. Relics here also share an ETH bonus spring, and you can take them back at any time." },
  ],

  async ready() {
    const ds = await mine().catch(() => []);
    const ripe = ds.filter((d) => d.pendingReward >= 1000n * E18).length; // worth the trip: a full top-up waiting
    return ripe ? { count: ripe, text: `${ripe} relic${ripe > 1 ? "s are" : " is"} ripe at the Compounding Shrine: harvest to compound` } : null;
  },

  play(root) {
    useCss("css/play/staking.css"); // the owner's desk
    useCss("css/play/restaking.css");
    st.chat = h("div.pl-restaking-chat", { "aria-live": "polite" });
    const counters = new Map(); // position id → { el, last } live readouts of the reward waiting
    root.append(grid(shrine(), relicsHere(counters), spring(), pilgrims()), ownerDesk(lectern()));
    phoneTidy(root);
    let busy = false;
    const iv = setInterval(async () => {
      if (busy || document.hidden) return;
      busy = true;
      try {
        for (const [id, o] of counters) {
          if (!o.el.isConnected) {
            counters.delete(id);
            continue;
          }
          const d = await view("RestakingViewFacet", "restakingDepositOf", [id]).catch(() => null);
          if (!d || !d.held || d.pendingReward === o.last) continue;
          countUp(o.el, num(o.last), num(d.pendingReward), { ms: 1500, format: (n) => n.toLocaleString("en-US", { maximumFractionDigits: 2 }) });
          o.last = d.pendingReward;
        }
      } finally {
        busy = false;
      }
    }, 3000);
    return () => clearInterval(iv);
  },
};

// --- the harvest itself, shared by the shrine and the relic cards ---------------------------------------
function harvestVerb(d, { big = false, label } = {}) {
  return verb(label ?? (d.payout ? "Harvest: pay me" : "Harvest & compound"), `restakingHarvest(#${d.positionId}): collects the relic's SEND from the Temple's stream (as stakeClaim would, auto-max-lock re-extending) and pays its ETH bonus to you. In compound mode the SEND, with anything banked, tops the lock up once it reaches 1,000 SEND; in payout mode it is paid to you.`, () => sendAs("RestakingFacet", "restakingHarvest", [d.positionId], { label: `Harvest relic #${d.positionId} at the shrine` }), {
    icon: d.payout ? "🧺" : "🔆",
    big,
    kind: big ? "primary" : d.payout ? "gold" : "primary",
    fn: "RestakingFacet.restakingHarvest",
    xp: 30,
    quest: "claim",
    sound: "powerup",
    done: d.payout ? "Harvest paid out" : "Harvest compounded",
    after: (r, b) => {
      const e = eventOf(r, "RestakingHarvested");
      const card = b.closest(".pl-restaking-relic") ?? document.querySelector(`.pl-restaking-relic[data-id="${d.positionId}"]`);
      if (card) {
        card.classList.remove("is-flare");
        void card.offsetWidth;
        card.classList.add("is-flare");
      }
      flash("rgba(255,236,160,.28)", 360);
      burst(card ?? b, { kind: "stars", count: 30 });
      if (!e) return;
      if (e.compounded > 0n) {
        floatText(b, `+${compact(e.compounded)} SEND into the lock`, { kind: "gain", big: true });
        chat(DAVE, "In it goes. Feel that? The relic burns brighter.");
      } else if (e.paidOut > 0n) {
        flyTo(b, "#hud-send", { icon: "🪙", count: 8 });
        floatText(b, `+${compact(e.paidOut)} SEND to you`, { kind: "gain", big: true });
        chat(DAVE, "Paid out, as you asked. The relic keeps its size.");
      } else if (e.harvested > 0n) {
        floatText(b, `${compact(e.harvested)} SEND banked`, { kind: "info" });
        chat(DAVE, "Banked for now. It joins the lock once there is enough, or once the Temple lets it.");
      } else {
        floatText(b, "Nothing grew yet", { kind: "info" });
      }
    },
  });
}
function depositVerb(p, { big = false } = {}) {
  return verb(big ? `Hand relic #${p.id} to the shrine` : "Hand it in", `restakingDeposit(#${p.id}): moves your running relic into the shrine's keeping. It leaves your veSEND at the Temple while it is here (the shrine reports it with restakingPowerOf), and its harvests compound by default.`, () => sendAs("RestakingFacet", "restakingDeposit", [p.id], { label: `Hand relic #${p.id} to the shrine` }), {
    icon: "🛐",
    big,
    kind: big ? "primary" : "ghost",
    fn: "RestakingFacet.restakingDeposit",
    xp: 40,
    quest: "stake",
    sound: "beam",
    done: "Relic in the shrine",
    after: (r, b) => {
      burst(b, { kind: "magic", count: 32 });
      flyTo(b, document.querySelector(".pl-restaking-altar") ?? b, { icon: "🔆", count: 6 });
      chat(DAVE, `Relic #${p.id} rests on the altar now. Come back when it's heavy and we'll pour it back in.`);
      st.pick = null;
    },
  });
}

// --- the shrine: the next thing to do --------------------------------------------------------------------
function shrine() {
  const altar = live(async () => {
    const [ds, stats] = await Promise.all([mine(), view("RestakingViewFacet", "restakingStats")]);
    const best = [...ds].sort((a, b) => (b.pendingReward > a.pendingReward ? 1 : -1))[0];
    const g = best ? glowOf(best) : 0.12;
    return h(
      "div.pl-restaking-altar",
      { style: { "--glow": String(g) }, role: "img", "aria-label": best ? `Your brightest relic, #${best.positionId}, glows at ${Math.round(g * 100)}%` : "An empty altar" },
      h("div.pl-restaking-halo", { "aria-hidden": "true" }),
      h("div.pl-restaking-orb", { "aria-hidden": "true" }, best ? "🔆" : "🕯️"),
      h("div.pl-restaking-stone", { "aria-hidden": "true" }),
      h("small.pl-restaking-cap", { "data-tip": "restakingStats: relics in the shrine, and their weight in the bonus spring" }, `${stats.deposits} relic${stats.deposits === 1n ? "" : "s"} in the shrine · weight ${compact(stats.totalWeight)}`),
    );
  });
  const bar = live(async () => {
    const [ds, relics, stake] = await Promise.all([mine(), relicsOf(), view("StakingViewFacet", "stakeStats")]);
    const running = runningOf(relics);
    // ripe: enough to top the lock up (compound mode), or anything at all (payout mode)
    const ripe = [...ds].filter((d) => (d.payout ? d.pendingReward > 0n : d.pendingReward + d.banked >= 1000n * E18)).sort((a, b) => (b.pendingReward > a.pendingReward ? 1 : -1));
    const pick = running.find((p) => p.id === st.pick) ?? running[0];
    const dry = stake.rewardPot === 0n && stake.rewardsReserved === 0n;
    let main;
    if (ripe.length) main = harvestVerb(ripe[0], { big: true, label: ripe[0].payout ? `Harvest relic #${ripe[0].positionId}` : `Harvest & compound relic #${ripe[0].positionId}` });
    else if (pick && !stake.emergency) main = depositVerb(pick, { big: true });
    else if (ds.length && NET.testnet) main = harvestVerb([...ds].sort((a, b) => (b.pendingReward > a.pendingReward ? 1 : -1))[0], { big: true, label: "Harvest what has grown" });
    else if (ds.length) main = verb("Let a day pass", "Time machine: moves your private chain's clock forward a day (one empty block), so the Temple's stream fills your relics", () => timeTravel(DAY), { icon: "⏩", big: true, kind: "primary", sound: "time", xp: 5, quest: "time", done: "A day passes", local: true });
    else main = goVerb("Forge a relic at the Temple →", "Walks to the Staking Temple: lock SEND there (stakeLock) for a running relic you can hand to the shrine", "staking");
    if (main?.dataset) main.dataset.step = [main.dataset.step, "fr-restaking"].filter(Boolean).join(" "); // the story's "Go" lands on the main button
    return h(
      "div.stack",
      NET.testnet && ds.length && !ripe.length && !dry ? h("small.mute", { "data-tip": "The testnet runs on real time: every wait here is a real one" }, "The Temple's stream pays your relics by the second; a harvest compounds once 1,000 SEND has grown (it banks less until then). Come back in a little while.") : null,
      dry && ds.length ? h("p.mute", { "data-tip": "StakingViewFacet.stakeStats: the Temple's reward pot" }, "🏜️ The Temple's stream is dry: nothing grows until its owner funds it at the Staking Temple.") : null,
      h("div.station-actions", main, dry ? goVerb("Fund the Temple's stream →", "Walks to the Staking Temple, whose owner funds the SEND stream (stakeNotifyReward)", "staking", { big: false, kind: "ghost" }) : null),
    );
  });
  // your relics still at the Temple, to pick which one to hand in
  const offer = live(async () => {
    const running = runningOf(await relicsOf());
    if (!running.length) return h("p.dim", "You hold no running relic at the Temple right now.");
    return h(
      "div.loot-grid",
      running.slice(0, 8).map((p) =>
        tile({
          icon: "🔒",
          title: `Relic #${p.id}`,
          sub: `${compact(p.amount)} SEND · ${x(p.boostBps)}`,
          rarity: Number(p.boostBps) >= 40000 ? "legendary" : Number(p.boostBps) >= 20000 ? "epic" : "rare",
          selected: (st.pick ?? running[0].id) === p.id,
          tip: `Relic #${p.id}: ${fmt(p.amount)} SEND locked until ${new Date(Number(p.lockEnd) * 1000).toLocaleDateString("en-US")}, ${fmt(p.boostedAmount)} veSEND. Pick it to hand it to the shrine.`,
          onclick: () => {
            st.pick = p.id;
            offer.redraw();
            bar.redraw();
          },
        }),
      ),
    );
  });
  return station({
    icon: "🛐",
    title: "The shrine",
    desc: "Lay a running relic on the altar. The shrine harvests what the Temple's stream pays it and pours it back into the lock, so the relic grows by itself and glows brighter as it does.",
    wide: true,
    glow: true,
    children: [h("div.pl-restaking-scene", altar, h("div.stack", h("small.pl-restaking-k", "Your relics at the Temple"), offer)), st.chat, bar],
  });
}

// --- your glowing relics ---------------------------------------------------------------------------------
function relicsHere(counters) {
  const body = live(async () => {
    const [ds, ids, t] = await Promise.all([mine(), view("RestakingViewFacet", "restakingDepositsOf", [me()]), now()]);
    if (!ds.length) return h("div.pl-restaking-none", h("span", { "aria-hidden": "true" }, "🕯️"), h("p", "No relic of yours rests here yet. Hand one in at the shrine above."));
    const cards = await Promise.all(
      [...ds].map(async (d) => {
        const [pj, bonus] = await Promise.all([view("RestakingViewFacet", "restakingProjection", [d.positionId]), view("RestakingViewFacet", "restakingPendingBonus", [d.positionId])]);
        const g = glowOf(d);
        const waiting = h("b.pl-restaking-count", { "data-tip": "The SEND the Temple's stream owes this relic now (re-read every few seconds)" }, num(d.pendingReward).toLocaleString("en-US", { maximumFractionDigits: 2 }));
        counters.set(d.positionId, { el: waiting, last: d.pendingReward });
        const grown = num(d.amount) - num(d.compounded) > 0 ? (100 * num(d.compounded)) / (num(d.amount) - num(d.compounded)) : 0;
        const ended = Number(d.lockEnd) <= t;
        const plan = pj.compoundable > 0n
          ? `A harvest now pours ${compact(pj.compoundable)} SEND in: ${compact(pj.amountNow)} → ${compact(pj.amountAfter)} SEND, boost ${x(pj.boostNow)} → ${x(pj.boostAfter)}, veSEND ${compact(pj.boostedNow)} → ${compact(pj.boostedAfter)}.`
          : `A harvest now collects ${compact(pj.pendingReward)} SEND, which ${BLOCKER[Number(pj.blocker)] ?? "waits"}.`;
        return h(
          `div.pl-restaking-relic${ended ? ".is-ended" : ""}`,
          { "data-id": String(d.positionId), style: { "--glow": String(g) } },
          h("div.pl-restaking-head", h("span.pl-restaking-gem", { "aria-hidden": "true" }, "🔆"), h("b", `Relic #${d.positionId}`), h("span.chip", { "data-tip": "restakingDepositViewsOf: harvests compound into the lock, or are paid to you" }, d.payout ? "🧺 Payout mode" : "🔁 Compounding"), d.autoMaxLock ? h("span.chip.gold", { "data-tip": "Auto-max-lock: every harvest re-extends the lock to 4 years at 4.0x" }, "♾️ Auto-max") : null),
          h(
            "div.pl-restaking-stats",
            stat({ label: "Locked", value: compact(d.amount), unit: "SEND", icon: "🔒", tip: `${fmt(d.amount)} SEND in the lock` }),
            stat({ label: "Boost", value: x(d.boostBps), icon: "✨", kind: "gold", tip: "The lock's boost at the Temple" }),
            stat({ label: "veSEND", value: compact(d.boosted), icon: "🗳️", kind: "ice", tip: "Amount × boost: its weight in the stream and in the bonus spring while the lock runs" }),
            h("div.stat.pl-restaking-wait", { "data-tip": "SEND waiting at the Temple for this relic" }, h("span.stat-label", "Waiting"), waiting, h("small", "SEND")),
          ),
          meter({ label: "Grown by compounding", value: Math.min(100, grown * 10), max: 100, kind: "gold", icon: "🔆", text: `+${grown.toLocaleString("en-US", { maximumFractionDigits: 2 })}%`, tip: `restakingDepositOf: ${fmt(d.compounded)} SEND compounded in, of ${fmt(d.harvested)} harvested (the bar fills at +10%)` }),
          h("p.pl-restaking-plan", { "data-tip": "restakingProjection: what restakingHarvest would do right now" }, "🔮 ", plan),
          rewards([
            d.banked > 0n ? { icon: "🏦", text: `${compact(d.banked)} SEND banked here`, kind: "ice" } : null,
            bonus > 0n ? { icon: "💧", text: `${eth(bonus, 6)} bonus waiting`, kind: "green" } : { icon: "💧", text: "no ETH bonus yet" },
            { icon: "🧾", text: `${compact(d.harvested)} harvested so far` },
          ]),
          h("div.row", ended ? h("span.chip.is-ready", { "data-tip": "The lock has ended: it no longer earns or votes" }, "🔓 Lock ended") : countdown(Number(d.lockEnd), { prefix: "Lock ends in", ready: "🔓 Lock ended", tip: "On the chain's clock; after it the relic stops earning" })),
          h(
            "div.station-actions",
            harvestVerb(d),
            verb(d.payout ? "Compound instead" : "Pay me instead", `restakingSetPayout(#${d.positionId}, ${!d.payout}): ${d.payout ? "from now on harvests pour back into the lock" : "from now on harvests are paid to you, and anything banked is paid out now"}`, () => sendAs("RestakingFacet", "restakingSetPayout", [d.positionId, !d.payout], { label: d.payout ? `Compound relic #${d.positionId}` : `Pay relic #${d.positionId} out` }), { icon: d.payout ? "🔁" : "🧺", kind: "ghost", fn: "RestakingFacet.restakingSetPayout", xp: 10, done: d.payout ? "Compounding again" : "Payout mode on" }),
            verb("Take it back", `restakingWithdraw(#${d.positionId}): the relic comes back to you with its banked SEND and its ETH bonus, and rejoins your veSEND at the Temple. Its unclaimed staking reward travels with it. Always open, even when paused.`, () => sendAs("RestakingFacet", "restakingWithdraw", [d.positionId], { label: `Take relic #${d.positionId} back` }), {
              icon: "🫳",
              kind: "ghost",
              fn: "RestakingFacet.restakingWithdraw",
              xp: 10,
              sound: "cashout",
              done: "Relic taken back",
              after: (r, b) => {
                const e = eventOf(r, "RestakingWithdrawn");
                shake(b.closest(".pl-restaking-relic") ?? b, 5, 260);
                if (e && (e.bankedPaid > 0n || e.bonusPaid > 0n)) floatText(b, `+${compact(e.bankedPaid)} SEND · +${eth(e.bonusPaid, 6)}`, { kind: "gain" });
                chat(DAVE, "Back to the Temple it goes. The altar's here whenever you want it.");
              },
            }),
          ),
        );
      }),
    );
    return h("div.stack", h("small.mute", { "data-tip": "restakingDepositsOf" }, `${ids.length} of your relics rest here (at most 20).`), h("div.pl-restaking-relics", cards));
  });
  return station({
    icon: "🔆",
    title: "Your glowing relics",
    desc: "Every relic you handed in, with the SEND it is waiting for and what a harvest would do to it. A top-up re-rates the whole lock to the time it has left, so the boost can dip as the amount grows.",
    wide: true,
    children: [body],
    actions: [timeVerb(DAY, "Wait a day", undefined, { local: true }), timeVerb(30 * DAY, "Wait a month", undefined, { local: true })],
  });
}

// --- the bonus spring: ETH shared by weight ------------------------------------------------------------------
function spring() {
  const amount = amountInput(NET.testnet ? ethText(1) : "1", "ETH for the spring", "How much ETH to pour into the bonus spring (sent from your wallet with the call)");
  const body = live(async () => {
    const [s, cfg] = await Promise.all([view("RestakingViewFacet", "restakingStats"), view("RestakingViewFacet", "restakingConfig")]);
    const days = s.bonusRate > 0n ? num(s.bonusPot) / (num(s.bonusRate) * 86400) : 0;
    return h(
      "div.stack",
      h(
        "div.pl-restaking-spring",
        { role: "img", "aria-label": `The spring holds ${eth(s.bonusPot)}`, "data-tip": `restakingStats: ${eth(s.bonusPot, 6)} in the pot, ${eth(s.bonusReserved, 6)} emitted and waiting for its relics` },
        h("i", { style: { height: `${Math.min(100, 8 + days * 6)}%` } }),
        h("b", eth(s.bonusPot, 3)),
      ),
      rewards([
        { icon: "💧", text: `${eth(s.bonusRate * 86400n, 4)} a day`, kind: s.bonusPot > 0n && s.totalWeight > 0n ? "green" : "" },
        { icon: "⏳", text: s.bonusPot > 0n ? `lasts ~${days.toLocaleString("en-US", { maximumFractionDigits: 1 })} days` : "dry", kind: s.bonusPot > 0n ? "ice" : "" },
        { icon: "🎁", text: `${eth(s.totalBonusPaid, 4)} paid so far` },
      ]),
      h("small.mute", { "data-tip": "restakingConfig" }, `Funded ${eth(s.totalBonusFunded, 4)} in all. The rate may be at most ${eth(cfg.maxBonusRate * 86400n, 0)} a day; nothing flows while no relic runs, and nothing is promised the pot does not hold. ${compact(s.banked)} SEND waits banked for relics; ${compact(s.totalCompounded)} SEND compounded and ${compact(s.totalPaidOut)} paid out so far.`),
    );
  });
  return station({
    icon: "💧",
    title: "The bonus spring",
    desc: "ETH that anyone pours in and the relics here share by veSEND weight, second by second while their locks run. Each harvest pays a relic its share.",
    children: [body, h("label.field", "ETH to pour in", amount), presets(amount, [0.1, 1, 5].map((n) => (NET.testnet ? [ethText(n), ethText(n)] : [String(n), String(n)])))],
    actions: [
      verb("Pour ETH in", "restakingFundBonus(amount): sends that much ETH from your wallet with the call; it is wrapped to ledger ETH and goes into the spring's pot. Anyone may.", () => {
        const a = wei(amount, "ETH for the spring");
        return sendAs("RestakingFacet", "restakingFundBonus", [a], { value: a, label: "Pour ETH into the bonus spring" });
      }, { icon: "🫗", kind: "gold", fn: "RestakingFacet.restakingFundBonus", xp: 15, sound: "pour", done: "The spring rises", after: (r, b) => (flyTo(b, document.querySelector(".pl-restaking-spring") ?? b, { icon: "💧", count: 8 }), pulse(document.querySelector(".pl-restaking-spring") ?? b)) }),
      verb("Catch the spring up", "restakingCatchUp(128): walks up to 128 lock ends of a long backlog, so the next harvest fits in a block. Anyone may; nothing depends on it.", () => sendAs("RestakingFacet", "restakingCatchUp", [128n], { label: "Catch the bonus spring up" }), { icon: "🧮", kind: "ghost", fn: "RestakingFacet.restakingCatchUp", xp: 5, done: "Spring caught up" }),
    ],
  });
}

// --- the pilgrims: the cast tend relics too ----------------------------------------------------------------
function pilgrims() {
  const list = live(async () => {
    const n = Number(await view("RestakingViewFacet", "restakingCount"));
    const shown = await Promise.all(Array.from({ length: Math.min(n, 10) }, (_, i) => view("RestakingViewFacet", "restakingAt", [BigInt(i)])));
    const powers = await Promise.all(CAST.map((_, i) => view("RestakingViewFacet", "restakingPowerOf", [C.accounts[i]])));
    return h(
      "div.stack",
      h(
        "div.pl-restaking-faces",
        CAST.map((c, i) => h(`span.pl-restaking-face${powers[i].power > 0n ? ".on" : ""}`, { "data-tip": `${c.name()}: ${fmt(powers[i].power)} veSEND held in the shrine (restakingPowerOf)` }, h("span", { "aria-hidden": "true" }, c.emoji), h("small", powers[i].power > 0n ? compact(powers[i].power) : "—"))),
      ),
      shown.length
        ? h("div.pl-restaking-roll", shown.map((d) => h("div.pl-restaking-pil", { style: { "--glow": String(glowOf(d)) }, "data-tip": `restakingAt: relic #${d.positionId}, ${fmt(d.amount)} SEND, ${d.payout ? "paid out" : "compounding"}` }, h("span", { "aria-hidden": "true" }, "🔆"), h("b", whoName(d.holder)), h("small.mute", `#${d.positionId} · ${compact(d.amount)} SEND`))))
        : h("p.dim", "The altar is empty."),
      n > 10 ? h("small.mute", `…and ${n - 10} more.`) : null,
    );
  });
  const daveDeposit = async () => {
    const from = C.accounts[DAVE];
    let running = runningOf(await relicsOf(from));
    if (!running.length) {
      await castLock(DAVE, castSend(20_000_000n, 2_000_000n), 4 * YEAR);
      running = runningOf(await relicsOf(from));
    }
    if (!running.length) throw refuse("Diamond Dave has no running relic to hand in.");
    return sendAs("RestakingFacet", "restakingDeposit", [running[0].id], { from, label: `${cname(DAVE)} hands relic #${running[0].id} to the shrine` });
  };
  const bar = live(async () => {
    const [daveHere, all] = await Promise.all([mine(C.accounts[DAVE]), view("RestakingViewFacet", "restakingCount")]);
    const target = all > 0n ? await view("RestakingViewFacet", "restakingAt", [0n]) : null;
    return h(
      "div.station-actions",
      verb("Dave hands in a relic", `Diamond Dave calls restakingDeposit with his running relic (locking ${fmt(castSend(20_000_000n, 2_000_000n))} SEND for 4 years first if he has none)`, daveDeposit, { icon: "💎", kind: "ghost", fn: "RestakingFacet.restakingDeposit", xp: 10, sound: "beam", done: "Dave's relic rests here", after: () => chat(DAVE, "Four years, compounding. I'll be glowing like a lighthouse.") }),
      daveHere.length
        ? verb("Dave harvests", `Diamond Dave calls restakingHarvest on his relic #${daveHere[0].positionId}`, () => sendAs("RestakingFacet", "restakingHarvest", [daveHere[0].positionId], { from: C.accounts[DAVE], label: `${cname(DAVE)} harvests at the shrine` }), { icon: "🔆", kind: "ghost", fn: "RestakingFacet.restakingHarvest", xp: 10, sound: "powerup", done: "Dave compounded", after: () => chat(DAVE, "Back in the lock. Diamond hands, compounding hands.") })
        : null,
      verb("Farmer feeds the spring", `Farmer Send calls restakingFundBonus with ${eth(FARMER_ETH(), 4)} from his own wallet`, () => sendAs("RestakingFacet", "restakingFundBonus", [FARMER_ETH()], { from: C.accounts[FARMER], value: FARMER_ETH(), label: `${cname(FARMER)} feeds the bonus spring` }), { icon: "🧑‍🌾", kind: "ghost", fn: "RestakingFacet.restakingFundBonus", xp: 10, sound: "pour", done: "The Farmer fed the spring", after: () => chat(FARMER, "Good harvest at the Fields. A little ETH for the shrine.") }),
      target && !isMe(target.holder) && target.holder.toLowerCase() !== C.accounts[RUGGER].toLowerCase()
        ? verb("Rugger grabs a relic", `Rugger calls restakingWithdraw on relic #${target.positionId}, which is not his: the shrine only ever hands a relic back to whoever handed it in (RestakingNotHolder)`, () => sendAs("RestakingFacet", "restakingWithdraw", [target.positionId], { from: C.accounts[RUGGER], label: `${cname(RUGGER)} tries to grab relic #${target.positionId}` }), { icon: "🦹", kind: "danger", fn: "RestakingFacet.restakingWithdraw", xp: 10, expectRevert: true, revertText: "The shrine keeps the relic", done: "Rugger was refused", after: () => chat(RUGGER, "It won't budge! Whose shrine is this?") })
        : null,
      verb("Merlina locks a month", `Merlina calls stakeLock at the Temple for ${fmt(castSend(5_000_000n, 500_000n))} SEND for 30 days, a relic she may hand in next`, () => castLock(MERLINA, castSend(5_000_000n, 500_000n), 30 * DAY), { icon: "🧙", kind: "ghost", fn: "StakingFacet.stakeLock", xp: 5, done: "Merlina forged a relic" }),
    );
  });
  return station({
    icon: "👥",
    title: "The pilgrims",
    desc: "The cast keep relics here too. Their weight shares the same bonus spring as yours, and the shrine reports each one's veSEND while it rests here.",
    children: [list, bar],
  });
}

// --- the keeper's lectern (owner) -------------------------------------------------------------------------
function lectern() {
  const rate = amountInput(NET.testnet ? "0.00000001" : "0.00001", "ETH per second", "The bonus spring's rate in ETH per second (at most 0.01)");
  const info = live(async () => {
    const [cfg, s] = await Promise.all([view("RestakingViewFacet", "restakingConfig"), view("RestakingViewFacet", "restakingStats")]);
    return h("small.mute", { "data-tip": "restakingConfig / restakingStats" }, `Rate now ${eth(s.bonusRate, 8)}/s (default ${eth(cfg.defaultBonusRate, 8)}/s, at most ${eth(cfg.maxBonusRate, 4)}/s). Each holder keeps at most ${cfg.maxDepositsPerHolder} relics here; top-ups need at least ${fmt(cfg.minCompound)} SEND. Escrow: ${whoName(cfg.escrow)}.`);
  });
  return station({
    icon: "📜",
    title: "The keeper's lectern",
    desc: "The diamond's owner sets how fast the spring flows and returns what reached the shrine's escrow outside its books: ETH, SEND, or a relic sent there instead of handed in (it goes back into a holder's veSEND).",
    tags: [{ text: "👑 Owner only", kind: "gold", tip: "Anyone else is refused (NotContractOwner)" }],
    children: [info, h("label.field", "Spring rate (ETH/s)", rate)],
    actions: [
      verb("Set the spring's rate", "restakingSetBonusRate(rate): the stream up to now is paid at the old rate, the rest at the new one (at most 0.01 ETH/s). Only the diamond's owner may.", () => sendAs("RestakingFacet", "restakingSetBonusRate", [wei(rate, "Rate")], { label: "Set the bonus spring's rate" }), { icon: "🎚️", kind: "ghost", fn: "RestakingFacet.restakingSetBonusRate", xp: 10, done: "Rate set" }),
      verb("Drop 1 SEND in", "A plain ledger transfer (LedgerFacet.transfer) of 1 SEND straight into the shrine's escrow: no book counts it, so the sweep beside this can return it", async () => {
        await ensureSend(E18);
        return sendAs("LedgerFacet", "transfer", [(await view("RestakingViewFacet", "restakingConfig")).escrow, TOKEN.SEND, E18], { label: "Drop SEND into the shrine's escrow" });
      }, { icon: "🌊", kind: "ghost", xp: 5, done: "SEND dropped in" }),
      verb("Sweep stray SEND", "restakingSweepStranded(SEND, you): returns SEND in the escrow beyond what is banked for relics. Only the diamond's owner may.", () => sendAs("RestakingFacet", "restakingSweepStranded", [TOKEN.SEND, me()], { label: "Sweep stray SEND from the shrine" }), { icon: "🧹", kind: "ghost", fn: "RestakingFacet.restakingSweepStranded", xp: 10, sound: "coins", done: "Strays swept" }),
      verb("Sweep stray ETH", "restakingSweepStranded(ETH, you): returns ETH in the escrow beyond the spring's pot and what it owes. Only the diamond's owner may.", () => sendAs("RestakingFacet", "restakingSweepStranded", [TOKEN.ETH, me()], { label: "Sweep stray ETH from the shrine" }), { icon: "🧹", kind: "ghost", fn: "RestakingFacet.restakingSweepStranded", xp: 10, sound: "coins", done: "Strays swept" }),
    ],
  });
}
