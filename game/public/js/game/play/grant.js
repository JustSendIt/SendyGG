// The Grants Council: the Valley funds its builders, milestone by milestone,
// by veSEND vote. Paper Hands keeps the minutes.
//   The scribe's desk    propose a grant paid in milestones (grantPropose); the cast propose too
//   The treasury chest   the pot and who fills it (grantFund)
//   The council floor    proposals as scrolls: the vote (grantVote), its countdowns, the
//                        verdict (grantFinalize), milestone payouts (grantRelease), and the
//                        council's motions: withdraw, lapse, and the owner's timelocked cancel
//   The archive          the rules, your proposals and grants, any proposal by status
import { C, NET } from "../../chain.js";
import { CAST, castOf, me, sendAs, view } from "../../game.js";
import { clear, h } from "../../ui.js";
import { isOwner, live, refuse, now } from "../../screens/kit.js";
import { castScale, ensureSend, ethShortfall } from "../../screens/farms/common.js";
import { burst, flash, flyTo, floatText, reveal } from "../../engine/juice.js";
import { castPicker, countdown, grid, meter, presets, rewards, say, station, useCss, verb } from "../../engine/ui-game.js";
import { DAY, E18, amountInput, castPowerRow, cname, compact, durLabel, fmt, fmtE, goVerb, hopVerb, isMe, pct, phoneTidy, playerIndex, rallyCast, rallyVerb, readWei, settledAt, timeVerb, whoName } from "./staking.js";

const HOST = 3;
const STATUS = [
  { t: "Voting", icon: "🗳️", kind: "gold" },
  { t: "Approved", icon: "✅", kind: "green" },
  { t: "Rejected", icon: "❌", kind: "red" },
  { t: "Paid out", icon: "💰", kind: "green" },
  { t: "Withdrawn", icon: "✖", kind: "" },
  { t: "Lapsed", icon: "⌛", kind: "red" },
];
const IDEAS = [
  ["A new barn", "Raise a new barn at The Fields so Farmer Send can store twice the harvest."],
  ["Meme school", "Weekly meme classes at the Bounty Billboard, so every entry is a banger."],
  ["River bridge", "A bridge over the river to the Riverside Market, so LP carts stop getting wet."],
];
const short = (s, n) => (String(s).length > n ? String(s).slice(0, n - 1) + "…" : String(s));
/** A council voter: the player or a cast member. */
const voterName = (i) => cname(i);

/** Cast members (not the player, not Rugger, not the proposer) who may still vote on grant `id`. */
async function councilVoters(id, proposer) {
  const out = [];
  for (const i of CAST.map((_, k) => k)) {
    if (i === playerIndex() || i === 2) continue; // Rugger abstains, loudly
    const a = C.accounts[i];
    if (a.toLowerCase() === proposer.toLowerCase()) continue;
    const [v, p] = await Promise.all([view("GrantViewFacet", "grantVoteOf", [id, a]), view("GrantViewFacet", "grantVotingPowerOf", [id, a])]);
    if (!v.voted && p) out.push(i);
  }
  return out;
}
/** Every eligible council member votes for grant `id`. */
async function councilVote(id, proposer) {
  let last = null;
  for (const i of await councilVoters(id, proposer)) last = await sendAs("GrantFacet", "grantVote", [id, true], { from: C.accounts[i], label: `${cname(i)} votes for grant #${id}` });
  if (!last) throw refuse("Nobody else on the council can vote on this one: they need veSEND from before it was proposed, and one vote each.");
  return last;
}
/** What the Council has waiting right now, newest first: votes, verdicts, payments. */
async function councilState() {
  const t = await now();
  const [act, appr] = await Promise.all([view("GrantViewFacet", "grantIdsByStatus", [0, 0n, 50n]), view("GrantViewFacet", "grantIdsByStatus", [1, 0n, 50n])]);
  const active = await Promise.all([...act.ids].reverse().slice(0, 6).map(async (id) => {
    const [g, v, p, out] = await Promise.all([view("GrantViewFacet", "grantAt", [id]), view("GrantViewFacet", "grantVoteOf", [id, me()]), view("GrantViewFacet", "grantVotingPowerOf", [id, me()]), view("GrantViewFacet", "grantOutcome", [id])]);
    const opens = Number(g.createdAt) + DAY;
    return { id, g, out, opens, open: t >= opens && t <= Number(g.deadline), over: t > Number(g.deadline), canVote: !v.voted && p > 0n && !isMe(g.proposer) };
  }));
  const approved = await Promise.all([...appr.ids].reverse().slice(0, 6).map(async (id) => {
    const nx = await view("GrantViewFacet", "grantNextPayment", [id]);
    const readyAt = Number(isOwner() ? nx.ownerReadyAt : nx.publicReadyAt);
    return { id, nx, readyAt, payable: nx.exists && t >= readyAt && t <= Number(nx.expiresAt) };
  }));
  return { t, active, approved };
}

export default {
  hostWho: HOST,
  host: async () => {
    const s = await view("GrantViewFacet", "grantStats").catch(() => null);
    if (!s || !s.proposals) return "The Council is in session. Er, it would be, if anyone had proposed anything. Fill the chest, then write a proposal at the scribe's desk.";
    return s.active ? `${s.active} proposal${s.active > 1n ? "s are" : " is"} before the Council. Every veSEND vote counts. Even mine, which I change twice before casting.` : "No proposal is being voted on. The scribe's desk is free.";
  },
  intro: [
    { who: HOST, text: "The Grants Council. I take the minutes. My hands shake, but the ink doesn't." },
    { who: HOST, text: "Anyone fills the chest. A veSEND holder pays a fee to propose a grant for someone else, paid in milestones. Voting opens a day later and runs for a week." },
    { act: "point", text: "To pass: more for than against, from at least 3 voters with enough veSEND. Then each milestone is paid when it falls due: the owner may pay a day later, anyone three days later." },
  ],

  async ready() {
    const { active, approved } = await councilState();
    const votes = active.filter((a) => a.open && a.canVote).length;
    const verdicts = active.filter((a) => a.over).length;
    const pays = approved.filter((a) => a.payable).length;
    const n = votes + verdicts + pays;
    if (!n) return null;
    const what = [votes ? `${votes} to vote on` : "", verdicts ? `${verdicts} verdict${verdicts > 1 ? "s" : ""} to read` : "", pays ? `${pays} milestone${pays > 1 ? "s" : ""} to pay` : ""].filter(Boolean).join(", ");
    return { count: n, text: `Grants Council: ${what}` };
  },

  play(root) {
    useCss("css/play/staking.css"); // the cast's power row
    useCss("css/play/grant.css");
    const st = { voter: playerIndex() };
    root.append(grid(desk(), floor(st), chest(), archive()));
    phoneTidy(root);
  },
};

// --- the scribe's desk: propose -------------------------------------------------------------------------
function desk() {
  let to = playerIndex() === 5 ? 6 : 5;
  const desc = h("textarea.pl-grant-text", { rows: 3, maxlength: 2000, "aria-label": "What the grant is for", "data-tip": "What the grant pays for (up to 2,000 bytes)" }, IDEAS[0][1]);
  const rows = [];
  const msBox = h("div.stack");
  const addRow = (send = "1000000", eth = "0", days = 0) => {
    if (rows.length >= 3) return;
    const r = {
      send: amountInput(send, "SEND", "SEND paid at this milestone (at least 100,000, or leave 0 and pay ETH)"),
      eth: amountInput(eth, "ETH", "ETH paid at this milestone (at least 0.01, or 0)"),
      days: h("select", { "aria-label": "Due", "data-tip": "Due this long after voting closes, in order" }, [0, 7, 14, 30, 60].map((d) => h("option", { value: String(d), selected: d === days }, d ? `+${d} days` : "At the verdict"))),
    };
    rows.push(r);
    drawRows();
  };
  const drawRows = () =>
    clear(
      msBox,
      rows.map((r, i) => h("div.pl-grant-ms", h("span.pl-grant-ms-n.display", `${i + 1}`), h("label.field", "SEND", r.send), h("label.field", "ETH", r.eth), h("label.field", "Due", r.days), rows.length > 1 ? h("button.btn.btn-ghost.btn-sm", { type: "button", "data-tip": "Strike this milestone", onclick: () => (rows.splice(i, 1), drawRows()) }, "✖") : h("span"))),
      rows.length < 3 ? h("button.btn.btn-ghost.btn-sm", { type: "button", "data-tip": "Add a milestone (up to 3 here; the contract takes up to 10)", onclick: () => addRow("1000000", "0", 7 * rows.length) }, "➕ Milestone") : null,
    );
  addRow("1000000", "0", 0);
  addRow("1000000", "0", 7);
  const plan = () => {
    const out = rows.map((r) => {
      const send = (() => {
        try {
          return readWei(r.send, "SEND");
        } catch {
          return 0n;
        }
      })();
      const eth = (() => {
        try {
          return readWei(r.eth, "ETH");
        } catch {
          return 0n;
        }
      })();
      return [eth, send, BigInt(Number(r.days.value) * DAY)];
    });
    if (out.some(([e, s]) => !e && !s)) throw refuse("Every milestone must pay something: SEND, ETH or both.");
    return out;
  };
  const gate = live(async () => {
    const [cfg, cool, power, pot, t] = await Promise.all([view("GrantViewFacet", "grantConfig"), view("GrantViewFacet", "grantCooldownEnds", [me()]), view("StakingViewFacet", "stakeVotingPower", [me()]), view("GrantViewFacet", "grantPot"), now()]);
    return h(
      "div.row",
      power ? h("span.chip.green", { "data-tip": "You hold veSEND, so you may propose" }, `✅ ${compact(power)} veSEND`) : h("span.chip.red", { "data-tip": "grantPropose needs live voting power: lock SEND at the Staking Temple" }, "⛔ No veSEND"),
      Number(cool) > t ? countdown(Number(cool), { prefix: "Next proposal in", ready: "You may propose", tip: "grantCooldownEnds: one proposal a day" }) : h("span.chip", { "data-tip": "grantCooldownEnds: one proposal a day" }, "Desk is free"),
      h("span.chip.gold", { "data-tip": "Half goes to the treasury, half is held and returned when the vote ends (not if you withdraw)" }, `Fee ${compact(cfg.proposalFee)} SEND`),
      h("span.chip.ice", { "data-tip": "30% of the unreserved pot, locked in when you propose (grantPot)" }, `Biggest ask: ${compact(pot.maxAskSend)} SEND · ${fmtE(pot.maxAskEth, 3)} ETH`),
    );
  });
  return station({
    icon: "🖋️",
    title: "The scribe's desk",
    desc: "Write a grant for someone else, paid in milestones from the chest. Voting opens a day after you propose and runs for 7 days.",
    wide: true,
    glow: true,
    children: [
      gate,
      castPicker({ value: to, skip: [playerIndex()], onPick: (i) => (to = i), label: "Pay to" }),
      h("label.field", "What it is for", desc),
      h("div.presets", IDEAS.map(([label, text]) => h("button.chip.btnlike", { type: "button", "data-tip": `Write: ${text}`, onclick: () => (desc.value = text) }, label))),
      h("small.pl-grant-k", "Milestones"),
      msBox,
    ],
    actions: [
      live(async () => {
        // The Council's main verb, picked from the chain so it can succeed now: a vote, a verdict, a payment,
        // what proposing needs (veSEND, a fuller chest, the end of a cooldown), or the proposal itself.
        const big = { big: true, kind: "gold", step: "f-grant" };
        const { t, active, approved } = await councilState();
        const mine = active.find((a) => a.open && a.canVote);
        if (mine) return verb(`Vote for #${mine.id}`, `grantVote(${mine.id}, true): your veSEND backs "${short(mine.g.description, 60)}"`, () => sendAs("GrantFacet", "grantVote", [mine.id, true], { label: `Vote for grant #${mine.id}` }), { icon: "👍", ...big, fn: "GrantFacet.grantVote", xp: 25, quest: "vote", sound: "stamp", done: "Voted", fx: "stars" });
        for (const a of active.filter((x) => x.open)) {
          if ((await councilVoters(a.id, a.g.proposer)).length) return verb(`The council votes on #${a.id}`, `Each cast member with veSEND who has not voted (and did not propose it) calls grantVote(${a.id}, true)`, () => councilVote(a.id, a.g.proposer), { icon: "📣", ...big, fn: "GrantFacet.grantVote", xp: 20, sound: "stamp", done: "The council voted", fx: "stars" });
        }
        const over = active.find((a) => a.over);
        if (over)
          return over.out.quorum
            ? verb(`Read the verdict on #${over.id}`, `grantFinalize(${over.id}): its vote is over; this settles it (anyone may)`, () => sendAs("GrantFacet", "grantFinalize", [over.id], { label: `Finalize grant #${over.id}` }), { icon: "⚖️", ...big, fn: "GrantFacet.grantFinalize", xp: 20, sound: "stamp", done: "Verdict read", win: (r) => Boolean(r?.logs?.some((l) => l.name === "GrantApproved")) })
            : verb(`Let #${over.id} lapse`, `grantLapseStale(${over.id}): its vote is over without quorum; this ends it (anyone may)`, () => sendAs("GrantPayFacet", "grantLapseStale", [over.id], { label: `Lapse grant #${over.id}` }), { icon: "⌛", ...big, fn: "GrantPayFacet.grantLapseStale", xp: 10, done: "Proposal lapsed" });
        const pay = approved.find((a) => a.payable);
        if (pay) return verb(`Pay milestone ${Number(pay.nx.index) + 1} of #${pay.id}`, `grantRelease(${pay.id}): pays ${fmt(pay.nx.send)} SEND${pay.nx.eth ? ` + ${fmtE(pay.nx.eth, 3)} ETH` : ""} from the chest to the recipient`, () => sendAs("GrantPayFacet", "grantRelease", [pay.id], { label: `Pay grant #${pay.id}` }), { icon: "💸", ...big, fn: "GrantPayFacet.grantRelease", xp: 30, sound: "cashout", done: "Milestone paid", win: true, fx: "coins" });
        // on the testnet these waits are real days, and the floor's scrolls count them down: the desk moves on to your own proposal
        const waiting = NET.timeMachine ? active.find((a) => !a.over) : null;
        if (waiting) {
          const at = waiting.open ? Number(waiting.g.deadline) : waiting.opens;
          return hopVerb(waiting.open ? `Skip to #${waiting.id}'s verdict` : `Skip to #${waiting.id}'s vote`, waiting.open ? "Time machine: everyone who can vote on it has; jumps just past its voting deadline" : "Time machine: jumps to when its voting opens, a day after it was proposed", async () => at, { pad: 5, ...big, done: waiting.open ? "Voting is closed" : "Voting is open" });
        }
        const next = NET.timeMachine ? approved.filter((a) => a.nx.exists).map((a) => a.readyAt).filter((x) => x > t).sort((a, b) => a - b)[0] : null;
        if (next) return hopVerb("Skip to payday", "Time machine: jumps to when the next approved milestone can be paid", async () => next, { pad: 5, ...big, done: "A milestone falls due" });
        if (!(await view("StakingViewFacet", "stakeVotingPower", [me()]))) return goVerb("Lock SEND at the Temple", "Proposing needs live veSEND (grantPropose refuses without it). Lay SEND on the altar at the Staking Temple.", "staking", { step: "f-grant" });
        const [cool, pot] = await Promise.all([view("GrantViewFacet", "grantCooldownEnds", [me()]), view("GrantViewFacet", "grantPot")]);
        const ask = (() => {
          try {
            return plan().reduce((acc, [e, sd]) => ({ eth: acc.eth + e, send: acc.send + sd }), { eth: 0n, send: 0n });
          } catch {
            return { eth: 0n, send: 0n };
          }
        })();
        if (Number(cool) > t) return hopVerb("Skip the cooldown", "Time machine: one proposal a day per proposer; jumps to when you may propose again", async () => Number(cool), { pad: 5, ...big, done: "The desk is free", wait: "You may propose again in", tip: "grantCooldownEnds: one proposal a day per proposer" });
        // A grant passes only with 3 voters whose veSEND predates the proposal by an hour: make sure the council can vote.
        const council = CAST.map((_, i) => i).filter((i) => i !== playerIndex() && i !== 2);
        const [nowP, snapP] = await Promise.all([Promise.all(council.map((i) => view("StakingViewFacet", "stakeVotingPower", [C.accounts[i]]))), Promise.all(council.map((i) => view("StakingViewFacet", "stakeVotingPowerAt", [C.accounts[i], BigInt(t - 3700)]).catch(() => 0n)))]);
        const count = (l) => l.filter((p) => p > 0n).length;
        if (count(snapP) < 3) {
          if (count(nowP) >= 3) return hopVerb("Let the council's locks settle", "Time machine: grant votes weigh veSEND from an hour before the proposal, and the council locked just now. Skips an hour.", async () => (NET.timeMachine ? t + 3700 : settledAt(council.filter((i, k) => nowP[k] > 0n), 3, 3600)), { pad: 0, ...big, done: "An hour later", wait: "The council's new veSEND counts in", tip: "Grant votes weigh veSEND from an hour before the proposal (stakeVotingPowerAt): propose once this runs out" });
          return verb("Rally the council first", "stakeLock, sent by each of the cast with no running lock, from their own SEND: a grant passes only with 3 voters holding veSEND", () => rallyCast(), { icon: "📯", ...big, fn: "StakingFacet.stakeLock", xp: 20, sound: "powerup", fx: "magic", done: "The council locked up" });
        }
        if (pot.maxAskSend < ask.send || pot.maxAskEth < ask.eth)
          return verb("Fill the chest with 10M SEND", `grantFund(0, 10,000,000 SEND): a grant may ask at most 30% of the unreserved chest (${compact(pot.maxAskSend)} SEND now), and this one asks ${compact(ask.send)}. From your vault, topped up from your wallet.`, async () => {
            await ensureSend(10_000_000n * E18);
            return sendAs("GrantFacet", "grantFund", [0n, 10_000_000n * E18], { label: "Fill the grants chest" });
          }, { icon: "🧰", ...big, fn: "GrantFacet.grantFund", xp: 20, sound: "chest", done: "The chest is fuller", fx: "coins" });
        return verb("Ask for the grant", "grantPropose(recipient, description, plan): posts the scroll and pays the proposal fee from your vault (topped up from your wallet if short)", async () => {
        const text = desc.value.trim();
        if (!text) throw refuse("Say what the grant is for.");
        const p = plan();
        const fee = (await view("GrantViewFacet", "grantConfig")).proposalFee;
        await ensureSend(fee);
        return sendAs("GrantFacet", "grantPropose", [C.accounts[to], text, p], { label: `Propose a grant for ${CAST[to].name()}` });
      }, {
        icon: "📜", big: true, step: "f-grant", fn: "GrantFacet.grantPropose", xp: 40, sound: "stamp", done: "Proposal posted",
        after: async (r) => {
          const e = r?.logs?.find((l) => l.name === "GrantProposed")?.args;
          if (e) await reveal({ title: `Proposal #${e.id}`, subtitle: short(e.description, 70), icon: "📜", rarity: "rare", note: `${fmt(e.send)} SEND${e.eth ? ` + ${fmtE(e.eth, 3)} ETH` : ""} for ${whoName(e.recipient)}. Voting opens in 1 day.` });
        },
      });
      }, "div.pl-staking-lead"),
      verb("Merlina proposes", "Merlina calls grantPropose from her own account (paying the fee from her own SEND): a 1,000,000 SEND grant for Farmer Send's new barn, in one milestone", async () => {
        const from = C.accounts[6];
        if (!(await view("StakingViewFacet", "stakeVotingPower", [from]))) throw refuse("Merlina holds no veSEND right now, and grantPropose needs live voting power. Rally the cast first (she locks SEND at the Staking Temple).");
        const fee = (await view("GrantViewFacet", "grantConfig")).proposalFee;
        await ensureSend(fee, from);
        return sendAs("GrantFacet", "grantPropose", [C.accounts[5], IDEAS[0][1], [[0n, 1_000_000n * E18, 0n]]], { from, label: `${cname(6)} proposes a grant` });
      }, { icon: "🧙", kind: "ghost", xp: 15, sound: "stamp", done: "Merlina posted a proposal" }),
    ],
  });
}

// --- the treasury chest -----------------------------------------------------------------------------------
function chest() {
  const send = amountInput("10000000", "SEND", "SEND from your vault into the grants chest");
  const eth = amountInput("0", "ETH", "ETH into the chest (from your vault, topped up from your wallet)");
  const body = live(async () => {
    const [p, s] = await Promise.all([view("GrantViewFacet", "grantPot"), view("GrantViewFacet", "grantStats")]);
    const free = p.send - p.reservedSend;
    return h(
      "div.stack",
      h("div.pl-grant-chest", { "data-tip": "grantPot: SEND and ETH in the chest; the gold part is reserved for approved grants" }, h("div.pl-grant-chest-lid"), h("div.pl-grant-chest-body", h("b.display", `${compact(p.send)} SEND`), h("small", `${fmtE(p.eth, 3)} ETH`))),
      meter({ label: "Reserved for approved grants", value: Number(p.reservedSend / E18), max: Math.max(1, Number(p.send / E18)), kind: "gold", icon: "🔒", text: `${compact(p.reservedSend)} of ${compact(p.send)} SEND`, tip: `${fmt(free)} SEND unreserved; ${fmtE(p.reservedEth, 3)} ETH reserved` }),
      h("small.dim", `Funded so far ${compact(s.fundedSend)} SEND + ${fmtE(s.fundedEth, 3)} ETH; granted ${compact(s.grantedSend)} SEND + ${fmtE(s.grantedEth, 3)} ETH; fees ${compact(s.feesCollected)} SEND. Paid in the last 30 days: ${compact(p.rollingSend)} SEND (at most 30% of the pot). Deposits held: ${compact(p.heldDeposits)} SEND (grantStats, grantPot).`),
    );
  });
  return station({
    icon: "🧰",
    title: "The treasury chest",
    desc: "Grants are paid only from here, and only as voted. Anyone may fill it.",
    children: [body, h("div.pl-grant-two", h("label.field", "SEND", send), h("label.field", "ETH", eth)), presets(send, [["1M", "1000000"], ["10M", "10000000"], ["50M", "50000000"]])],
    actions: [
      verb("Fill the chest", "grantFund(ethAmount, sendAmount): moves SEND and ETH from your vault into the grants pot (SEND topped up from your wallet, ETH sent from it if short)", async () => {
        const s = (() => {
          try {
            return readWei(send, "SEND");
          } catch {
            return 0n;
          }
        })();
        const e = (() => {
          try {
            return readWei(eth, "ETH");
          } catch {
            return 0n;
          }
        })();
        if (!s && !e) throw refuse("Put some SEND or ETH in.");
        if (s) await ensureSend(s);
        return sendAs("GrantFacet", "grantFund", [e, s], { value: e ? await ethShortfall(e) : 0n, label: "Fill the grants chest" });
      }, { icon: "🧰", kind: "gold", fn: "GrantFacet.grantFund", xp: 20, sound: "chest", done: "The chest is fuller", fx: "coins", after: (r, b) => flyTo(b, document.querySelector(".pl-grant-chest") ?? b, { icon: "🪙", count: 10 }) }),
      verb("Diamond Dave donates", `Diamond Dave calls grantFund from his own account: ${fmt(castScale(10_000_000n * E18))} SEND`, async () => {
        const from = C.accounts[4];
        const a = castScale(10_000_000n * E18);
        await ensureSend(a, from);
        return sendAs("GrantFacet", "grantFund", [0n, a], { from, label: `${cname(4)} fills the grants chest` });
      }, { icon: "💎", kind: "ghost", fn: "GrantFacet.grantFund", xp: 10, sound: "chest", done: "Diamond Dave donated", fx: "gems" }),
    ],
  });
}

// --- the council floor: the scrolls ------------------------------------------------------------------------
function floor(st) {
  let filter = null;
  const chips = h("div.presets");
  const drawChips = () =>
    clear(
      chips,
      [null, 0, 1, 3, 2, 4, 5].map((s) => h("button.chip.btnlike", { type: "button", "aria-pressed": String(filter === s), "data-tip": s === null ? "The newest proposals" : `Only proposals that are ${STATUS[s].t.toLowerCase()} (grantIdsByStatus)`, onclick: () => ((filter = s), drawChips(), body.redraw()) }, s === null ? "Newest" : `${STATUS[s].icon} ${STATUS[s].t}`)),
    );
  drawChips();
  const body = live(async () => {
    const [n, t] = await Promise.all([view("GrantViewFacet", "grantCount"), now()]);
    if (!n) return h("div.pl-grant-empty", h("span", { "aria-hidden": "true" }, "📜"), h("p", "The council floor is empty. Fill the chest, then write the first proposal at the scribe's desk."));
    let list;
    if (filter === null) {
      const from = n > 6n ? n - 6n : 0n;
      const page = await view("GrantViewFacet", "grantRange", [from, n]);
      list = [...page].map((g, k) => [from + BigInt(k), g]).reverse();
    } else {
      const ids = [...(await view("GrantViewFacet", "grantIdsByStatus", [filter, 0n, 50n])).ids].reverse().slice(0, 6);
      list = await Promise.all(ids.map(async (id) => [id, await view("GrantViewFacet", "grantAt", [id])]));
    }
    if (!list.length) return h("p.dim", "No proposal with that status.");
    return h("div.pl-grant-scrolls", await Promise.all(list.map(([id, g]) => scroll(id, g, t, st))));
  });
  return station({
    icon: "🏛️",
    title: "The council floor",
    desc: "Every proposal is a scroll. Vote as yourself or as any of the cast (each from their own veSEND); the proposer may not vote on their own.",
    wide: true,
    children: [say(HOST, "Order! Order. Please. The minutes are, um, below."), castPowerRow(), h("div.row.between", chips), h("small.pl-grant-k", "Who votes"), castPicker({ value: st.voter, onPick: (i) => ((st.voter = i), body.redraw()), label: "Who votes" }), body],
    actions: [rallyVerb("Grant votes weigh the smaller of each voter's veSEND an hour before the proposal and now, so rally before proposing."), timeVerb(DAY, "+1 day"), timeVerb(7 * DAY, "+7 days")],
  });
}

async function scroll(id, g, t, st) {
  const s = Number(g.status);
  const voter = C.accounts[st.voter];
  const [out, ms, next, myVote, power] = await Promise.all([view("GrantViewFacet", "grantOutcome", [id]), view("GrantViewFacet", "grantMilestones", [id]), view("GrantViewFacet", "grantNextPayment", [id]), view("GrantViewFacet", "grantVoteOf", [id, voter]), view("GrantViewFacet", "grantVotingPowerOf", [id, voter])]);
  const opens = Number(g.createdAt) + DAY;
  const total = g.votesFor + g.votesAgainst;
  const forPct = total ? Number((g.votesFor * 10000n) / total) / 100 : 0;
  const card = h(`article.pl-grant-scroll.st-${s}`);
  const vote = (support) =>
    verb(support ? "For" : "Against", `grantVote(${id}, ${support}): ${voterName(st.voter)} votes ${support ? "for" : "against"} with their veSEND (the smaller of an hour before the proposal and now)`, () => sendAs("GrantFacet", "grantVote", [id, support], { from: voter, label: `${voterName(st.voter)} votes ${support ? "for" : "against"} grant #${id}` }), {
      icon: support ? "👍" : "👎", kind: support ? "primary" : "ghost", fn: "GrantFacet.grantVote", xp: 25, quest: "vote", sound: "stamp", done: `${voterName(st.voter)} voted`,
      after: (r, b) => {
        const e = r?.logs?.find((l) => l.name === "GrantVoted")?.args;
        if (e) floatText(b, `${support ? "+" : "−"}${compact(e.power)} veSEND`, { kind: support ? "gain" : "loss", big: true });
        burst(b, { kind: support ? "stars" : "smoke", count: 18 });
      },
    });
  const btns = [];
  const motions = [];
  if (s === 0) {
    if (t >= opens && t <= Number(g.deadline)) {
      btns.push(vote(true), vote(false));
      btns.push(
        verb("The council votes", `Each cast member with veSEND who has not voted (and did not propose it) calls grantVote(${id}, true)`, () => councilVote(id, g.proposer), { icon: "📣", kind: "gold", fn: "GrantFacet.grantVote", xp: 20, sound: "stamp", done: "The council voted", fx: "stars" }),
      );
    }
    if (t > Number(g.deadline)) {
      btns.push(
        out.quorum
          ? verb("Read the verdict", `grantFinalize(${id}): settles the vote. Passed: Approved and its milestones reserved. Failed: Rejected. Anyone may.`, () => sendAs("GrantFacet", "grantFinalize", [id], { label: `Finalize grant #${id}` }), {
              icon: "⚖️", kind: "gold", fn: "GrantFacet.grantFinalize", xp: 20, sound: "stamp", done: "Verdict read",
              after: async (r) => {
                const ok = r?.logs?.some((l) => l.name === "GrantApproved");
                flash(ok ? "rgba(198,240,0,.3)" : "rgba(255,93,93,.3)", 420);
                await reveal({ title: ok ? "Approved!" : "Rejected", subtitle: `Grant #${id}`, icon: ok ? "✅" : "❌", rarity: ok ? "epic" : "common", note: ok ? "Its milestones are reserved in the chest and paid as they fall due." : "The chest keeps its SEND." });
              },
            })
          : verb("Let it lapse", `grantLapseStale(${id}): ends a proposal that missed quorum, after its deadline. Anyone may.`, () => sendAs("GrantPayFacet", "grantLapseStale", [id], { label: `Lapse grant #${id}` }), { icon: "⌛", kind: "ghost", fn: "GrantPayFacet.grantLapseStale", xp: 10, done: "Proposal lapsed" }),
      );
    }
    motions.push(verb("Withdraw it", `grantCancel(${id}): the proposer withdrawing forfeits the held half of the fee; the owner canceling refunds it. Anyone else is refused.`, () => sendAs("GrantPayFacet", "grantCancel", [id], { label: `Withdraw grant #${id}` }), { icon: "✖", kind: "ghost", fn: "GrantPayFacet.grantCancel", xp: 10, done: "Proposal withdrawn" }));
    motions.push(verb("Lapse (missed quorum)", `grantLapseStale(${id}): after the deadline, if it missed quorum. Refused before then.`, () => sendAs("GrantPayFacet", "grantLapseStale", [id], { label: `Lapse grant #${id}` }), { icon: "⌛", kind: "ghost", fn: "GrantPayFacet.grantLapseStale", xp: 10, done: "Proposal lapsed" }));
  }
  if (s === 1) {
    if (next.exists)
      btns.push(
        verb(`Pay milestone ${Number(next.index) + 1}`, `grantRelease(${id}): pays ${fmt(next.send)} SEND${next.eth ? ` + ${fmtE(next.eth, 3)} ETH` : ""} to ${whoName(g.recipient)}. The owner may from a day after it falls due, anyone from three days after.`, () => sendAs("GrantPayFacet", "grantRelease", [id], { label: `Pay grant #${id}` }), {
          icon: "💸", kind: "gold", fn: "GrantPayFacet.grantRelease", xp: 30, sound: "cashout", done: "Milestone paid", win: true,
          after: async (r, b) => {
            const e = r?.logs?.find((l) => l.name === "GrantMilestonePaid")?.args;
            const face = castOf(g.recipient);
            if (e) floatText(b, `+${compact(e.send)} SEND to ${face >= 0 ? CAST[face].name() : "the recipient"}`, { kind: "gain", big: true });
            burst(b, { kind: "coins", count: 40 });
          },
        }),
      );
    motions.push(verb("Lapse (window missed)", `grantLapse(${id}): ends an approved grant whose next milestone went unpaid 30 days past due. Refused before then.`, () => sendAs("GrantPayFacet", "grantLapse", [id], { label: `Lapse grant #${id}` }), { icon: "⌛", kind: "ghost", fn: "GrantPayFacet.grantLapse", xp: 10, done: "Grant lapsed" }));
    motions.push(verb("Queue a cancel", `grantProposeCancelApproved(${id}): the owner queues canceling this approved grant behind a 24 h timelock. Only the owner may.`, () => sendAs("GrantPayFacet", "grantProposeCancelApproved", [id], { label: `Queue canceling grant #${id}` }), { icon: "🗑️", kind: "danger", fn: "GrantPayFacet.grantProposeCancelApproved", xp: 10, done: "Cancel queued" }));
    if (Number(g.cancelReadyAt)) {
      motions.push(verb("Abort the cancel", `grantAbortCancelApproved(${id}): drops the queued cancel. Only the owner may.`, () => sendAs("GrantPayFacet", "grantAbortCancelApproved", [id], { label: `Abort canceling grant #${id}` }), { icon: "↩️", kind: "ghost", fn: "GrantPayFacet.grantAbortCancelApproved", xp: 10, done: "Cancel aborted" }));
      motions.push(verb("Carry out the cancel", `grantExecuteCancelApproved(${id}): anyone, once the 24 h timelock has passed; the unpaid milestones go back to the chest`, () => sendAs("GrantPayFacet", "grantExecuteCancelApproved", [id], { label: `Cancel grant #${id}` }), { icon: "🗑️", kind: "ghost", fn: "GrantPayFacet.grantExecuteCancelApproved", xp: 10, done: "Grant canceled" }));
    }
  }
  return clear(
    card,
    h("div.pl-grant-scroll-rod", { "aria-hidden": "true" }),
    h(
      "div.pl-grant-scroll-body",
      h("div.row.between", h("b.pl-grant-scroll-title.display", `#${id}`), h(`span.pl-grant-seal.st-${s}`, { "data-tip": g.depositSettled ? "The proposal deposit is settled" : "The proposal deposit is still held" }, `${STATUS[s].icon} ${STATUS[s].t}`)),
      h("p.pl-grant-desc", short(g.description, 160)),
      h("p.pl-grant-who", `${whoName(g.proposer)} asks ${compact(g.sendTotal)} SEND${g.ethTotal ? ` + ${fmtE(g.ethTotal, 3)} ETH` : ""} for ${whoName(g.recipient)}`),
      h("div.pl-grant-tally", { "data-tip": `For ${fmt(g.votesFor)} veSEND, against ${fmt(g.votesAgainst)} veSEND, from ${g.uniqueVoters} voters (grantAt)` }, h("span.pl-grant-for", `👍 ${compact(g.votesFor)}`), h("div.pl-grant-bar", h("i", { style: { width: `${forPct}%` } })), h("span.pl-grant-against", `${compact(g.votesAgainst)} 👎`)),
      h(
        "div.row",
        s === 0 ? h(`span.pl-grant-pill${out.quorum ? ".ok" : ""}`, { "data-tip": "grantOutcome: 10% of all veSEND (at least 40,000) from 3 voters, with more for than against" }, out.quorum ? (out.passing ? "Quorum reached, passing" : "Quorum reached, failing") : `${compact(out.votesNeeded)} veSEND needed · ${g.uniqueVoters}/3 voters`) : null,
        s === 0 ? (t < opens ? countdown(opens, { prefix: "Voting opens in", ready: "Voting is open", tip: "A day after the proposal" }) : countdown(Number(g.deadline), { prefix: "Voting closes in", ready: "Voting closed", tip: "grantAt.deadline" })) : null,
        s === 1 && next.exists ? countdown(Number(isOwner() ? next.ownerReadyAt : next.publicReadyAt), { prefix: `Milestone ${Number(next.index) + 1} payable${isOwner() ? "" : " by anyone"} in`, ready: `Milestone ${Number(next.index) + 1} payable`, tip: `grantNextPayment: the owner may pay from ${new Date(Number(next.ownerReadyAt) * 1000).toLocaleString("en-US")}, anyone from ${new Date(Number(next.publicReadyAt) * 1000).toLocaleString("en-US")}, until ${new Date(Number(next.expiresAt) * 1000).toLocaleString("en-US")}` }) : null,
        s === 1 && Number(g.cancelReadyAt) ? countdown(Number(g.cancelReadyAt), { prefix: "Cancel executable in", ready: "Cancel executable", tip: `Queued by ${whoName(g.cancelProposedBy)}` }) : null,
      ),
      h("ol.pl-grant-ms-list", [...ms].map((m, k) => h(`li${m.paidAt ? ".paid" : ""}`, { "data-tip": m.paidAt ? `Paid ${new Date(Number(m.paidAt) * 1000).toLocaleDateString("en-US")}` : `Due ${durLabel(Number(m.releaseAfter)) || "at the verdict"} after voting closes` }, m.paidAt ? "✅ " : "▫️ ", `${compact(m.send)} SEND${m.eth ? ` + ${fmtE(m.eth, 3)} ETH` : ""}`, h("small", Number(m.releaseAfter) ? ` +${durLabel(Number(m.releaseAfter))}` : " at the verdict")))),
      h("small.pl-grant-me", myVote.voted ? `${voterName(st.voter)} voted ${myVote.support ? "for" : "against"} with ${compact(myVote.power)} veSEND (grantVoteOf)` : s === 0 ? (voter.toLowerCase() === g.proposer.toLowerCase() ? `${voterName(st.voter)} proposed it, so may not vote` : `${voterName(st.voter)} can vote ${compact(power)} veSEND (grantVotingPowerOf)`) : ""),
      btns.length ? h("div.station-actions", btns) : null,
      motions.length ? h("details.pl-grant-motions", h("summary", { "data-tip": "Withdraw, lapse, or the owner's timelocked cancel" }, "Council motions"), h("div.station-actions", motions)) : null,
    ),
  );
}

// --- the archive -----------------------------------------------------------------------------------------
function archive() {
  const body = live(async () => {
    const [c, esc, n, mine, toMe] = await Promise.all([view("GrantViewFacet", "grantConfig"), view("GrantViewFacet", "grantEscrow"), view("GrantViewFacet", "grantCount"), view("GrantViewFacet", "grantProposalsOf", [me()]), view("GrantViewFacet", "grantsTo", [me()])]);
    return h(
      "div.stack",
      rewards([
        { icon: "🪙", text: `Fee ${compact(c.proposalFee)} SEND` },
        { icon: "⏳", text: `Votes open after ${durLabel(Number(c.votingDelay))}, run ${durLabel(Number(c.votingPeriod))}`, kind: "ice" },
        { icon: "👥", text: `${pct(c.minQuorumBps)} of veSEND (≥ ${compact(c.minAbsoluteQuorum)}), ${c.minUniqueVoters} voters`, kind: "green" },
        { icon: "💸", text: `Owner pays from +${durLabel(Number(c.executionDelay))}, anyone from +${durLabel(Number(c.permissionlessExecutionDelay))}, until +${durLabel(Number(c.executionDeadline))}`, kind: "ice" },
        { icon: "📏", text: `Milestones ≥ ${compact(c.minMilestoneSend)} SEND or ${fmtE(c.minMilestoneEth, 2)} ETH, up to ${c.maxMilestones}` },
      ]),
      h("small.dim", `${n} proposals in all (grantCount). You proposed ${mine.length ? [...mine].map((i) => `#${i}`).join(", ") : "none"} (grantProposalsOf); you were granted ${toMe.length ? [...toMe].map((i) => `#${i}`).join(", ") : "none"} (grantsTo). The chest's escrow is ${whoName(esc)} (grantEscrow); an approved grant's cancel waits ${durLabel(Number(c.cancelApprovedTimelock))}.`),
    );
  });
  return station({
    icon: "📚",
    title: "The archive",
    desc: "The Council's rules, as the contract fixes them, and your own record.",
    children: [body],
    actions: [
      hopVerb("To the next vote", "Time machine: jumps to when the newest proposal's voting opens", async () => {
        const n = await view("GrantViewFacet", "grantCount");
        if (!n) return 0;
        const g = await view("GrantViewFacet", "grantAt", [n - 1n]);
        return Number(g.createdAt) + DAY;
      }, { pad: 5, done: "Voting is open" }),
      hopVerb("To the verdict", "Time machine: jumps just past the newest proposal's voting deadline", async () => {
        const n = await view("GrantViewFacet", "grantCount");
        if (!n) return 0;
        return Number((await view("GrantViewFacet", "grantAt", [n - 1n])).deadline);
      }, { pad: 5, done: "Voting is closed" }),
      hopVerb("To the next payday", "Time machine: jumps to when the owner may pay the next milestone of the newest approved grant", async () => {
        const ids = (await view("GrantViewFacet", "grantIdsByStatus", [1, 0n, 50n])).ids;
        if (!ids.length) return 0;
        const nx = await view("GrantViewFacet", "grantNextPayment", [ids[ids.length - 1]]);
        return nx.exists ? Number(nx.ownerReadyAt) : 0;
      }, { pad: 5, done: "A milestone falls due" }),
    ],
  });
}
