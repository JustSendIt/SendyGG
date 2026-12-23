// The Bribe Tavern: pay voters to back a field. Rugger keeps a corner table.
//   The bar             slide a bribe across: SEND or ETH on a field for this epoch or the
//                       next (bribeDeposit), fee and minimum on the chalkboard
//   Rugger's corner     the cast bribe too; Rugger tries to cash his own bribe
//   The pots            every pot on the wall: what it holds, its votes, claim and refund
//                       countdowns
//   Your cut            what your revealed votes have earned: claim one, or a whole field's
//                       epochs in one go (bribeClaim / bribeClaimBatch)
//   Your tab            your own bribes, and what can come back to you (bribeRefund)
//   The books           what the tavern holds, the fees, the whitelist, the dust
//   The back room       the owner's settings: fee, minimums, whitelist
import { C } from "../../chain.js";
import { me, sendAs, view } from "../../game.js";
import { clear, h } from "../../ui.js";
import { live, refuse, now } from "../../screens/kit.js";
import { ensureSend, ethAmount, ethShortfall, ethText, seedOf } from "../../screens/farms/common.js";
import { flyTo, floatText, reveal, shake } from "../../engine/juice.js";
import { countdown, grid, meter, presets, rewards, say, stat, station, useCss, verb } from "../../engine/ui-game.js";
import { E18, ETH_ID, SEND_ID, amountInput, cname, compact, fmt, fmtE, goVerb, hopVerb, ownerDesk, pct, phoneTidy, readWei, timeVerb } from "./staking.js";
import { go } from "../../nav.js";

const FIELD_NAMES = ["", "North Field", "River Bend", "Hilltop Acre", "Old Orchard", "Windmill Patch", "Pumpkin Row", "Back Forty", "Sunflower Strip"];
const fieldName = (id) => `${FIELD_NAMES[Number(id)] ?? "Field"} (#${id})`;
const RUGGER = 2;
const DAVE = 4;
const sym = (tok) => (BigInt(tok) === ETH_ID ? "ETH" : "SEND");
const cur = (w, tok, d) => `${BigInt(tok) === ETH_ID ? fmtE(w, d ?? 4) : fmt(w, d ?? 2)} ${sym(tok)}`;
/** bribeDeposit with the fee the chain reports now as the most the depositor accepts. */
async function deposit(gauge, epoch, token, amount, extra = {}) {
  const fee = (await view("BribeViewFacet", "bribeConfig")).feeBps;
  return sendAs("BribeFacet", "bribeDeposit", [gauge, epoch, token, amount, fee], extra);
}
/**
 * North Field and River Bend: the two fields the world was seeded with (P.world.seeds.farm),
 * never assumed to be #1 and #2 (the testnet is shared), else the first two open gauges.
 */
async function twoFields() {
  const seeded = (seedOf("farm").fields ?? []).map((x) => BigInt(x));
  if (seeded.length >= 2) return seeded;
  const open = [...(await view("GaugeViewFacet", "gaugeList"))].filter((g) => g.active).map((g) => g.id);
  return open.length >= 2 ? open : [open[0] ?? 1n, open[0] ?? 1n];
}
/** This epoch if its ballots are still open, else the next one. */
async function openEpoch() {
  const e = await view("GaugeViewFacet", "gaugeCurrentEpoch");
  return (await view("BribeViewFacet", "bribeDepositOpen", [e])) ? e : e + 1n;
}

export default {
  hostWho: RUGGER,
  host: async () => {
    const mine = await view("BribeViewFacet", "bribeClaimablesOf", [me()]).catch(() => []);
    if (mine.length) return "Well, well. Your votes earned you something. Claim it before I change my mind. I can't change my mind. The contract won't let me.";
    return "Pull up a stool, friend. Everybody votes for something. I just make sure they vote for the RIGHT something.";
  },
  intro: [
    { who: RUGGER, text: "Rugger. Don't look at me like that. Bribes are completely legal here." },
    { who: RUGGER, text: "Anyone can put SEND or ETH on a field for an epoch. When the epoch is over, the voters who REVEALED a vote for that field split it by their veSEND." },
    { act: "wink", text: "Only sealed-then-revealed votes count here, and a pot needs 1,000 revealed veSEND on its field before anyone can claim it. If it never gets there, the briber gets it back two weeks later." },
  ],

  async ready() {
    const mine = await view("BribeViewFacet", "bribeClaimablesOf", [me()]).catch(() => []);
    return mine.length ? { count: mine.length, text: "Your revealed votes earned a bribe: claim it at the Bribe Tavern" } : null;
  },

  play(root) {
    useCss("css/play/bribe.css");
    useCss("css/play/staking.css"); // the owner's desk
    root.append(grid(bar(), corner(), cut(), pots(), tab(), books()), ownerDesk(backRoom()));
    phoneTidy(root);
  },
};

// --- the bar: post a bribe -------------------------------------------------------------------------------
function bar() {
  const st = { gauge: 1n, next: false, tok: SEND_ID };
  const amount = amountInput("100000", "Bribe", "How much to put on the field, in whole tokens (a fee goes to the treasury)");
  const pickers = h("div.stack");
  const board = live(async () => {
    const [cfg, gs, e] = await Promise.all([view("BribeViewFacet", "bribeConfig"), view("GaugeViewFacet", "gaugeList"), view("GaugeViewFacet", "gaugeCurrentEpoch")]);
    const [open0, minS, minE] = await Promise.all([view("BribeViewFacet", "bribeDepositOpen", [e]), view("BribeViewFacet", "bribeMinimumOf", [SEND_ID]), view("BribeViewFacet", "bribeMinimumOf", [ETH_ID])]);
    const act = [...gs].filter((g) => g.active);
    if (!act.some((g) => g.id === st.gauge)) st.gauge = act[0]?.id ?? 1n;
    if (!open0) st.next = true;
    const chip = (on, label, tip, onclick) => h("button.chip.btnlike", { type: "button", "aria-pressed": String(on), "data-tip": tip, onclick }, label);
    clear(
      pickers,
      h("small.pl-bribe-k", "On the field"),
      h("div.row", act.length ? act.map((g) => chip(g.id === st.gauge, `⛳ ${fieldName(g.id)}`, `Pay the voters who reveal votes for ${fieldName(g.id)}`, () => ((st.gauge = g.id), board.redraw()))) : h("span.dim", "No fields yet: the owner breaks ground at The Fields.")),
      h("div.stack", { "data-more": "" }, h("small.pl-bribe-k", "For the voters of"),
        h("div.row", chip(!st.next, `This epoch (${e})${open0 ? "" : ": closed"}`, open0 ? "Its ballots are still open (bribeDepositOpen)" : "Its ballots have closed (bribeDepositOpen says no)", () => ((st.next = false), board.redraw())), chip(st.next, `Next epoch (${e + 1n})`, "Always open (bribeDepositOpen)", () => ((st.next = true), board.redraw())))),
      h("small.pl-bribe-k", "Paid in"),
      h("div.row", chip(st.tok === SEND_ID, "🪙 SEND", "Pay in SEND", () => ((st.tok = SEND_ID), board.redraw())), chip(st.tok === ETH_ID, "Ξ ETH", "Pay in ETH (topped up from your wallet)", () => ((st.tok = ETH_ID), board.redraw()))),
    );
    return h(
      "div.pl-bribe-chalk",
      { "data-tip": "bribeConfig and bribeMinimumOf, chalked up" },
      h("b.display", "Today's specials"),
      h("span", `House cut: ${pct(cfg.feeBps)} of every bribe, kept by the treasury`),
      h("span", `Smallest bribe: ${fmt(minS)} SEND or ${fmtE(minE, 4)} ETH`),
      h("span", `Claims need ${compact(cfg.claimQuorum)} revealed veSEND on the field`),
    );
  });
  return station({
    icon: "🍺",
    title: "The bar",
    desc: "Put SEND or ETH on a field for one epoch's voters. When the epoch is over, everyone who revealed a vote for that field splits it by their veSEND.",
    wide: true,
    glow: true,
    children: [h("div.pl-bribe-bar", board, h("div.stack", pickers, h("label.field", "How much", amount), presets(amount, [["10K", "10000"], ["100K", "100000"], ["1M", "1000000"], [`${ethText(0.01)} ETH`, () => ((st.tok = ETH_ID), board.redraw(), ethText(0.01))]])))],
    actions: [
      live(async () => {
        // The bar's main verb can always succeed now: your cut first, then a field to bribe, then the bribe.
        const [mine, gs] = await Promise.all([view("BribeViewFacet", "bribeClaimablesOf", [me()]), view("GaugeViewFacet", "gaugeList")]);
        if (mine.length) {
          const c = mine[0];
          return verb(`Claim your cut: ${[...c.tokens].map((tk, i) => cur(c.amounts[i], tk, 2)).join(" + ")}`, `bribeClaim(${c.epoch}, ${c.gauge}): your share of the bribes on ${fieldName(c.gauge)} in epoch ${c.epoch}, by your revealed veSEND`, () => sendAs("BribeFacet", "bribeClaim", [c.epoch, c.gauge], { label: `Claim the bribe on ${fieldName(c.gauge)}` }), { icon: "🧺", big: true, kind: "gold", step: "f-bribe", fn: "BribeFacet.bribeClaim", xp: 30, quest: "claim", sound: "cashout", done: "Bribe claimed", win: true, fly: { icon: "🪙", to: "#hud-send", count: 12 } });
        }
        if (![...gs].some((g) => g.active)) return goVerb("Break ground at The Fields", "Bribes go on a field's voters, and there is no open field yet. The owner breaks ground (farmAdd) at The Fields.", "farm", { step: "f-bribe" });
        return verb("Pay the voters", "bribeDeposit(gauge, epoch, token, amount, maxFeeBps): moves your SEND or ETH into that field's pot for that epoch; the fee goes to the treasury. SEND short in your vault is deposited from your wallet first; ETH short is sent from your wallet with the call.", async () => {
        const a = readWei(amount, "Bribe");
        const e = await view("GaugeViewFacet", "gaugeCurrentEpoch");
        const epoch = st.next ? e + 1n : e;
        if (st.tok === SEND_ID) await ensureSend(a);
        return deposit(st.gauge, epoch, st.tok, a, { value: st.tok === ETH_ID ? await ethShortfall(a) : 0n, label: `Bribe ${fieldName(st.gauge)} for epoch ${epoch}` });
      }, {
        icon: "🤑", big: true, step: "f-bribe", fn: "BribeFacet.bribeDeposit", xp: 25, sound: "coin", done: "Bribe slid across the bar",
        after: (r, b) => {
          const e = r?.logs?.find((l) => l.name === "BribeDeposited")?.args;
          const wall = document.querySelector(".pl-bribe-pots");
          if (wall) flyTo(b, wall, { icon: BigInt(e?.token ?? SEND_ID) === ETH_ID ? "💎" : "🪙", count: 8 });
          if (e) floatText(b, `−${cur(e.fee, e.token)} house cut`, { kind: "loss" });
        },
      });
      }, "div.pl-staking-lead"),
    ],
  });
}

// --- Rugger's corner: the cast bribe too --------------------------------------------------------------------
function corner() {
  return station({
    icon: "🦹",
    title: "Rugger's corner",
    desc: "The cast pay for votes too. Reveal a vote for a field they bribed, and when the epoch ends, part of their money is yours.",
    children: [say(RUGGER, "River Bend. Vote River Bend. A hundred thousand SEND says you'll like it there."), say(DAVE, "I just want the North Field to do well. Here's a little ETH for whoever agrees.")],
    actions: [
      verb("Rugger bribes", "Rugger calls bribeDeposit from his own account: 100,000 SEND on River Bend (the second field) for the open epoch (topped up from his wallet first)", async () => {
        const from = C.accounts[RUGGER];
        const [, river] = await twoFields();
        await ensureSend(100_000n * E18, from);
        return deposit(river, await openEpoch(), SEND_ID, 100_000n * E18, { from, label: `${cname(RUGGER)} bribes ${fieldName(river)}` });
      }, { icon: "💰", fn: "BribeFacet.bribeDeposit", xp: 10, sound: "coin", done: "Rugger put SEND on River Bend", fx: "coins" }),
      verb("Diamond Dave bribes", `Diamond Dave calls bribeDeposit from his own account: ${ethText(0.01)} ETH on North Field (the first field) for the open epoch, sent from his wallet`, async () => {
        const from = C.accounts[DAVE];
        const [north] = await twoFields();
        const a = ethAmount(0.01);
        return deposit(north, await openEpoch(), ETH_ID, a, { from, value: await ethShortfall(a, from), label: `${cname(DAVE)} bribes ${fieldName(north)} in ETH` });
      }, { icon: "💎", kind: "ghost", fn: "BribeFacet.bribeDeposit", xp: 10, sound: "gem", done: "Diamond Dave put ETH on North Field", fx: "gems" }),
      verb("Rugger cashes his own", "Rugger calls bribeClaim on his own River Bend pot for the last epoch. He revealed no vote there, and a depositor may not claim his own bribe: the tavern refuses.", async () => {
        const [e, [, river]] = await Promise.all([view("GaugeViewFacet", "gaugeCurrentEpoch"), twoFields()]);
        return sendAs("BribeFacet", "bribeClaim", [e > 0n ? e - 1n : 0n, river], { from: C.accounts[RUGGER], label: "🦹 Rugger tries to cash his own bribe" });
      }, { icon: "🙅", kind: "danger", expectRevert: true, revertText: "The barkeep says no", xp: 10, after: () => shake(undefined, 5, 260) }),
    ],
  });
}

// --- your cut: claims ------------------------------------------------------------------------------------------
function cut() {
  let lastField = 1n;
  const body = live(async () => {
    const [list, e] = await Promise.all([view("BribeViewFacet", "bribeClaimablesOf", [me()]), view("GaugeViewFacet", "gaugeCurrentEpoch")]);
    if (!list.length) return h("div.pl-bribe-empty", h("span", { "aria-hidden": "true" }, "🍻"), h("p", `Nothing to claim yet. Seal a vote at the Town Hall for a bribed field, reveal it in the epoch's last day, and come back once the epoch (${e}) is over.`));
    lastField = list[0].gauge;
    return h(
      "div.stack",
      [...list].map((c) =>
        h(
          "div.pl-bribe-claim",
          h("span.pl-bribe-mug", { "aria-hidden": "true" }, "🍺"),
          h("div.stack.pl-bribe-claim-t", h("b", `${fieldName(c.gauge)}, epoch ${c.epoch}`), h("span", [...c.tokens].map((tk, i) => cur(c.amounts[i], tk, 4)).join(" + "))),
          verb("Claim", `bribeClaim(${c.epoch}, ${c.gauge}): your share of every bribe on that field for that epoch, by your revealed veSEND`, () => sendAs("BribeFacet", "bribeClaim", [c.epoch, c.gauge], { label: `Claim the bribe on ${fieldName(c.gauge)}` }), {
            icon: "🧺", kind: "gold", fn: "BribeFacet.bribeClaim", xp: 30, quest: "claim", sound: "cashout", done: "Bribe claimed", win: true,
            fly: { icon: "🪙", to: "#hud-send", count: 10 },
            after: async (r) => {
              const got = (r?.logs ?? []).filter((l) => l.name === "BribeClaimed").map((l) => cur(l.args.amount, l.args.token, 4));
              if (got.length) await reveal({ title: "Your cut", subtitle: got.join(" + "), icon: "💰", rarity: "epic", note: `From the voters' pot on ${fieldName(c.gauge)}, epoch ${c.epoch}.` });
            },
          }),
        ),
      ),
    );
  });
  return station({
    icon: "🧺",
    title: "Your cut",
    desc: "What your revealed votes have earned. Claims open once the epoch's reveals are over.",
    children: [body],
    actions: [
      verb("Claim every epoch", "bribeClaimBatch(0, current epoch, field): claims your share on that field for every finished epoch in one go, skipping any that don't qualify", async () => {
        const e = await view("GaugeViewFacet", "gaugeCurrentEpoch");
        if (e === 0n) throw refuse("No epoch has finished yet.");
        return sendAs("BribeFacet", "bribeClaimBatch", [0n, e, lastField], { label: `Claim every bribe on ${fieldName(lastField)}` });
      }, { icon: "🧺", kind: "ghost", fn: "BribeFacet.bribeClaimBatch", xp: 20, quest: "claim", sound: "cashout", done: "Every bribe claimed", fly: { icon: "🪙", to: "#hud-send", count: 12 } }),
      hopVerb("To the claims", "Time machine: jumps to just after this epoch's reveals are over, when its bribes can be claimed", async () => {
        const [e, cfg] = await Promise.all([view("GaugeViewFacet", "gaugeCurrent"), view("GaugeViewFacet", "gaugeConfig")]);
        return Number(e.start) + Number(cfg.epochDuration) + Number(cfg.revealGrace);
      }, { pad: 5, done: "The epoch is over" }),
      verb("Vote at the Town Hall", "Walks to the Town Hall, where votes are sealed and revealed", async () => true, { icon: "🗳️", kind: "ghost", after: () => (go("loc/gauge")) }),
    ],
  });
}

// --- the pots on the wall ------------------------------------------------------------------------------------
function pots() {
  const body = live(async () => {
    const [n, e, t, cfg] = await Promise.all([view("BribeViewFacet", "bribeCount"), view("GaugeViewFacet", "gaugeCurrentEpoch"), now(), view("BribeViewFacet", "bribeConfig")]);
    if (!n) return h("p.dim", "The wall is bare. No bribe has been posted yet.");
    const out = [];
    for (let i = n - 1n; i >= 0n && out.length < 8; i--) {
      const p = await view("BribeViewFacet", "bribeAt", [i]);
      const when = p.epoch === e ? "this epoch" : p.epoch > e ? "next epoch" : `epoch ${p.epoch}`;
      const q = Math.min(100, (Number(p.revealedVotes / 10n ** 15n) / Math.max(1, Number(cfg.claimQuorum / 10n ** 15n))) * 100);
      out.push(
        h(
          `article.pl-bribe-pot${p.quorumMet ? ".met" : ""}`,
          h("div.row.between", h("b.display", fieldName(p.gauge)), h("span.chip", { "data-tip": `Epoch ${p.epoch}` }, when)),
          h("div.pl-bribe-coins", [...p.tokens].map((tk, k) => h("span", { "data-tip": `${cur(p.claimed[k], tk, 4)} of it claimed so far` }, BigInt(tk) === ETH_ID ? "💎 " : "🪙 ", cur(p.amounts[k], tk)))),
          meter({ label: "Revealed votes", value: q, max: 100, kind: p.quorumMet ? "green" : "gold", text: `${compact(p.revealedVotes)} / ${compact(cfg.claimQuorum)} veSEND`, tip: "Voters are paid pro rata to revealed veSEND on this field; claims need the quorum" }),
          h(
            "div.row",
            Number(p.claimOpensAt) > t ? countdown(Number(p.claimOpensAt), { prefix: "Claims open in", ready: "Claims open", tip: "When the epoch's reveals are over" }) : h("span.chip.green", { "data-tip": "The epoch is final" }, "Claims open"),
            p.quorumMet ? null : Number(p.refundOpensAt) > t ? countdown(Number(p.refundOpensAt), { prefix: "Refunds in", ready: "Refunds open", tip: "Under quorum: the briber takes it back 14 days after the epoch" }) : h("span.chip.gold", { "data-tip": "Under quorum: the briber may take it back" }, "Refundable"),
            p.depositOpen ? h("span.chip.ice", { "data-tip": "More can still be added" }, "Still taking bribes") : null,
          ),
        ),
      );
    }
    return h("div.pl-bribe-pots", out);
  });
  return station({ icon: "🪧", title: "The pots on the wall", desc: "Every pot posted, newest first: what it holds, how many revealed votes back it, and when it pays.", wide: true, children: [body] });
}

// --- your tab: your bribes and refunds ------------------------------------------------------------------------
function tab() {
  const body = live(async () => {
    const [n, t] = await Promise.all([view("BribeViewFacet", "bribeCount"), now()]);
    const rows = [];
    for (let i = 0n; i < n && i < 40n; i++) {
      const p = await view("BribeViewFacet", "bribeAt", [i]);
      for (const tk of p.tokens) {
        const dep = await view("BribeViewFacet", "bribeDepositOf", [p.epoch, p.gauge, tk, me()]);
        if (!dep) continue;
        const back = await view("BribeViewFacet", "bribeRefundable", [p.epoch, p.gauge, tk, me()]);
        rows.push(
          h(
            "div.pl-bribe-tabrow",
            h("span", `${cur(dep, tk)} on ${fieldName(p.gauge)}, epoch ${p.epoch}`, h("br"), h("small.dim", back ? `${cur(back, tk)} can come back to you now` : p.quorumMet ? "the revealed voters' to claim" : Number(p.refundOpensAt) > t ? "under quorum so far" : "nothing to refund")),
            back
              ? verb("Take it back", `bribeRefund(${p.epoch}, ${p.gauge}, ${sym(tk)}): returns what bribeRefundable shows: a pot under quorum, or your own revealed votes' share of your own bribe`, () => sendAs("BribeFacet", "bribeRefund", [p.epoch, p.gauge, tk], { label: `Refund a bribe on ${fieldName(p.gauge)}` }), { icon: "↩️", kind: "ghost", fn: "BribeFacet.bribeRefund", xp: 10, sound: "purse", done: "Bribe refunded", fly: { icon: "🪙", to: "#hud-send", count: 6 } })
              : null,
          ),
        );
      }
    }
    return rows.length ? h("div.stack", rows) : h("p.dim", "You haven't bought anyone a drink yet.");
  });
  return station({
    icon: "🧾",
    title: "Your tab",
    desc: "Your own bribes. A pot that never reaches the quorum comes back to you 14 days after its epoch; if you revealed votes on your own pot, that share comes back too.",
    children: [body],
    actions: [verb("Take it back", "bribeRefund(epoch, gauge, token): only for what bribeRefundable shows; until then the tavern refuses", async () => {
      const n = await view("BribeViewFacet", "bribeCount");
      if (!n) throw refuse("You have no bribe on the wall.");
      const p = await view("BribeViewFacet", "bribeAt", [n - 1n]);
      return sendAs("BribeFacet", "bribeRefund", [p.epoch, p.gauge, p.tokens[0] ?? SEND_ID], { label: "Ask for the newest bribe back" });
    }, { icon: "↩️", kind: "ghost", fn: "BribeFacet.bribeRefund", xp: 10, done: "Bribe refunded" }), timeVerb(7 * 86400, "+7 days")],
  });
}

// --- the books -------------------------------------------------------------------------------------------------
function books() {
  const body = live(async () => {
    const [n, hs, he, fs, fe, wS, wE, e] = await Promise.all([view("BribeViewFacet", "bribeCount"), view("BribeViewFacet", "bribeHeld", [SEND_ID]), view("BribeViewFacet", "bribeHeld", [ETH_ID]), view("BribeViewFacet", "bribeFeesPaid", [SEND_ID]), view("BribeViewFacet", "bribeFeesPaid", [ETH_ID]), view("BribeViewFacet", "bribeIsWhitelisted", [SEND_ID]), view("BribeViewFacet", "bribeIsWhitelisted", [ETH_ID]), view("GaugeViewFacet", "gaugeCurrentEpoch")]);
    const [, river] = await twoFields();
    const [potNow, dust, mine] = await Promise.all([view("BribeViewFacet", "bribePot", [e, river]), view("BribeViewFacet", "bribeDustOf", [e > 0n ? e - 1n : 0n, river, SEND_ID]), view("BribeViewFacet", "bribeClaimable", [me(), e > 0n ? e - 1n : 0n, river])]);
    return h(
      "div.stack",
      h(
        "div.pl-bribe-stats",
        stat({ label: "Held", value: compact(hs), unit: "SEND", icon: "🪙", tip: `bribeHeld: ${fmt(hs, 2)} SEND and ${fmtE(he, 4)} ETH waiting in pots` }),
        stat({ label: "House cut", value: compact(fs), unit: "SEND", icon: "🏦", kind: "gold", tip: `bribeFeesPaid: ${fmt(fs, 2)} SEND and ${fmtE(fe, 4)} ETH to the treasury` }),
        stat({ label: "Pots", value: String(n), icon: "🪧", tip: "bribeCount" }),
      ),
      rewards([
        { icon: wS ? "✅" : "⛔", text: `SEND ${wS ? "accepted" : "refused"}`, kind: wS ? "green" : "" },
        { icon: wE ? "✅" : "⛔", text: `ETH ${wE ? "accepted" : "refused"}`, kind: wE ? "green" : "" },
      ]),
      h("small.dim", `${fieldName(river)} this epoch: ${[...potNow.tokens].map((tk, k) => cur(potNow.amounts[k], tk)).join(" + ") || "no bribe"}, deposits ${potNow.depositOpen ? "open" : "closed"} (bribePot). Last epoch there: ${fmt(dust, 2)} SEND still in the pot, unclaimed shares and rounding dust (bribeDustOf); yours to claim ${[...mine.amounts].map((a, k) => cur(a, mine.tokens[k])).join(" + ") || "nothing"} (bribeClaimable).`),
    );
  });
  return station({ icon: "📒", title: "The books", desc: "What the tavern holds for voters, what the house has kept, and which coins it takes.", children: [body] });
}

// --- the back room: the owner's settings ---------------------------------------------------------------------
function backRoom() {
  const fee = h("input", { type: "number", min: 1, max: 500, step: 1, value: "300", "aria-label": "Fee in basis points", "data-tip": "The house cut in basis points: 1 to 500 (5%)" });
  const min = amountInput("10000", "Minimum", "The smallest bribe for the chosen coin: SEND up to 10,000,000, ETH up to 1");
  let tok = SEND_ID;
  const tokSel = h("select", { "aria-label": "Coin", "data-tip": "Which coin the minimum and whitelist apply to" }, h("option", { value: "2" }, "SEND"), h("option", { value: "1" }, "ETH"));
  tokSel.addEventListener("change", () => (tok = BigInt(tokSel.value)));
  return station({
    icon: "🚪",
    title: "The back room",
    desc: "The landlord's settings. Only the diamond's owner may change them; anyone else is shown the door by the contract.",
    children: [h("div.pl-bribe-two", h("label.field", "House cut (bps)", fee), h("label.field", "Coin", tokSel)), h("label.field", "Minimum bribe", min)],
    actions: [
      verb("Set the house cut", "bribeSetFee(feeBps): 1 to 500 basis points, taken at deposit. Only the owner may.", () => sendAs("BribeAdminFacet", "bribeSetFee", [BigInt(Math.floor(Number(fee.value) || 0))]), { icon: "🏦", kind: "ghost", fn: "BribeAdminFacet.bribeSetFee", xp: 10, done: "House cut set" }),
      verb("Set the minimum", "bribeSetMinAmount(token, amount). Only the owner may.", () => sendAs("BribeAdminFacet", "bribeSetMinAmount", [tok, readWei(min, "Minimum")]), { icon: "📏", kind: "ghost", fn: "BribeAdminFacet.bribeSetMinAmount", xp: 10, done: "Minimum set" }),
      verb("Serve this coin", "bribeSetWhitelist(token, true): only SEND and ETH can ever be served. Only the owner may.", () => sendAs("BribeAdminFacet", "bribeSetWhitelist", [tok, true]), { icon: "✅", kind: "ghost", fn: "BribeAdminFacet.bribeSetWhitelist", xp: 10, done: "Coin served" }),
      verb("Refuse this coin", "bribeSetWhitelist(token, false): no new bribes in it. Only the owner may.", () => sendAs("BribeAdminFacet", "bribeSetWhitelist", [tok, false]), { icon: "⛔", kind: "ghost", fn: "BribeAdminFacet.bribeSetWhitelist", xp: 10, done: "Coin refused" }),
    ],
  });
}
