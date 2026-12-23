// The Town Hall: every week veSEND holders decide how the farms share the next
// week's SEND. Paper Hands runs the count (nervously).
//   The epoch clock    the 7-day epoch, its phases and countdowns, quorum, the time machine
//   The ballot box     split your power over the fields: vote openly (gaugeVote), or seal
//                      a secret vote (gaugeCommit) and reveal it in the last 24 h
//                      (gaugeReveal); withdraw a seal (gaugeCancelCommit). Salts are kept
//                      in your save (P.farms.commits), as the Workbench keeps them.
//   The tally          a vote bar per field: this epoch, revealed, yours, last epoch
//   The townsfolk      the cast vote openly, or seal and reveal their own
//   The archives       the rules, the epoch maths and each relic's voting record
import { C, NET } from "../../chain.js";
import { CAST, me, sendAs, view } from "../../game.js";
import { P, save } from "../../state.js";
import { clear, h } from "../../ui.js";
import { live, refuse, now } from "../../screens/kit.js";
import { burst, flash, floatText, pulse, reveal } from "../../engine/juice.js";
import { castPicker, countdown, grid, meter, rewards, say, stat, station, useCss, verb } from "../../engine/ui-game.js";
import { HOUR, castPowerRow, cname, compact, durLabel, fmt, goVerb, hopVerb, pct, phoneTidy, playerIndex, rallyVerb, relicsOf, runningOf, timeVerb } from "./staking.js";
import { randomHex32 as salt } from "../../helpers.js";

const FIELD_NAMES = ["", "North Field", "River Bend", "Hilltop Acre", "Old Orchard", "Windmill Patch", "Pumpkin Row", "Back Forty", "Sunflower Strip"];
const fieldName = (id) => `${FIELD_NAMES[Number(id)] ?? "Field"} (#${id})`;
const HOST = 3;
const ZERO32 = "0x" + "0".repeat(64);
const commits = () => ((P.farms ??= {}).commits ??= {});
const commitKey = (addr, epoch) => `${addr.toLowerCase()}:${epoch}`;
const phaseOf = (e, t) => (t < Number(e.commitClosesAt) ? "vote" : t < Number(e.revealOpensAt) ? "closed" : t <= Number(e.revealClosesAt) ? "reveal" : "ending");
const PHASE = {
  vote: { icon: "📝", text: "Voting open", tip: "Open votes and sealed votes are taken until 5 minutes before reveals open" },
  closed: { icon: "⏸", text: "Ballots closed", tip: "Five quiet minutes before the reveal window" },
  reveal: { icon: "🔓", text: "Reveals open", tip: "Sealed votes are opened in the epoch's last 24 hours (and a 5-minute grace after)" },
  ending: { icon: "⌛", text: "Epoch ending", tip: "The epoch is over; the next one begins" },
};

export default {
  hostWho: HOST,
  host: async () => {
    const [e, t] = await Promise.all([view("GaugeViewFacet", "gaugeCurrent"), now()]).catch(() => [null, 0]);
    if (!e) return "Welcome to the Town Hall.";
    const ph = phaseOf(e, t);
    if (ph === "reveal") return "R-reveals are open! If you sealed a vote, open it now, or it never counts. And no bribes for you.";
    return `Epoch ${e.epoch}. Your veSEND decides how next week's SEND is split between the fields. I'd vote early, personally. I always panic at the last minute.`;
  },
  intro: [
    { who: HOST, text: "Paper Hands, town clerk. Um. Welcome to the Town Hall." },
    { who: HOST, text: "Every 7 days veSEND holders split their power over the fields, at most half on any one. Next week's farm stream follows the result, if 3 voters and 5% of all veSEND took part." },
    { act: "point", text: "Vote openly and it counts at once. Or seal your vote in a hash, and reveal it in the last 24 hours: only revealed votes earn the Bribe Tavern's bribes." },
  ],

  async ready() {
    const [e, t, power, gs] = await Promise.all([view("GaugeViewFacet", "gaugeCurrent"), now(), view("GaugeViewFacet", "gaugeVotingPowerOf", [me()]), view("GaugeViewFacet", "gaugeList")]);
    const [mine, sealed] = await Promise.all([view("GaugeViewFacet", "gaugeVoteOf", [me(), e.epoch]), view("GaugeViewFacet", "gaugeCommitOf", [me(), e.epoch])]);
    const ph = phaseOf(e, t);
    // only what can be done right now: a saved seal in the reveal window, or a vote that can be cast
    if (sealed.commitment !== ZERO32 && ph === "reveal" && commits()[commitKey(me(), e.epoch)]) return { count: 1, text: "Reveals are open: open your sealed vote at the Town Hall" };
    const open = [...gs].filter((g) => g.active).length;
    if (ph === "vote" && open >= 2 && power > 0n && !mine.voted && sealed.commitment === ZERO32) return { count: 1, text: `Your ${compact(power)} veSEND can vote at the Town Hall this epoch` };
    return null;
  },

  play(root) {
    useCss("css/play/staking.css"); // the cast's power row
    useCss("css/play/gauge.css");
    const st = { pos: 0n, w: new Map() };
    root.append(grid(ballot(st), clock(), tally(), townsfolk(), archives()));
    phoneTidy(root);
  },
};

// --- the epoch clock --------------------------------------------------------------------------------
function clock() {
  const body = live(async () => {
    const [e, t, cfg] = await Promise.all([view("GaugeViewFacet", "gaugeCurrent"), now(), view("GaugeViewFacet", "gaugeConfig")]);
    const last = e.epoch > 0n ? await view("GaugeViewFacet", "gaugeEpoch", [e.epoch - 1n]) : null;
    const ph = phaseOf(e, t);
    const end = Number(e.start) + Number(cfg.epochDuration);
    const done = Math.max(0, Math.min(1, (t - Number(e.start)) / Number(cfg.epochDuration)));
    const need = (e.snapshotPower * cfg.minTotalVoteWeightBps) / 10000n;
    return h(
      "div.stack",
      h(
        "div.pl-gauge-clock",
        h("div.pl-gauge-dial", { style: { "--done": `${done * 360}deg`, "--rev": `${(1 - Number(cfg.revealWindow) / Number(cfg.epochDuration)) * 360}deg` }, "aria-hidden": "true" }, h("div.pl-gauge-dial-face", h("b.display", `${e.epoch}`), h("small", "epoch"))),
        h(
          "div.stack.pl-gauge-times",
          h(`span.chip.pl-gauge-phase.ph-${ph}`, { "data-tip": PHASE[ph].tip }, `${PHASE[ph].icon} ${PHASE[ph].text}`),
          ph === "vote" ? countdown(Number(e.commitClosesAt), { prefix: "Ballots close in", ready: "Ballots closed", tip: "gaugeCurrent.commitClosesAt", onReady: () => floatText(body, "Ballots closed", { kind: "info" }) }) : null,
          ph === "vote" || ph === "closed" ? countdown(Number(e.revealOpensAt), { prefix: "Reveals open in", ready: "Reveals open!", tip: "gaugeCurrent.revealOpensAt", onReady: () => (floatText(body, "Reveals are open!", { kind: "crit", big: true }), burst(body, { kind: "stars", count: 24 })) }) : null,
          ph === "reveal" ? countdown(Number(e.revealClosesAt), { prefix: "Reveals close in", ready: "Reveals closed", tip: "gaugeCurrent.revealClosesAt" }) : null,
          countdown(end, { prefix: "Next epoch in", ready: "A new epoch!", tip: "The epoch's end: its tally then steers the farms for the next 7 days", onReady: () => burst(body, { kind: "confetti", count: 30 }) }),
        ),
      ),
      meter({ label: "Voters · veSEND", value: Number(e.totalWeight / 10n ** 15n), max: Number((need || 1n) / 10n ** 15n), kind: e.quorumMet ? "green" : "gold", icon: "🗳️", text: `${e.distinctVoters} · ${compact(e.totalWeight)}/${compact(need)}`, tip: `Quorum: ${cfg.minVoters} voters and ${pct(cfg.minTotalVoteWeightBps)} of the ${compact(e.snapshotPower)} veSEND snapshot` }),
      h(
        "div.row",
        e.quorumMet ? h("span.chip.green", { "data-tip": "This epoch's result will steer the farms next epoch" }, "✅ Quorum met") : h("span.chip.gold", { "data-tip": `Needs ${cfg.minVoters} voters and ${pct(cfg.minTotalVoteWeightBps)} of veSEND` }, "⏳ No quorum yet"),
      ),
      last ? h("small.dim", { "data-tip": "gaugeEpoch(epoch − 1)" }, last.quorumMet ? `Epoch ${last.epoch} met quorum, so the farms follow its vote now.` : `Epoch ${last.epoch} missed quorum, so the farms use the owner's allocation now.`) : null,
    );
  });
  return station({
    icon: "🕰️",
    title: "The epoch clock",
    desc: "Epochs run 7 days. Ballots are open until the last day; then sealed votes are revealed. The final tally steers the farms through the following epoch.",
    children: [body],
    actions: [
      hopVerb("To the reveals", "Time machine: jumps to the moment the reveal window opens", async () => Number((await view("GaugeViewFacet", "gaugeCurrent")).revealOpensAt), { pad: 5, done: "Reveals are open" }),
      hopVerb("To the next epoch", "Time machine: jumps just past this epoch's end and its 5-minute reveal grace", async () => {
        const [e, cfg] = await Promise.all([view("GaugeViewFacet", "gaugeCurrent"), view("GaugeViewFacet", "gaugeConfig")]);
        return Number(e.start) + Number(cfg.epochDuration) + Number(cfg.revealGrace);
      }, { pad: 5, done: "A new epoch" }),
      timeVerb(HOUR, "+1 hour"),
    ],
  });
}

// --- the ballot box -------------------------------------------------------------------------------------
function ballot(st) {
  const posRow = h("div.pl-gauge-relics", { role: "radiogroup", "aria-label": "Vote with relic" });
  const sliders = h("div.pl-gauge-sliders");
  const sum = h("b.pl-gauge-sum");
  const box = h("div.pl-gauge-box", { "aria-hidden": "true" }, h("span.pl-gauge-slot"), h("span.pl-gauge-box-face", "🗳️"));
  const drawSum = () => {
    const total = [...st.w.values()].reduce((a, v) => a + v, 0);
    const bad = total !== 100 || [...st.w.values()].some((v) => v > 50);
    sum.textContent = `${total}%`;
    sum.classList.toggle("bad", bad);
  };
  let lastIds = "";
  const status = live(async () => {
    const [gs, ps, e, t, power, live_] = await Promise.all([view("GaugeViewFacet", "gaugeList"), relicsOf(), view("GaugeViewFacet", "gaugeCurrent"), now(), view("GaugeViewFacet", "gaugeVotingPowerOf", [me()]), view("StakingViewFacet", "stakeVotingPower", [me()])]);
    const run = runningOf(ps);
    if (!run.some((p) => p.id === st.pos)) st.pos = run[0]?.id ?? 0n;
    clear(
      posRow,
      run.length
        ? run.map((p) => h("button.pl-gauge-relic", { type: "button", role: "radio", "aria-checked": String(p.id === st.pos), "data-tip": `Relic #${p.id} proves your lock: ${fmt(p.votingPower)} veSEND (the vote counts your whole address's power)`, onclick: () => ((st.pos = p.id), status.redraw()) }, h("span", "🔮"), h("b", `#${p.id}`), h("small", compact(p.votingPower))))
        : h("p.dim", "You need a running lock to vote. Lay SEND on the altar at the Staking Temple."),
    );
    const act = [...gs].filter((g) => g.active);
    const ids = act.map((g) => String(g.id)).join(",");
    if (ids !== lastIds) {
      lastIds = ids;
      st.w.clear();
      act.forEach((g, i) => st.w.set(String(g.id), i < 2 ? 50 : 0));
      if (act.length === 1) st.w.set(String(act[0].id), 50);
      clear(
        sliders,
        act.length
          ? act.map((g) => {
              const out = h("b.pl-gauge-pctv", `${st.w.get(String(g.id))}%`);
              const r = h("input", { type: "range", min: 0, max: 50, step: 5, value: String(st.w.get(String(g.id))), "aria-label": `${fieldName(g.id)} share`, "data-tip": `Your vote's share for ${fieldName(g.id)}: 0 to 50%` });
              r.addEventListener("input", () => {
                st.w.set(String(g.id), Number(r.value));
                out.textContent = `${r.value}%`;
                drawSum();
              });
              return h("label.pl-gauge-slider", h("span", `⛳ ${fieldName(g.id)}`), r, out);
            })
          : h("p.dim", "No fields to vote on: the owner breaks ground at The Fields."),
        act.length === 1 ? h("p.pl-gauge-need", "A vote splits your power over at least two fields (at most 50% on one, 100% in all), so one field can't take a vote yet. A second field is broken at The Fields.") : null,
      );
      drawSum();
    }
    const [mine, sealed] = await Promise.all([view("GaugeViewFacet", "gaugeVoteOf", [me(), e.epoch]), view("GaugeViewFacet", "gaugeCommitOf", [me(), e.epoch])]);
    const ph = phaseOf(e, t);
    return h(
      "div.stack",
      h(
        "div.pl-gauge-me",
        stat({ label: "Your power this epoch", value: compact(power), icon: "🗳️", kind: power ? "ice" : "", tip: "gaugeVotingPowerOf: the smaller of your veSEND one second before this epoch began and your veSEND now" }),
        stat({ label: "Phase", value: PHASE[ph].text, icon: PHASE[ph].icon, kind: ph === "reveal" ? "gold" : "", tip: PHASE[ph].tip }),
      ),
      mine.voted
        ? h("div.msg.win", h("h4", mine.revealed ? "Your sealed vote is open and counted" : "You voted openly"), `${fmt(mine.power)} veSEND: ${[...mine.gauges].map((g, i) => `${fieldName(g)} ${compact(mine.powers[i])}`).join(", ")}. ${mine.revealed ? "Revealed votes earn bribes at the Tavern." : "Open votes steer the farms but earn no bribes."}`)
        : sealed.commitment !== ZERO32
          ? h("div.msg.warn", h("h4", "🔏 Your vote is sealed"), `With relic #${sealed.positionId}. ${ph === "reveal" ? "Reveals are open: open it now." : "Come back when reveals open, or it never counts."}`)
          : power === 0n && live_ > 0n
            ? h("div.msg.warn", h("h4", "Your locks vote from next epoch"), "Gauge power is the smaller of your veSEND one second before this epoch began and now. Locks opened during this epoch count from the next one.")
            : null,
    );
  });
  const ballotNow = () => {
    const gauges = [];
    const weights = [];
    for (const [id, v] of st.w) {
      if (v > 0) {
        gauges.push(BigInt(id));
        weights.push(BigInt(v * 100));
      }
    }
    if (!st.pos) throw refuse("You need a running lock to vote: lock SEND at the Staking Temple.");
    if (st.w.size < 2) throw refuse("A vote needs at least two open fields (at most 50% on one). Break a second field at The Fields.");
    const total = weights.reduce((a, v) => a + v, 0n);
    if (total !== 10000n) throw refuse(`Your shares add up to ${Number(total) / 100}%, not 100%.`);
    return { gauges, weights };
  };
  const slotIn = () => {
    box.classList.remove("drop");
    void box.offsetWidth;
    box.classList.add("drop");
  };
  const voteVerb = () =>
    verb("Cast your vote", "gaugeVote(positionId, gauges, weights): your address's power, split as above, counted at once. Open votes earn no bribes.", async () => {
      const b = ballotNow();
      const epoch = await view("GaugeViewFacet", "gaugeCurrentEpoch");
      // The contract takes an open vote over a sealed one, and the seal can then never be revealed: say so first.
      if ((await view("GaugeViewFacet", "gaugeCommitOf", [me(), epoch])).commitment !== ZERO32) throw refuse("You sealed a vote this epoch. Reveal it when reveals open, or withdraw the seal first: an open vote now would strand it.");
      return sendAs("GaugeFacet", "gaugeVote", [st.pos, b.gauges, b.weights], { label: "Vote at the Town Hall" });
    }, {
      icon: "🗳️", big: true, step: "f-vote", fn: "GaugeFacet.gaugeVote", xp: 40, quest: "vote", sound: "stamp", done: "Vote counted",
      after: (r) => {
        slotIn();
        const e = r?.logs?.find((l) => l.name === "GaugeVoted")?.args;
        burst(box, { kind: "confetti", count: 24 });
        if (e) floatText(box, `+${compact(e.power)} veSEND`, { kind: "gain", big: true });
      },
    });
  const sealVerb = () =>
    verb("Seal a secret vote", "gaugeCommit(positionId, commitment): posts only a hash of this split (gaugeComputeCommitment). Your salt is kept in your save; reveal it when reveals open, to count and to earn bribes.", async () => {
      const b = ballotNow();
      const epoch = await view("GaugeViewFacet", "gaugeCurrentEpoch");
      const s = salt();
      const commitment = await view("GaugeViewFacet", "gaugeComputeCommitment", [me(), st.pos, b.gauges, b.weights, s, epoch]);
      const r = await sendAs("GaugeFacet", "gaugeCommit", [st.pos, commitment], { label: "Seal a vote at the Town Hall" });
      commits()[commitKey(me(), epoch)] = { pos: String(st.pos), gauges: b.gauges.map(String), weights: b.weights.map(String), salt: s };
      save();
      return r;
    }, { icon: "🔏", kind: "ghost", fn: "GaugeFacet.gaugeCommit", xp: 30, sound: "block", done: "Vote sealed", after: () => (slotIn(), pulse(box)) });
  const revealVerb = () =>
    verb("Reveal your vote", "gaugeReveal(positionId, gauges, weights, salt): opens your sealed vote from your save so it counts (and earns bribes). Only in the reveal window.", async () => {
      const epoch = await view("GaugeViewFacet", "gaugeCurrentEpoch");
      const c = commits()[commitKey(me(), epoch)] ?? commits()[commitKey(me(), epoch - 1n)];
      if (!c) throw refuse("No sealed vote of yours is saved for this epoch. Seal one first.");
      return sendAs("GaugeFacet", "gaugeReveal", [BigInt(c.pos), c.gauges.map(BigInt), c.weights.map(BigInt), c.salt], { label: "Reveal a sealed vote" });
    }, {
      icon: "🔓", big: true, kind: "gold", step: "f-vote", fn: "GaugeFacet.gaugeReveal", xp: 40, quest: "vote", sound: "reveal", done: "Vote revealed",
      after: async (r) => {
        const e = r?.logs?.find((l) => l.name === "GaugeVoteRevealed")?.args;
        flash("rgba(255,179,64,.3)", 380);
        if (e) await reveal({ title: "Your vote is open", subtitle: [...e.gauges].map((g, i) => `${fieldName(g)} ${Number(e.weights[i]) / 100}%`).join(" · "), icon: "📜", rarity: "epic", note: `${fmt(e.power)} veSEND counted in epoch ${e.epoch}. It can claim bribes on those fields once the epoch is over.` });
      },
    });
  const withdrawVerb = () => verb("Withdraw the seal", "gaugeCancelCommit(epoch): takes your sealed vote back so you can vote again, until 10 minutes before reveals open", async () => sendAs("GaugeFacet", "gaugeCancelCommit", [await view("GaugeViewFacet", "gaugeCurrentEpoch")], { label: "Withdraw a sealed vote" }), { icon: "✖", kind: "ghost", fn: "GaugeFacet.gaugeCancelCommit", xp: 10, done: "Seal withdrawn" });
  // on the testnet the next epoch is real days away: the wait shows as a countdown, with the next thing worth doing beside it
  const nextEpoch = (label, tip) => [
    hopVerb(label, `Time machine: ${tip}`, async () => {
      const [e, cfg] = await Promise.all([view("GaugeViewFacet", "gaugeCurrent"), view("GaugeViewFacet", "gaugeConfig")]);
      return Number(e.start) + Number(cfg.epochDuration) + Number(cfg.revealGrace);
    }, { pad: 5, big: true, kind: "gold", step: "f-vote", done: "A new epoch", wait: "The next epoch's ballot opens in", tip: `Epochs are 7 real days on the testnet: ${tip}. Come back when this runs out.` }),
    NET.timeMachine ? null : goVerb("Bribe a field →", "Walks to the Bribe Tavern: put SEND or ETH on a field for the voters of the open epoch, or claim what your revealed votes earned", "bribe", { big: false, kind: "ghost" }),
  ];
  // The ballot box's verbs, chosen from the chain so the glowing one can always succeed now.
  const row = live(async () => {
    const [gs, e, t, power, ps] = await Promise.all([view("GaugeViewFacet", "gaugeList"), view("GaugeViewFacet", "gaugeCurrent"), now(), view("GaugeViewFacet", "gaugeVotingPowerOf", [me()]), relicsOf()]);
    const open = [...gs].filter((g) => g.active).length;
    if (open < 2) return goVerb(open ? "Break a second field" : "Break ground at The Fields", `A vote splits your power over at least two fields, at most 50% on one; ${open ? "there is only one" : "there are none"}. The owner breaks ground (farmAdd) at The Fields.`, "farm", { step: "f-vote" });
    if (!runningOf(ps).length) return goVerb("Lock SEND at the Temple", "Votes need a running lock (a relic). Lay SEND on the altar at the Staking Temple.", "staking", { step: "f-vote" });
    const [mine, sealed] = await Promise.all([view("GaugeViewFacet", "gaugeVoteOf", [me(), e.epoch]), view("GaugeViewFacet", "gaugeCommitOf", [me(), e.epoch])]);
    const ph = phaseOf(e, t);
    if (sealed.commitment !== ZERO32) {
      if (!commits()[commitKey(me(), e.epoch)]) return nextEpoch("To the next epoch", "this seal's salt isn't in this save, so it can't be revealed here; jump to the next epoch's ballot");
      if (ph === "reveal") return revealVerb();
      return [
        hopVerb("Skip to the reveals", "Time machine: jumps to the moment the reveal window opens, when your sealed vote can be opened", async () => Number((await view("GaugeViewFacet", "gaugeCurrent")).revealOpensAt), { pad: 5, big: true, kind: "gold", step: "f-vote", done: "Reveals are open", wait: "Your seal can be revealed in", tip: "Sealed votes open in the epoch's last 24 hours (gaugeCurrent.revealOpensAt). Come back then and reveal it, or it never counts." }),
        t + 600 < Number(e.revealOpensAt) ? withdrawVerb() : null,
      ];
    }
    if (mine.voted) return nextEpoch("To the next epoch", "you have voted this epoch; jump to the next one's ballot");
    if (power === 0n) return nextEpoch("To the next epoch", "your lock is newer than this epoch, so it votes from the next one");
    if (ph === "vote") return [voteVerb(), sealVerb()];
    return nextEpoch("To the next epoch", "ballots for this epoch are closed; jump to the next one");
  }, "div.pl-staking-lead");
  return station({
    icon: "🗳️",
    title: "The ballot box",
    desc: "Split your veSEND over the fields, at most 50% on one. Vote openly and it counts at once, or seal it now and reveal it in the last 24 hours to earn bribes.",
    glow: true,
    wide: true,
    children: [h("div.pl-gauge-ballot", box, h("div.stack", h("small.pl-gauge-k", "Vote with relic"), posRow, h("div.row.between", h("small.pl-gauge-k", "Your split"), h("span.dim", "Total ", sum)), sliders)), status],
    actions: [row],
  });
}

// --- the tally: a vote bar per field -------------------------------------------------------------------
function tally() {
  const body = live(async () => {
    const [list, e] = await Promise.all([view("GaugeViewFacet", "gaugeList"), view("GaugeViewFacet", "gaugeCurrentEpoch")]);
    if (!list.length) return h("p.dim", "No fields, no gauges. The owner breaks ground at The Fields.");
    const rows = await Promise.all(
      [...list].map(async (g) => {
        const [mine, revealed, lastRel] = await Promise.all([view("GaugeViewFacet", "gaugeVotesOf", [me(), e, g.id]), view("GaugeViewFacet", "gaugeRevealedWeightAt", [g.id, e]), e > 0n ? view("GaugeViewFacet", "gaugeRelativeWeightAt", [g.id, e - 1n]) : 0n]);
        return h(
          `div.pl-gauge-row${g.active ? "" : ".closed"}`,
          h("div.row.between", h("b", `⛳ ${fieldName(g.id)}`), h("span.pl-gauge-big.display", pct(g.relativeWeightBps))),
          h("div.pl-gauge-bar", { "data-tip": `${pct(g.relativeWeightBps)} of this epoch's votes (capped at 50%)` }, h("i", { style: { width: `${Number(g.relativeWeightBps) / 100}%` } }), mine ? h("em", { style: { width: `${Math.min(100, Number((mine * 10000n) / (g.weight || 1n)) / 100) * (Number(g.relativeWeightBps) / 10000)}%` } }) : null),
          h("small.dim", `${compact(g.weight)} veSEND, ${compact(revealed)} of it revealed · yours ${compact(mine)} · last epoch ${pct(lastRel)}`),
        );
      }),
    );
    return h("div.stack", rows);
  });
  return station({ icon: "📊", title: "The tally", desc: "This epoch's vote, field by field. Your own votes glow inside each bar. Next epoch, the farms split the stream like this.", children: [body] });
}

// --- the townsfolk: the cast vote ------------------------------------------------------------------------
function townsfolk() {
  let who = playerIndex() === HOST ? 4 : HOST;
  const firstTwo = async () => [...(await view("GaugeViewFacet", "gaugeList"))].filter((g) => g.active).slice(0, 2).map((g) => g.id);
  const theirRelic = async (i) => {
    const r = runningOf(await relicsOf(C.accounts[i]));
    if (!r.length) throw refuse(`${CAST[i].name()} has no running lock. Rally the cast at the Staking Temple (or here).`);
    return r[0].id;
  };
  const split = async () => {
    const gs = await firstTwo();
    if (gs.length < 2) throw refuse("A vote needs at least two open fields (at most 50% on one).");
    return { gs, ws: [5000n, 5000n] };
  };
  // What the picked townsperson says comes from their own record on the chain.
  const line = live(async () => {
    const a = C.accounts[who];
    const [e, rs, p] = await Promise.all([view("GaugeViewFacet", "gaugeCurrentEpoch"), relicsOf(a), view("GaugeViewFacet", "gaugeVotingPowerOf", [a])]);
    const [v, c] = await Promise.all([view("GaugeViewFacet", "gaugeVoteOf", [a, e]), view("GaugeViewFacet", "gaugeCommitOf", [a, e])]);
    const text = v.voted
      ? v.revealed
        ? `I revealed my vote this epoch: ${compact(v.power)} veSEND, and it counted. Bribes, here I come.`
        : `I voted openly this epoch with ${compact(v.power)} veSEND. No bribes for me, but no salt to lose either.`
      : c.commitment !== ZERO32
        ? "My vote is sealed. Now I just have to reveal it in the last 24 hours. Remind me?"
        : !runningOf(rs).length
          ? "I haven't got a lock right now, so I can't vote. Rally me and I'll lock some SEND."
          : p === 0n
            ? "My lock is newer than this epoch, so I vote from the next one."
            : `I haven't voted yet this epoch. ${compact(p)} veSEND, waiting for a nudge.`;
    return say(who, text);
  });
  return station({
    icon: "🧑‍🤝‍🧑",
    title: "The townsfolk",
    desc: "The cast vote with their own relics: 50/50 between the first two fields. Their power counts from the epoch after they lock.",
    children: [line, castPowerRow(), castPicker({ value: who, skip: [playerIndex()], onPick: (i) => ((who = i), line.redraw()), label: "Voter" })],
    actions: [
      verb("They vote", "gaugeVote, sent by the character you picked with their first running relic", async () => {
        const [pos, { gs, ws }] = await Promise.all([theirRelic(who), split()]);
        return sendAs("GaugeFacet", "gaugeVote", [pos, gs, ws], { from: C.accounts[who], label: `${cname(who)} votes at the Town Hall` });
      }, { icon: "🙋", fn: "GaugeFacet.gaugeVote", xp: 10, sound: "stamp", done: "A townsperson voted", fx: "confetti", fxCount: 14 }),
      verb("They seal", "gaugeCommit, sent by the character you picked; their salt is kept in your save so they can reveal later", async () => {
        const [pos, { gs, ws }, epoch] = await Promise.all([theirRelic(who), split(), view("GaugeViewFacet", "gaugeCurrentEpoch")]);
        const s = salt();
        const from = C.accounts[who];
        const commitment = await view("GaugeViewFacet", "gaugeComputeCommitment", [from, pos, gs, ws, s, epoch]);
        const r = await sendAs("GaugeFacet", "gaugeCommit", [pos, commitment], { from, label: `${cname(who)} seals a vote` });
        commits()[commitKey(from, epoch)] = { pos: String(pos), gauges: gs.map(String), weights: ws.map(String), salt: s };
        save();
        return r;
      }, { icon: "🔏", kind: "ghost", fn: "GaugeFacet.gaugeCommit", xp: 10, sound: "block", done: "A townsperson sealed a vote" }),
      verb("They reveal", "gaugeReveal, sent by the character you picked, from the salt kept in your save", async () => {
        const from = C.accounts[who];
        const epoch = await view("GaugeViewFacet", "gaugeCurrentEpoch");
        const c = commits()[commitKey(from, epoch)] ?? commits()[commitKey(from, epoch - 1n)];
        if (!c) throw refuse(`${CAST[who].name()} has no sealed vote saved for this epoch.`);
        return sendAs("GaugeFacet", "gaugeReveal", [BigInt(c.pos), c.gauges.map(BigInt), c.weights.map(BigInt), c.salt], { from, label: `${cname(who)} reveals a vote` });
      }, { icon: "🔓", kind: "ghost", fn: "GaugeFacet.gaugeReveal", xp: 10, sound: "reveal", done: "A townsperson revealed" }),
      verb("Everyone votes", "Each cast member with a running relic and power this epoch who has not voted calls gaugeVote, 50/50 between the first two fields", async () => {
        const [{ gs, ws }, e] = await Promise.all([split(), view("GaugeViewFacet", "gaugeCurrentEpoch")]);
        let last = null;
        let n = 0;
        for (const i of CAST.map((_, k) => k)) {
          if (i === playerIndex() || i === 2) continue; // Rugger votes where the money is
          const from = C.accounts[i];
          const [r, p, v, c] = await Promise.all([relicsOf(from), view("GaugeViewFacet", "gaugeVotingPowerOf", [from]), view("GaugeViewFacet", "gaugeVoteOf", [from, e]), view("GaugeViewFacet", "gaugeCommitOf", [from, e])]);
          const run = runningOf(r);
          if (!run.length || !p || v.voted || c.commitment !== ZERO32) continue;
          last = await sendAs("GaugeFacet", "gaugeVote", [run[0].id, gs, ws], { from, label: `${cname(i)} votes at the Town Hall` });
          n++;
        }
        if (!n) throw refuse("Nobody in town can vote right now: they need a running lock from before this epoch began, and one vote per epoch.");
        return last;
      }, { icon: "📣", kind: "gold", fn: "GaugeFacet.gaugeVote", xp: 20, sound: "stamp", done: "The town has voted", fx: "confetti", fxCount: 30 }),
      rallyVerb(),
    ],
  });
}

// --- the archives -------------------------------------------------------------------------------------------
function archives() {
  const body = live(async () => {
    const [cfg, n, e, ps, rw] = await Promise.all([view("GaugeViewFacet", "gaugeConfig"), view("GaugeViewFacet", "gaugeCount"), view("GaugeViewFacet", "gaugeCurrentEpoch"), relicsOf(), view("GaugeViewFacet", "gaugeRevealWindow")]);
    const [start, quorum, first] = await Promise.all([view("GaugeViewFacet", "gaugeEpochStart", [e]), view("GaugeViewFacet", "gaugeQuorumMet", [e]), n ? view("GaugeViewFacet", "gaugeAt", [0n]) : null]);
    const info = first ? await view("GaugeViewFacet", "gaugeInfo", [first.id]) : null;
    const w = info ? await view("GaugeViewFacet", "gaugeWeightAt", [info.id, e]) : 0n;
    const relicRows = await Promise.all(
      ps.slice(0, 4).map(async (p) => {
        const [voted, hist] = await Promise.all([view("GaugeViewFacet", "gaugePositionVoted", [p.id, e]), view("GaugeViewFacet", "gaugePositionVotes", [p.id])]);
        return { icon: voted ? "✅" : "▫️", text: `Relic #${p.id}: ${voted ? "voted this epoch" : "not this epoch"}${hist.votes.length ? `, last in epoch ${hist.lastVotedEpoch} on ${hist.votes.length} field${hist.votes.length > 1 ? "s" : ""}` : ""}`, kind: voted ? "green" : "" };
      }),
    );
    return h(
      "div.stack",
      rewards([
        { icon: "📅", text: `Epochs of ${durLabel(Number(cfg.epochDuration))}`, kind: "ice" },
        { icon: "🔓", text: `${durLabel(Number(cfg.revealWindow))} reveal window, +${durLabel(Number(cfg.revealGrace))} grace`, kind: "ice" },
        { icon: "⚖️", text: `At most ${pct(cfg.maxWeightPerGaugeBps)} of a vote on one field; up to ${cfg.maxGaugesPerVoter} fields` },
        { icon: "👥", text: `Quorum: ${cfg.minVoters} voters, ${pct(cfg.minTotalVoteWeightBps)} of veSEND`, kind: "green" },
      ]),
      h("small.dim", `Epoch ${e} began ${new Date(Number(start) * 1000).toUTCString().slice(5, 22)} UTC (gaugeEpochStart), counted from genesis ${new Date(Number(cfg.genesis) * 1000).toUTCString().slice(5, 16)}. The reveal window is ${rw.open ? "open" : "closed"} now (gaugeRevealWindow); quorum ${quorum ? "met" : "not met"} (gaugeQuorumMet). ${n} gauge${n === 1n ? "" : "s"} (gaugeCount)${info ? `; the first, ${fieldName(info.id)}, holds ${compact(w)} veSEND this epoch (gaugeAt, gaugeInfo, gaugeWeightAt)` : ""}.`),
      relicRows.length ? rewards(relicRows) : null,
    );
  });
  return station({ icon: "🗄️", title: "The archives", desc: "The Town Hall's rules and records, as the chain keeps them, with each of your relics' voting history.", children: [body] });
}
