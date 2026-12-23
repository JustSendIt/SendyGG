// The Pocket (Sendling Isle; module sendlingPocket): ERC-20s a Sendling carries, played
// (contracts/sendlings/SENDLINGPOCKET.md).
//   Your Sendling's pocket   the Sendling you play as (or any you hold): every token in it, and whether your Send ID
//                            may move it now (only the Send ID holding the Sendling may)
//   Put in, take out         a deposit pulls from your wallet (approve the pocket contract, never the diamond) and
//                            credits what arrived (a fee-on-transfer token credits its net); a withdrawal goes to the
//                            wallet holding the Sendling and debits what actually left
//   The books                every Sendling's amount of a token against what the pocket contract holds of it
//   👑 Owner's desk          the stranded surplus (sent to the pocket directly) to the treasury
// Both moves are your wallet's own signature, never relayed: an ERC-20 leaves a wallet only on that wallet's own
// approval. The pocket goes with its Sendling (a sale, a gift); a Send-off waits until it is empty.
import { call, formatUnits, parseUnits } from "../../chain.js";
import { G, me, sendAs, view } from "../../game.js";
import { P } from "../../state.js";
import { h } from "../../ui.js";
import { refuse } from "../../screens/kit.js";
import { burst } from "../../engine/juice.js";
import { grid, rewards, station, useCss, verb } from "../../engine/ui-game.js";
import { RH, onRh, rhJoined } from "../../sendrh/rh.js";
import { fold, live, needJoin, rhBar, rhNow, short } from "./idoffice.js";
import { mustConfirm } from "../../screens/forge.js";
import { forfeitAllowed, forfeitWords, withdrawDryRun } from "../../meta/sendlings/data.js";
import { num as n } from "../../helpers.js";

const PK = "SendlingPocketFacet";
const hasPocket = () => Boolean(P.world?.modules?.sendlingPocket);
const serialOf = (id) => Number(BigInt(id ?? 0) & 0xffffffffffffffffn);
const sendlingIdOf = (serial) => (6n << 248n) | (7_777_777n << 64n) | BigInt(serial);
const ownerTag = { text: "👑 Owner only", kind: "gold", tip: "Anyone else is refused by the contract (NotContractOwner)" };
const pick = { serial: null, ff: "" };

/** Any standard ERC-20's symbol, decimals, and a wallet's balance and allowance to `spender` (the stand-in's ABI). */
async function facts(token, who = me(), spender = null) {
  const c = (fn, args = []) => call(token, "MockSendToken", fn, args).catch(() => null);
  const [symbol, decimals, balance, allowed] = await Promise.all([c("symbol"), c("decimals"), who ? c("balanceOf", [who]) : null, who && spender ? c("allowance", [who, spender]) : null]);
  return { symbol: symbol ?? "?", decimals: decimals == null ? 18 : n(decimals), balance: BigInt(balance ?? 0), allowed: BigInt(allowed ?? 0) };
}

/** The Sendling picked: the number typed, else the one you play as. */
async function sendlingNow() {
  if (pick.serial == null && RH.account) {
    const active = await view("SendlingViewFacet", "sendlingActiveOf", [BigInt(RH.account)]).catch(() => 0n);
    if (BigInt(active)) pick.serial = serialOf(active);
  }
  if (pick.serial == null) return null;
  const id = sendlingIdOf(pick.serial);
  const mine = RH.account ? Boolean(await view(PK, "sendlingPocketMayUse", [id, BigInt(RH.account)])) : false;
  return { serial: pick.serial, id, mine };
}

export default {
  hostWho: "sendy",
  host: () => (rhJoined() ? "The Pocket! Your Sendling can carry ERC-20s: they sit in its own pocket contract, never in the diamond, and go wherever your Sendling goes." : "A Sendling's pocket belongs to the Send ID holding it: get a Send ID at the ID Office, then a Sendling at the Hatchery."),
  intro: [
    { who: "sendy", text: "Approve the pocket contract, not the diamond, then put tokens in. What arrives is what counts, even if the token keeps a fee." },
    { act: "point", text: "Only the Send ID holding the Sendling may put in or take out, always from its own wallet. Taking out still works while the Pocket is paused, so nothing is ever stuck." },
  ],

  play(root, ctx) {
    useCss("css/play/idoffice.css");
    useCss("css/play/wardrobe.css");
    const cleanups = [];
    if (!hasPocket()) {
      root.append(h("p.dim", "This world's diamond has no Pocket module (sendlingPocket)."));
      return;
    }
    const tokenIn = h("input", { type: "text", value: P.world?.contracts?.MockSendToken ?? "", placeholder: "0x… an ERC-20's address", autocomplete: "off", spellcheck: "false", "aria-label": "Token address", "data-tip": "Any ERC-20's address. The practice world's $SEND stand-in (a 1% fee on every transfer) is filled in." });
    const amountIn = h("input", { type: "text", value: "100", inputmode: "decimal", autocomplete: "off", "aria-label": "Amount", "data-tip": "Whole tokens (the token's own decimals are read for you)" });
    const serialIn = h("input", { type: "number", min: 1, step: 1, "aria-label": "Sendling number", "data-tip": "The number of the Sendling whose pocket to look in (yours: the one you play as)" });
    // giving a token up (#9 of the f4d8199 check) never uses the Token box: it picks from the pocket's own list
    const ffSel = h("select", { "aria-label": "Token to give up", "data-tip": "A token in this Sendling's pocket that won't come out (paused, blocking the pocket, keeping a residue): only such a token can be given up", onchange: () => (pick.ff = ffSel.value) }, h("option", { value: "" }, "pick a token that won't come out…"));
    const fillFf = (rows) => {
      if (pick.ff && !rows.some((r) => r.token.toLowerCase() === pick.ff.toLowerCase())) pick.ff = "";
      ffSel.replaceChildren(h("option", { value: "" }, rows.length ? "pick a token that won't come out…" : "the pocket is empty"), ...rows.map((r) => h("option", { value: r.token, selected: r.token.toLowerCase() === pick.ff.toLowerCase() }, `${formatUnits(r.amount, r.f.decimals)} ${r.f.symbol} · ${r.token}`)));
    };
    const token = () => {
      const t = String(tokenIn.value).trim();
      if (!/^0x[0-9a-fA-F]{40}$/.test(t)) throw refuse("Type the token's address: 0x and 40 hex digits.");
      return t;
    };
    const amount = async (f) => {
      let v;
      try {
        v = parseUnits(String(amountIn.value || "0").replace(/[, _]/g, "").trim(), f.decimals);
      } catch {
        throw refuse(`"${amountIn.value}" is not an amount.`);
      }
      if (v <= 0n) throw refuse("How much? Above 0.");
      return v;
    };
    const needMine = async () => {
      if (!rhJoined()) throw refuse("Join first: a pocket belongs to the Send ID holding the Sendling.");
      const sl = await sendlingNow();
      if (!sl) throw refuse("You play as no Sendling yet: adopt one at the Hatchery, or type a Sendling's number above.");
      if (!sl.mine) throw refuse(`Sendling #${sl.serial} isn't held by your Send ID right now (listed, rented out or someone else's): only its holder moves its pocket.`);
      return sl;
    };

    const board = live(async () => {
      await rhNow();
      if (!rhJoined()) return needJoin(ctx, "A Sendling's pocket");
      const sl = await sendlingNow();
      if (sl && !serialIn.value) serialIn.value = String(sl.serial);
      if (!sl) return h("p.dim", "You play as no Sendling yet: adopt one at the Hatchery first (or type a Sendling's number).");
      const [list, cfg] = await Promise.all([view(PK, "sendlingPocketOf", [sl.id]), view(PK, "sendlingPocketConfig")]);
      const rows = await Promise.all([...list].map(async (r) => ({ token: r.token ?? r[0], amount: BigInt(r.amount ?? r[1]), f: await facts(r.token ?? r[0], null) })));
      fillFf(sl.mine ? rows : []);
      return h(
        "div.stack",
        rewards(
          [
            { icon: "🧸", text: `Sendling #${sl.serial}`, kind: sl.mine ? "green" : "" },
            { icon: "👛", text: `${rows.length} of ${n(cfg.maxTokens)} tokens`, kind: rows.length ? "gold" : "" },
            { icon: sl.mine ? "✅" : "🚫", text: sl.mine ? "Your Send ID holds it" : "Not yours to move now" },
            cfg.paused ? { icon: "⏸️", text: "Paused: taking out still works", kind: "red" } : null,
          ].filter(Boolean),
        ),
        rows.length ? h("div.stack.pl-pocket-rows", rows.map((r) => h("p", { "data-tip": `${r.token}: anyone can make a token with any name, so its address is what tells them apart` }, h("b", formatUnits(r.amount, r.f.decimals)), ` ${r.f.symbol} `, h("code.dim", r.token)))) : h("p.dim", "Empty: put an ERC-20 in and it travels with the Sendling."),
        h("small.dim.pl-pocket-contract", `The pocket contract: ${cfg.pocket}. Approve it (not the diamond) to put tokens in.`),
      );
    });

    const pocketSt = station({
      icon: "👛",
      title: "Your Sendling's pocket",
      desc: "Every ERC-20 the Sendling carries. The tokens sit in the pocket contract, never the diamond; the books are kept per Sendling, so a sale or a gift hands the pocket over with it.",
      wide: true,
      children: [h("div.row", h("label.field", "Sendling #", serialIn), h("button.chip.btnlike", { type: "button", "data-tip": "Look in this Sendling's pocket", onclick: () => ((pick.serial = Math.floor(n(serialIn.value)) || null), board.redraw()) }, "Look")), board],
      actions: [
        verb(
          "Read the pocket",
          "sendlingPocketOf(id), sendlingPocketTokenCount(id), sendlingPocketConfig() and sendlingPocketMayUse(id, you). Free reads.",
          async () => {
            const sl = await sendlingNow();
            if (!sl) throw refuse("Adopt a Sendling first, or type one's number.");
            const [, count] = await Promise.all([view(PK, "sendlingPocketOf", [sl.id]), view(PK, "sendlingPocketTokenCount", [sl.id]), view(PK, "sendlingPocketConfig"), view(PK, "sendlingPocketMayUse", [sl.id, BigInt(RH.account || 0)])]);
            return n(count);
          },
          { icon: "🔎", kind: "ghost", fn: ["SendlingPocketFacet.sendlingPocketOf", "SendlingPocketFacet.sendlingPocketTokenCount", "SendlingPocketFacet.sendlingPocketConfig", "SendlingPocketFacet.sendlingPocketMayUse"], done: "Read", float: (k) => `${k} tokens`, floatKind: "info", after: () => board.redraw() },
        ),
      ],
    });

    const moveSt = station({
      icon: "💱",
      title: "Put in, take out",
      desc: "Your wallet signs these (never relayed). Putting in approves the pocket contract for exactly that much when needed, then pulls it from your wallet; what arrived is credited. Taking out sends it to the wallet holding the Sendling. A token that won't come out can be given up, so the Sendling can still be sent off.",
      wide: true,
      glow: true,
      children: [h("div.row", h("label.field", "Which coin (its address)", tokenIn), h("label.field", "Amount", amountIn)), h("div.row", { "data-more": "" }, h("label.field", "Give up (from its pocket)", ffSel))],
      actions: [
        verb(
          "Put in",
          "sendlingPocketDeposit(id, token, amount): from your wallet into the Sendling's pocket (it approves the pocket contract first when needed). Earns XP once a day.",
          async () => {
            const sl = await needMine();
            const t = token();
            const cfg = await view(PK, "sendlingPocketConfig");
            if (cfg.paused) throw refuse("The Pocket is paused: nothing goes in until the owner unpauses it (taking out still works).");
            const f = await facts(t, me(), cfg.pocket);
            const v = await amount(f);
            if (f.balance < v) throw refuse(`Your wallet holds ${formatUnits(f.balance, f.decimals)} ${f.symbol}.`);
            if (f.allowed < v) await sendAs("MockSendToken", "approve", [cfg.pocket, v], { to: t, label: `👛 Let the pocket take ${amountIn.value} ${f.symbol}` });
            return sendAs(PK, "sendlingPocketDeposit", [sl.id, t, v], { label: `👛 ${amountIn.value} ${f.symbol} into the pocket` });
          },
          { icon: "⬇️", big: true, kind: "primary", fn: "SendlingPocketFacet.sendlingPocketDeposit", xp: 8, done: "In the pocket", after: (r, b) => (burst(b, { kind: "coins", count: 16 }), board.redraw()) },
        ),
        verb(
          "Take out",
          "sendlingPocketWithdraw(id, token, amount): from the pocket to the wallet holding the Sendling (open while paused).",
          async () => {
            const sl = await needMine();
            const t = token();
            const f = await facts(t, null);
            const v = await amount(f);
            const have = BigInt(await view(PK, "sendlingPocketBalance", [sl.id, t]));
            if (have < v) throw refuse(`The pocket holds ${formatUnits(have, f.decimals)} ${f.symbol}.`);
            return sendAs(PK, "sendlingPocketWithdraw", [sl.id, t, v], { label: `👛 ${amountIn.value} ${f.symbol} out of the pocket` });
          },
          { icon: "⬆️", kind: "gold", fn: "SendlingPocketFacet.sendlingPocketWithdraw", xp: 4, done: "Taken out", after: () => board.redraw() },
        ),
        verb(
          "Give it up",
          "sendlingPocketForfeit(id, token): only for a token in the pocket that won't come out (paused, blocking the pocket, keeping a residue), which would otherwise block the Send-off for good. Pick it from the pocket's list; the game first asks the chain whether taking all of it out would work (a free dry run) and offers this only when it wouldn't, then asks you to confirm the token's address and the exact amount. All of it leaves the Sendling's books, the tokens stay in the pocket contract and the owner may sweep them. Your wallet signs it (never relayed); open while paused. It can't be undone.",
          async () => {
            const sl = await needMine();
            const t = pick.ff;
            if (!t) throw refuse("Pick the token to give up from the pocket's list (only one that won't come out).");
            const have = BigInt(await view(PK, "sendlingPocketBalance", [sl.id, t]));
            if (!have) throw refuse("The pocket holds none of that token.");
            const f = await facts(t, null);
            const amount = formatUnits(have, f.decimals);
            // R29 of the c0b2dc9 check: only the chain's refusal opens it; a read that couldn't run says so and stops
            const dry = await withdrawDryRun(() => call(G.diamond, PK, "sendlingPocketWithdraw", [sl.id, t, have], me())).catch((e) => {
              throw refuse(e.message);
            });
            if (!forfeitAllowed(dry, have)) throw refuse(`That token comes out: take it out instead (a dry run of taking all ${amount} ${f.symbol} out works). Giving up is only for a token that won't.`);
            await mustConfirm({ ...forfeitWords({ token: t, amount, base: have, symbol: f.symbol }), ok: "Give it up" });
            return sendAs(PK, "sendlingPocketForfeit", [sl.id, t], { label: `🗑️ Give up ${amount} ${f.symbol} in the pocket` });
          },
          { icon: "🗑️", kind: "danger", fn: "SendlingPocketFacet.sendlingPocketForfeit", done: "Given up", after: () => ((pick.ff = ""), board.redraw()) },
        ),
        verb(
          "How much of this token?",
          "sendlingPocketBalance(id, token): what the Sendling's pocket holds of it. Free read.",
          async () => {
            const sl = await sendlingNow();
            if (!sl) throw refuse("Adopt a Sendling first.");
            const t = token();
            const f = await facts(t, null);
            return `${formatUnits(await view(PK, "sendlingPocketBalance", [sl.id, t]), f.decimals)} ${f.symbol}`;
          },
          { icon: "🔎", kind: "ghost", fn: "SendlingPocketFacet.sendlingPocketBalance", done: "Read", float: (s) => s, floatKind: "info" },
        ),
      ],
    });

    const booksSt = station({
      icon: "📒",
      title: "The books",
      desc: "Every Sendling's amount of a token together, against what the pocket contract really holds of it. More held than booked is stranded: someone sent tokens to the pocket directly.",
      actions: [
        verb(
          "Read the books",
          "sendlingPocketBooks(token): booked (every Sendling's together) and held (the pocket contract's balance). Free read.",
          async () => {
            const t = token();
            const [booked, held] = await view(PK, "sendlingPocketBooks", [t]);
            const f = await facts(t, null);
            return `booked ${formatUnits(booked, f.decimals)} · held ${formatUnits(held, f.decimals)} ${f.symbol}`;
          },
          { icon: "📒", kind: "ghost", fn: "SendlingPocketFacet.sendlingPocketBooks", done: "Read", float: (s) => s, floatKind: "info" },
        ),
      ],
    });

    const sweepMaxIn = h("input", { type: "text", value: "0", inputmode: "numeric", autocomplete: "off", "aria-label": "Most to sweep, in the token's base units", "data-tip": "In the token's base units (no decimals); 0 sweeps all that is stranded" });
    const sweepMax = {
      read: () => {
        const v = sweepMaxIn.value.trim().replace(/[,_]/g, "");
        if (!/^\d+$/.test(v)) throw refuse("Give the most to sweep as a whole number of base units (0 for all).");
        return BigInt(v);
      },
    };
    const sweepSt = station({
      icon: "🧹",
      title: "Stranded tokens",
      desc: "What sits in the pocket contract of a token beyond every Sendling's books (sent to it directly, never deposited, or given up) goes to the treasury, up to the most you set. The pocket must still hold every Sendling's share afterwards, or the sweep is refused: for a token that takes a fee on top of a transfer, sweep the stranded amount minus the fee. Rebasing tokens are the depositor's own risk: growth above the books reads as stranded and is swept to the treasury, and shrinkage leaves the last to take theirs out short.",
      tags: [ownerTag],
      children: [h("label.field", "Most to sweep (base units, 0 = all)", sweepMaxIn)],
      actions: [verb("Sweep to the treasury", "sendlingPocketSweepStranded(token, maxAmount): only the diamond's owner. Up to the amount below (0: all that is stranded); the pocket must still hold every Sendling's share afterwards, so for a token that takes a fee on top, sweep the stranded amount minus the fee.", () => sendAs(PK, "sendlingPocketSweepStranded", [token(), sweepMax.read()], { label: "🧹 Sweep stranded tokens" }), { icon: "🧹", kind: "ghost", fn: "SendlingPocketFacet.sendlingPocketSweepStranded", done: "Swept" })],
    });

    root.append(rhBar(ctx, cleanups), grid(pocketSt, moveSt, booksSt), fold("👑 Owner's desk", "the stranded surplus to the treasury", "Only the diamond's owner may; anyone may try and see the refusal.", sweepSt));
    const redraw = () => board.redraw();
    cleanups.push(onRh(redraw));
    G.refreshers.add(redraw);
    return () => cleanups.forEach((f) => f());
  },
};
