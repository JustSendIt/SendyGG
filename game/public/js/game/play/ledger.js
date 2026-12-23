// The Ledger Bank: the only door for SEND and ETH into the diamond, and the
// vault that holds every item the realm makes. Diamond Dave keeps it.
//   The faucet tap   test $SEND for your wallet, once a day (SendFaucet.drip: testnet scaffolding, not a diamond function)
//   The counter      deposits and withdrawals (with $SEND's own 1% toll); ETH in game units (ethAmount)
//   Send a gift      transfer to another character
//   Trust            approve / setOperator / transferFrom, played with the cast
//   The appraiser    look up any ledger id: name, kind, owner, supply, last move
//   Season items     the season items in your wallet, by their catalogue names (ledger kind 9)
//   Module vaults    the escrow each module keeps its funds in
// This file is the pattern every play layer follows: stations of verbs, each
// verb one real call, tagged with data-fn so the story can point at it.
import { C, KIND, NET, call, ethAmount, fmtAmount, iface, makeId, nameOf, onTx, parseUnits, send, subOf } from "../../chain.js";
import { CAST, G, depositSend, fnId, me, moduleKey, quietly, sendAs, view, walletSend } from "../../game.js";
import { P, master, mastered } from "../../state.js";
import { clear, h } from "../../ui.js";
import { live as kitLive, now, refuse, TOKEN } from "../../screens/kit.js";
import { flyTo, floatText } from "../../engine/juice.js";
import { castPicker, countdown, grid, meter, presets, rewards, stat, station, tile, useCss, verb } from "../../engine/ui-game.js";
import { KIND_SEASON, catalog, hasSeasons, itemInfo, manifestIcon, splitId } from "./season.js";

/** A station readout that redraws itself: its reads never count as the player's (game.js quietly). */
const live = (draw, tag) => kitLive(quietly(draw), tag);

const SEND_ID = TOKEN.SEND;
const ETH_ID = TOKEN.ETH;
const fmt = (w, d = 0) => fmtAmount(w ?? 0n, 18, d);
const wei = (input) => {
  try {
    return parseUnits(String(input.value || "0").trim(), 18);
  } catch {
    throw refuse(`"${input.value}" is not an amount`);
  }
};
/** An amount of game ETH typed by the player, in wei (one game ETH is 0.001 real ETH on the testnet). */
const ethWei = (input) => {
  const n = Number(String(input.value || "0").trim());
  if (!Number.isFinite(n) || n < 0) throw refuse(`"${input.value}" is not an amount`);
  return ethAmount(n);
};
const realEth = (n) => `${fmtAmount(ethAmount(n), 18, 6)} ETH`;
const faucetAddr = () => P.world.contracts.SendFaucet;
/** The faucet's state for the player: when they may drip next, and how much it pays. */
async function faucetState() {
  const f = faucetAddr();
  if (!f) return null;
  const [next, drip, left] = await Promise.all([call(f, "SendFaucet", "nextDripAt", [me()]), call(f, "SendFaucet", "dripAmount", []), call(f, "SendFaucet", "remaining", [])]);
  return { next: Number(next), drip, left };
}
const KIND_LABEL = { 0: "Coin", 1: "LP share", 2: "Stake position", 3: "Hero", 4: "Item", 5: "Gear", 6: "Drop NFT", 8: "Treasure", 9: "Season item" };
const KIND_ICON = { 0: "🪙", 1: "💧", 2: "🔒", 3: "🦸", 4: "🎒", 5: "🗡️", 6: "🖼️", 8: "💰", 9: "🎩" };
/** The one-of-a-kind kinds (LibLedger.isUnique): staking positions, heroes, gear and drops. */
const UNIQUE = new Set([KIND.STAKE, KIND.HERO, KIND.GEAR, KIND.DROP]);

export default {
  hostWho: 4,
  host: (ctx) => (ctx.P.world.modules.ledger ? "Welcome to the Ledger Bank. Everything you own in Sendy Universe sits in this vault, and $SEND and ETH come and go only through this counter. Short of $SEND? The faucet tap pours some into your wallet." : "The vault doors are still shut."),
  intro: [
    { who: 4, text: "Diamond Dave, at your service. I never sell, but I do keep the books." },
    { who: 4, text: "First, the faucet tap: it pours test $SEND into your own wallet once a day. Then bring it to the counter and I'll credit exactly what arrives. The token takes its own 1% toll on the way in and out, just like the real $SEND on Robinhood Chain." },
    { act: "point", text: "Every hero, sword, LP share and NFT you'll ever earn lives in this same ledger. One vault, one set of rules." },
  ],

  /** What the map's badge says: a full wallet with an empty vault, or an empty purse and a drip waiting. */
  async ready(ctx) {
    const [wallet, vault, tap, t] = await Promise.all([walletSend(me()).catch(() => 0n), view("LedgerFacet", "balanceOf", [me(), SEND_ID]).catch(() => 0n), faucetState().catch(() => null), now().catch(() => 0)]);
    if (wallet > 0n && vault === 0n) return { count: 1, text: "Your $SEND is still in your wallet: deposit it" };
    if (wallet === 0n && vault === 0n && tap && tap.left > 0n && tap.next <= t) return { count: 1, text: "The faucet tap is ready: take some test $SEND" };
    return null;
  },

  play(root, ctx) {
    useCss("css/play/ledger.css");
    root.append(grid(faucetTap(), counter(), gift(), trust(), appraiser(), ...(hasSeasons() ? [seasonShelf(ctx)] : []), vaults()));
  },
};

// --- the faucet tap: test $SEND for your wallet -------------------------------------------
function faucetTap() {
  const body = live(async () => {
    const [tap, ws] = await Promise.all([faucetState(), walletSend(me()).catch(() => 0n)]);
    if (!tap) return h("p.dim", "This world has no $SEND faucet.");
    const wait = tap.next > 0;
    drip.disabled = wait; // (today's is taken: the counter's button leads instead)
    if (wait) drip.dataset.why = "You have today's free SEND: come back tomorrow";
    else delete drip.dataset.why;
    return h(
      "div.stack",
      h("div.pl-ledger-purse", stat({ label: "Your wallet", value: fmt(ws), unit: "$SEND", icon: "👛", tip: "Stand-in $SEND in your own wallet (the token's balanceOf)" }), stat({ label: "Free each day", value: fmt(tap.drip), unit: "$SEND", icon: "🚰", kind: "green", tip: "SendFaucet.dripAmount(): what one drip pays (or what is left, if the faucet holds less)" }), stat({ label: "In the faucet", value: fmt(tap.left), unit: "$SEND", icon: "🛢️", tip: "SendFaucet.remaining(): the $SEND it has left to hand out" })),
      wait ? h("div.row", countdown(tap.next, { prefix: "More in", ready: "🚰 Ready to drip", tip: "SendFaucet.nextDripAt(you): one drip a day, on the chain's clock", onReady: () => body.redraw() })) : null,
    );
  });
  const drip = verb("Get free SEND", "SendFaucet.drip(): sends test $SEND straight to your wallet, once a day. The faucet is testnet scaffolding (not a diamond function) and is fee-exempt, so the drip arrives whole.", async () => {
    const f = faucetAddr();
    if (!f) throw refuse("This world has no $SEND faucet.");
    const r = await send({ from: me(), to: f, contract: "SendFaucet", fn: "drip", label: "🚰 SendFaucet.drip" });
    master(fnId("SendFaucet", "drip"), null, 5);
    return r;
  }, { icon: "🚰", big: !mastered(fnId("SendFaucet", "drip")), kind: "primary", fn: "SendFaucet.drip", step: "faucet", xp: 10, sound: "coins", done: "Test $SEND is in your wallet", fly: { icon: "🪙", to: "#hud-send", count: 8 } });
  return station({
    icon: "🚰",
    title: "The faucet tap",
    desc: `Test $SEND for your own wallet, once a day: the stand-in $SEND this world uses${NET.testnet ? " on Robinhood Chain Testnet" : ""}. Then bring it to the counter. (SendFaucet.drip; test ETH for gas comes from ${NET.testnet ? "Robinhood's faucet, in the wallet sheet" : "the practice chain's own accounts"}.)`,
    glow: !mastered(fnId("SendFaucet", "drip")),
    children: [body],
    actions: [drip],
  });
}

// --- the counter: deposits and withdrawals ------------------------------------------------
function counter() {
  const amount = h("input", { type: "number", min: 0, step: "any", value: "1000000", "aria-label": "Amount of SEND", "data-tip": "How much SEND to move, in whole tokens" });
  const eth = h("input", { type: "number", min: 0, step: "any", value: "1", "aria-label": "Amount of ETH", "data-tip": NET.testnet ? `How much ETH to move, in game ETH: one game ETH is ${realEth(1)} of test ETH` : "How much ETH to move" });
  const toll = h("p.pl-ledger-toll");
  const ethLine = h("small.mute");
  const drawEth = () => {
    try {
      clear(ethLine, NET.testnet ? `= ${fmtAmount(ethWei(eth), 18, 6)} test ETH` : "");
    } catch {
      clear(ethLine);
    }
  };
  eth.addEventListener("input", drawEth);
  drawEth();
  const purse = live(async () => {
    const [ws, ls, le] = await Promise.all([walletSend(me()).catch(() => 0n), view("LedgerFacet", "balanceOf", [me(), SEND_ID]), view("LedgerFacet", "balanceOf", [me(), ETH_ID])]);
    return h("div.pl-ledger-purse", stat({ label: "Your wallet", value: fmt(ws), unit: "$SEND", icon: "👛", tip: "$SEND in your own wallet, outside the diamond" }), h("span.pl-ledger-arrow", { "aria-hidden": "true" }, "⇄"), stat({ label: "In the vault", value: fmt(ls, 2), unit: "SEND", icon: "🪙", kind: "green", tip: "Your SEND inside the diamond's ledger: what every building spends" }), stat({ label: "In the vault", value: fmt(le, NET.testnet ? 6 : 4), unit: "ETH", icon: "Ξ", kind: "ice", tip: "Your ETH inside the diamond's ledger" }));
  });
  const drawToll = async () => {
    try {
      const amt = wei(amount);
      const [[fee, credited], [outFee, delivered]] = await Promise.all([view("LedgerFacet", "ledgerDepositSendPreview", [me(), amt]), view("LedgerFacet", "ledgerWithdrawSendPreview", [me(), amt])]);
      clear(toll, fee === 0n && outFee === 0n ? "🎟️ No toll for you: you are fee-exempt." : `🎟️ The token's toll: deposit ${fmt(amt)} → credited ${fmt(credited, 2)} · withdraw ${fmt(amt)} → you receive ${fmt(delivered, 2)}`);
    } catch {
      clear(toll);
    }
  };
  amount.addEventListener("input", drawToll);
  drawToll();
  const vaultChip = () => document.querySelector("#hud-send");
  return station({
    icon: "🏦",
    title: "The counter",
    desc: "Bring $SEND in from your wallet, or take it home. ETH comes in 1:1; this counter is the only place in the whole diamond that ever sends ETH out.",
    wide: true,
    glow: mastered(fnId("SendFaucet", "drip")) || !faucetAddr(),
    children: [
      purse,
      h("div.row", h("label.field", { style: { flex: 2 } }, "SEND", amount), h("label.field", { style: { flex: 1 }, "data-more": "" }, NET.testnet ? "ETH (game ETH)" : "ETH", eth, ethLine)),
      presets(amount, [["1M", "1000000"], ["10M", "10000000"], ["100M", "100000000"], ["All in wallet", async () => fmtAmount(await walletSend(me()), 18, 6).replace(/,/g, "")]]),
      h("div", { "data-more": "" }, presets(eth, [["0.5 ETH", "0.5"], ["1 ETH", "1"], ["5 ETH", "5"]]), toll),
    ],
    actions: [
      verb("Deposit SEND", NET.testnet ? "Lets the diamond take your test $SEND (your wallet asks once, for good), then ledgerDepositSend: the ledger credits exactly what arrives after the token's toll" : "Approves the diamond for the amount, then ledgerDepositSend: the ledger credits exactly what arrives after the token's toll", () => depositSend(wei(amount)), {
        icon: "⬇", big: true, fn: "LedgerFacet.ledgerDepositSend", step: "deposit", xp: 15, sound: "coins", done: "SEND deposited into the vault",
        fly: { icon: "🪙", to: "#hud-send", count: 10 },
        after: (r) => floatText(vaultChip(), "+ SEND", { kind: "gain" }),
      }),
      verb("Withdraw SEND", "ledgerWithdrawSend: takes SEND out of the vault and sends real $SEND to your wallet, minus the toll", () => sendAs("LedgerFacet", "ledgerWithdrawSend", [wei(amount)]), { icon: "⬆", kind: "ghost", fn: "LedgerFacet.ledgerWithdrawSend", xp: 10, sound: "purse", done: "SEND withdrawn to your wallet", float: "− SEND", floatKind: "loss" }),
      verb("Deposit ETH", `ledgerDepositEth: sends the ETH amount with the call; the vault credits it 1:1${NET.testnet ? ` (one game ETH is ${realEth(1)})` : ""}`, () => sendAs("LedgerFacet", "ledgerDepositEth", [], { value: ethWei(eth) }), { icon: "Ξ", kind: "gold", fn: "LedgerFacet.ledgerDepositEth", xp: 10, sound: "gem", done: "ETH deposited", fx: "gems" }),
      verb("Withdraw ETH", "ledgerWithdrawEth: the only function in the diamond that sends ETH out", () => sendAs("LedgerFacet", "ledgerWithdrawEth", [ethWei(eth)]), { icon: "Ξ", kind: "ghost", fn: "LedgerFacet.ledgerWithdrawEth", xp: 10, sound: "purse", done: "ETH withdrawn" }),
      verb("Ask about the toll", "Asks the ledger what $SEND's own toll would leave of this amount, both ways: ledgerDepositSendPreview and ledgerWithdrawSendPreview. A free read.", async () => {
        const amt = wei(amount);
        const [[fee, credited], [outFee, delivered]] = await Promise.all([view("LedgerFacet", "ledgerDepositSendPreview", [me(), amt]), view("LedgerFacet", "ledgerWithdrawSendPreview", [me(), amt])]);
        clear(toll, fee === 0n && outFee === 0n ? "🎟️ No toll for you: you are fee-exempt." : `🎟️ The token's toll: deposit ${fmt(amt)} → credited ${fmt(credited, 2)} · withdraw ${fmt(amt)} → you receive ${fmt(delivered, 2)}`);
        return fee + outFee;
      }, { icon: "🎟️", kind: "ghost", fn: ["LedgerFacet.ledgerDepositSendPreview", "LedgerFacet.ledgerWithdrawSendPreview"], done: "The toll, from the ledger itself", float: (t) => (t ? "1% each way" : "no toll"), floatKind: "info" }),
    ],
  });
}

// --- send a gift ----------------------------------------------------------------------------
function gift() {
  let to = (P.player ?? 0) === 1 ? 4 : 1;
  const amount = h("input", { type: "number", min: 0, step: "any", value: "50000", "aria-label": "Gift amount", "data-tip": "How much to give: whole SEND, or game ETH" });
  const cur = h("select", { "aria-label": "Currency", "data-tip": "SEND or ETH" }, h("option", { value: "2" }, "SEND"), h("option", { value: "1" }, "ETH"));
  const picker = castPicker({ value: to, skip: [P.player ?? 0], onPick: (i) => (to = i), label: "Give to" });
  cur.addEventListener("change", () => (amount.value = cur.value === "1" ? "0.5" : "50000")); // ETH is counted in game ETH
  return station({
    icon: "🎁",
    title: "Send a gift",
    desc: "transfer moves anything in the ledger to another character: no wallet, no toll, one line in the books.",
    children: [picker, h("div.row", h("label.field", "Amount", amount), h("label.field", "Currency", cur))],
    actions: [
      verb("Send it", `transfer(receiver, id, amount): moves your ledger balance to the character you picked${NET.testnet ? ` (ETH in game ETH: one is ${realEth(1)})` : ""}`, () => sendAs("LedgerFacet", "transfer", [C.accounts[to], BigInt(cur.value), cur.value === "1" ? ethWei(amount) : wei(amount)]), {
        icon: "🚀", fn: "LedgerFacet.transfer", xp: 12, sound: "swap", done: "Gift sent",
        after: () => {
          const face = document.querySelector(`.cast-chip[aria-checked="true"]`);
          if (face) flyTo(document.activeElement ?? face, face, { icon: cur.value === "1" ? "Ξ" : "🪙", count: 6 });
        },
      }),
    ],
  });
}

// --- trust: allowances and operators, played with the cast ----------------------------------------
function trust() {
  let friend = (P.player ?? 0) === 1 ? 5 : 1;
  const amount = h("input", { type: "number", min: 0, step: "any", value: "10000", "aria-label": "Allowance", "data-tip": "How much SEND the allowance covers" });
  const status = live(async () => {
    const f = C.accounts[friend];
    const [mine, theirs, op, opBack] = await Promise.all([
      view("LedgerFacet", "allowance", [me(), f, SEND_ID]),
      view("LedgerFacet", "allowance", [f, me(), SEND_ID]),
      view("LedgerFacet", "isOperator", [me(), f]),
      view("LedgerFacet", "isOperator", [f, me()]),
    ]);
    return h(
      "div.stack",
      rewards([
        { icon: "➡️", text: `You let ${CAST[friend].name()} take ${fmt(mine, 2)} SEND`, kind: mine ? "green" : "" },
        { icon: "⬅️", text: `${CAST[friend].name()} lets you take ${fmt(theirs, 2)} SEND`, kind: theirs ? "green" : "" },
        op ? { icon: "🗝️", text: `${CAST[friend].name()} holds your master key` } : null,
        opBack ? { icon: "🗝️", text: `You hold ${CAST[friend].name()}'s master key`, kind: "ice" } : null,
      ]),
    );
  });
  const picker = castPicker({ value: friend, skip: [P.player ?? 0], onPick: (i) => ((friend = i), status.redraw()), label: "Friend" });
  const asFriend = (fn, args, label) => sendAs("LedgerFacet", fn, args, { from: C.accounts[friend], label: `${CAST[friend].emoji} ${CAST[friend].name()}: ${label}` });
  return station({
    icon: "🤝",
    title: "Trust",
    desc: "ERC-6909 lets you trust someone with a limit (approve) or with everything (setOperator). Then they can move your things with transferFrom. Try it both ways with a friend.",
    children: [picker, status, h("label.field", "Allowance (SEND)", amount)],
    actions: [
      verb("Check the trust", "Reads both allowances and both master keys between you and your friend: allowance and isOperator. Free reads.", async () => {
        const f = C.accounts[friend];
        const out = await Promise.all([view("LedgerFacet", "allowance", [me(), f, SEND_ID]), view("LedgerFacet", "allowance", [f, me(), SEND_ID]), view("LedgerFacet", "isOperator", [me(), f]), view("LedgerFacet", "isOperator", [f, me()])]);
        status.redraw();
        return out;
      }, { icon: "🔍", kind: "ghost", fn: ["LedgerFacet.allowance", "LedgerFacet.isOperator"], done: "Trust checked" }),
      verb("Trust them with this much", "approve(spender, id, amount): your friend may take up to this much of your SEND", () => sendAs("LedgerFacet", "approve", [C.accounts[friend], SEND_ID, wei(amount)]), { icon: "✍️", kind: "ghost", fn: "LedgerFacet.approve", xp: 8, done: "Allowance set" }),
      verb("Hand over the master key", "setOperator(spender, true): your friend may move anything of yours, any amount. Press again to take it back.", async () => {
        const has = await view("LedgerFacet", "isOperator", [me(), C.accounts[friend]]);
        return sendAs("LedgerFacet", "setOperator", [C.accounts[friend], !has]);
      }, { icon: "🗝️", kind: "ghost", fn: "LedgerFacet.setOperator", xp: 8, done: "Master key changed hands" }),
      verb("Ask them to trust you", "Your friend calls approve for you (on their own account), so you can collect from them", () => asFriend("approve", [me(), SEND_ID, wei(amount)], "approves you"), { icon: "🙏", kind: "ghost", fn: "LedgerFacet.approve", xp: 8, done: "Your friend trusts you" }),
      verb("Collect from them", "transferFrom(sender, receiver, id, amount): takes SEND from your friend's account into yours, within what they allowed. Without an allowance the ledger refuses.", () => sendAs("LedgerFacet", "transferFrom", [C.accounts[friend], me(), SEND_ID, wei(amount)]), {
        icon: "🧲", fn: "LedgerFacet.transferFrom", xp: 15, sound: "coins", done: "Collected", fly: { icon: "🪙", to: "#hud-send", count: 6 },
      }),
    ],
  });
}
// --- the appraiser: look up any ledger id ------------------------------------------------------
function appraiser() {
  const kinds = [[0, "Coin"], [KIND.LP, "LP share"], [KIND.STAKE, "Stake position"], [KIND.HERO, "Hero"], [KIND.ITEM, "Item"], [KIND.GEAR, "Gear"], [KIND.DROP, "Drop NFT"], [KIND.TREASURE, "Treasure"], [KIND_SEASON, "Season item"]];
  const kind = h("select", { "aria-label": "Kind", "data-tip": "What sort of thing" }, kinds.map(([k, l]) => h("option", { value: String(k) }, l)));
  const sub = h("input", { type: "number", min: 0, step: 1, value: "2", "aria-label": "Number", "data-tip": "Its number within that kind (coins: 1 is ETH, 2 is SEND; season items: the item id, season × 65536 + week × 256 + slot)" });
  const card = h("div.pl-ledger-card");
  const look = async () => {
    const id = makeId(Number(kind.value), BigInt(sub.value || 0));
    const [name, symbol, decimals, supply, k] = await Promise.all([
      view("LedgerFacet", "name", [id]),
      view("LedgerFacet", "symbol", [id]),
      view("LedgerFacet", "decimals", [id]),
      view("LedgerFacet", "totalSupply", [id]),
      view("LedgerFacet", "ledgerKindOf", [id]),
    ]);
    const unique = UNIQUE.has(Number(k));
    const [owner, moved] = unique ? await Promise.all([view("LedgerFacet", "ledgerOwnerOf", [id]), view("LedgerFacet", "ledgerMovedAt", [id])]) : [null, 0n];
    const mine = await view("LedgerFacet", "balanceOf", [me(), id]);
    const seasonCat = Number(k) === KIND_SEASON ? await catalog(splitId(subOf(id)).season) : null;
    clear(
      card,
      Number(k) === KIND_SEASON
        ? (() => {
            // a season item: the catalogue's name (the chain names it by season, week and slot)
            const info = itemInfo(seasonCat, subOf(id));
            return tile({ icon: KIND_ICON[KIND_SEASON], title: info.name, sub: `Season item · ${name}`, rarity: info.rarity === "uncommon" ? "rare" : info.rarity });
          })()
        : tile({ icon: KIND_ICON[Number(k)] ?? "❔", title: name || `#${subOf(id)}`, sub: `${KIND_LABEL[Number(k)] ?? "Unknown"}${symbol ? ` · ${symbol}` : ""}`, rarity: unique ? "epic" : "common" }),
      h(
        "div.stack",
        stat({ label: "In existence", value: fmtAmount(supply, Number(decimals), 4), icon: "🌍" }),
        stat({ label: "You hold", value: fmtAmount(mine, Number(decimals), 4), icon: "🎒", kind: mine ? "green" : "" }),
        unique ? stat({ label: "Owner", value: owner === "0x0000000000000000000000000000000000000000" ? "nobody (not minted)" : nameOf(owner), icon: "👤" }) : null,
        unique && moved ? h("span.chip", { "data-tip": "ledgerMovedAt: when this one last changed hands" }, "Last moved ", countdown(Number(moved), { prefix: "", ready: new Date(Number(moved) * 1000).toLocaleString("en-US") })) : null,
      ),
    );
  };
  return station({
    icon: "🔎",
    title: "The appraiser",
    desc: "Every id in the ledger is a kind (the top byte) and a number. Look anything up: its name, symbol, decimals, how many exist, its kind, and for one-of-a-kind things, who owns it and when it last moved.",
    children: [h("div.row", h("label.field", "Kind", kind), h("label.field", "Number", sub)), card],
    actions: [
      verb("Appraise", "Reads name, symbol, decimals, totalSupply and ledgerKindOf; for unique items also ledgerOwnerOf and ledgerMovedAt", async () => (await look(), true), { icon: "🔎", kind: "ghost", fn: ["LedgerFacet.name", "LedgerFacet.symbol", "LedgerFacet.decimals", "LedgerFacet.totalSupply", "LedgerFacet.ledgerKindOf", "LedgerFacet.ledgerOwnerOf", "LedgerFacet.ledgerMovedAt"], done: "Appraised", sound: "magic" }),
    ],
  });
}

// --- season items: Season Hall's items in your wallet ----------------------------------------------------
function seasonShelf(ctx) {
  const body = live(async () => {
    const [cur] = await view("SeasonsViewFacet", "seasonNow");
    const rows = [];
    for (let k = Number(cur); k >= Math.max(1, Number(cur) - 11); k--) {
      const [ids, amounts] = await view("SeasonsViewFacet", "seasonItemsHeldBy", [me(), BigInt(k)]);
      const cat = ids.length ? await catalog(k) : null;
      [...ids].forEach((sid, i) => rows.push({ sid, n: amounts[i], info: itemInfo(cat, sid) }));
    }
    if (!rows.length) return h("p.dim", "No season items in this wallet. Season Hall's items land here when you claim them, buy them at the Bazaar or a friend sends one.");
    const icons = await Promise.all(rows.map((r) => manifestIcon(r.info)));
    return h("div.loot-grid", rows.map((r, i) => tile({ icon: icons[i] ? `<img src="${icons[i]}" alt="" width="40" height="40">` : r.info.emoji, title: r.n > 1n ? `${r.info.name} ×${r.n}` : r.info.name, sub: `Season ${splitId(r.sid).season} · Lv ${r.info.level} ${r.info.rarity} · item #${r.sid}`, rarity: r.info.rarity === "uncommon" ? "rare" : r.info.rarity, tip: `${r.info.name}: ${r.n} in your wallet (LedgerFacet.balanceOf, kind 9). Wear it at Season Hall, or sell it at the Bazaar.` })));
  });
  return station({
    icon: "🎩",
    title: "Season items",
    desc: "Season Hall's items are ledger tokens too (kind 9): what this wallet holds of them, by name. Send one with Send a gift's transfer, sell it at the Bazaar, or wear it at Season Hall.",
    children: [body],
    actions: [
      verb("Count my season items", "seasonItemsHeldBy(wallet, season): every item of the season running now that this wallet holds, and how many. A free read.", async () => {
        const [cur] = await view("SeasonsViewFacet", "seasonNow");
        const [ids] = await view("SeasonsViewFacet", "seasonItemsHeldBy", [me(), cur]);
        body.redraw();
        return ids.length;
      }, { icon: "🎩", kind: "ghost", fn: "SeasonsViewFacet.seasonItemsHeldBy", done: "Counted", float: (n) => `${n} this season`, floatKind: "info" }),
      verb("To Season Hall →", "Walks to Season Hall, where season items are claimed with season XP and worn", async () => (ctx.go("season"), true), { icon: "🏆", kind: "ghost", done: "To Season Hall" }),
    ],
  });
}

// --- module vaults: the escrow each module keeps --------------------------------------------------
/** A module's escrow key: bytes32("kingdoms.<id>") or bytes32("farms.<id>"), as the facets name them. */
const bytes32 = (text) => "0x" + [...new TextEncoder().encode(text)].map((b) => b.toString(16).padStart(2, "0")).join("").padEnd(64, "0");
const escrowKey = (m) => bytes32(moduleKey(m));

/**
 * One view on the diamond for each argument list, sent as JSON-RPC batches of
 * at most 50 (one round trip each, not one per module: the game server takes 64
 * at most). Falls back to one call each if the chain won't answer a batch.
 */
async function viewMany(contract, fn, argsList) {
  const ai = iface(contract);
  const out = [];
  for (let at = 0; at < argsList.length; at += 50) {
    const part = argsList.slice(at, at + 50);
    const body = part.map((args, i) => ({ jsonrpc: "2.0", id: i + 1, method: "eth_call", params: [{ from: me(), to: G.diamond, data: ai.encodeFunctionData(fn, args) }, NET.testnet ? "latest" : "pending"] }));
    try {
      const res = await (await fetch(NET.rpcPath, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })).json();
      if (!Array.isArray(res)) throw new Error("no batch");
      const byId = new Map(res.map((r) => [r.id, r]));
      out.push(
        ...part.map((_, i) => {
          const r = byId.get(i + 1);
          if (!r || r.error) throw new Error(r?.error?.message ?? "missing answer");
          return ai.decodeFunctionResult(fn, r.result)[0];
        }),
      );
    } catch {
      out.push(...(await Promise.all(part.map((args) => call(G.diamond, contract, fn, args)))));
    }
  }
  return out;
}
/** A module's escrow address: ledgerEscrowOf is pure, so each is read once. */
const escrows = new Map();
async function escrowsOf(keys) {
  const want = keys.filter((k) => !escrows.has(`${G.diamond}:${k}`));
  if (want.length) (await viewMany("LedgerFacet", "ledgerEscrowOf", want.map((k) => [k]))).forEach((a, i) => escrows.set(`${G.diamond}:${want[i]}`, a));
  return keys.map((k) => escrows.get(`${G.diamond}:${k}`));
}

function vaults() {
  // the readout re-reads only after a transaction (or once a minute, for other players' moves): it is two batches, but still a hundred calls
  let dirty = true;
  let readAt = 0;
  onTx(() => (dirty = true));
  const body = live(async () => {
    if (!dirty && Date.now() - readAt < 60_000) return undefined; // nothing moved since: keep what is drawn
    dirty = false;
    readAt = Date.now();
    const [token, held] = await call(G.diamond, "LedgerFacet", "ledgerSendToken");
    const mods = C.world.modules.filter((m) => P.world.modules[m.id] && m.id !== "ledger" && moduleKey(m)); // a module with no key holds nothing
    const named = [...(P.world.modules.hero ? [{ m: { title: "The Kingdom's pot" }, key: bytes32("kingdoms.pot"), pot: true }] : []), ...mods.map((m) => ({ m, key: escrowKey(m) }))];
    const esc = await escrowsOf(named.map((x) => x.key));
    const [sends, eths] = await Promise.all([viewMany("LedgerFacet", "balanceOf", esc.map((a) => [a, SEND_ID])), viewMany("LedgerFacet", "balanceOf", esc.map((a) => [a, ETH_ID]))]);
    // the Kingdom's shared pot (which quests, monsters and the arena pay from) first
    const rows = named.map((x, i) => ({ m: x.m, s: sends[i], e: x.pot ? 0n : eths[i] }));
    const list = rows.filter(Boolean).filter((r) => r.s || r.e);
    const max = list.reduce((a, r) => (r.s > a ? r.s : a), 1n);
    return h(
      "div.stack",
      h("small.mute", { "data-tip": "ledgerSendToken: the one token the diamond accepts, and how much of it the vault holds" }, `$SEND token: ${nameOf(token)} · the vault holds ${fmt(held)}`),
      list.length
        ? list.map((r) => meter({ label: r.m.title, value: Number(r.s / 10n ** 18n), max: Number(max / 10n ** 18n) || 1, kind: "gold", text: `${fmt(r.s)} SEND${r.e ? ` · ${fmt(r.e, r.e < 10n ** 15n ? 6 : 3)} ETH` : ""}`, tip: `${r.m.title}'s escrow account in the ledger (ledgerEscrowOf)` }))
        : h("p.dim", "No module holds anything yet. Pots, pools and prizes fill these as Sendy Universe plays."),
    );
  });
  const audit = verb("Audit the vaults", "Asks the ledger for its token and what it holds (ledgerSendToken), then each building's escrow account (ledgerEscrowOf) and its balance (balanceOf). Free reads.", async () => {
    const [, held] = await view("LedgerFacet", "ledgerSendToken", []);
    const mods = C.world.modules.filter((m) => P.world.modules[m.id] && m.id !== "ledger" && moduleKey(m)); // a module with no key holds nothing
    // the first of each is asked on its own (that is the Codex's proof); the rest go in batches
    const first = await view("LedgerFacet", "ledgerEscrowOf", [escrowKey(mods[0])]);
    await view("LedgerFacet", "balanceOf", [first, SEND_ID]);
    const bals = await viewMany("LedgerFacet", "balanceOf", (await escrowsOf(mods.map(escrowKey))).map((e) => [e, SEND_ID]));
    dirty = true;
    body.redraw();
    return { held, full: bals.filter((b) => b > 0n).length };
  }, { icon: "🧾", kind: "ghost", fn: ["LedgerFacet.ledgerSendToken", "LedgerFacet.ledgerEscrowOf", "LedgerFacet.balanceOf"], done: "The vaults are audited", float: (r) => `${r.full} buildings hold SEND`, floatKind: "info" });
  return station({ icon: "🗄️", title: "Module vaults", desc: "Each building keeps its pots and prizes in its own escrow account inside the ledger (ledgerEscrowOf). Here is what each holds.", children: [body], actions: [audit] });
}
