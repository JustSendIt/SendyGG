// The Pooled Vault: depositors pool ETH for vault shares (a ledger item), the
// vault lends it against heroes, gear and drop NFTs at the owner's terms, and a
// borrower who misses the deadline loses the NFT to the vault's hall, where it
// is sold to make the depositors whole. Merlina keeps the vault.
//   The share meter       deposit, redeem, withdraw; what a share is worth
//   The lending desk      pledge an NFT and draw ETH at the collection's terms
//   The loan book         every running loan, its clock, repay / surrender / seize
//   The hall of defaults  NFTs the vault took, for sale at their debt
//   Owner's desk          terms, floors, fees, the cap, hall prices, strays
import { C, KIND, NET, call, ethAmount, fmtAmount, formatUnits, kindOf, makeId, parseUnits, timeTravel } from "../../chain.js";
import { CAST, G, me, refreshAll, sendAs, view } from "../../game.js";
import { P } from "../../state.js";
import { clear, h } from "../../ui.js";
import { eventOf, fmtEth, isOwner, live, pct, refuse } from "../../screens/kit.js";
import { collectionName, collections, ensureEth, ethShortfall, isMe, jsonImage, nftName, nftsOf, now, who } from "../../screens/farms/common.js";
import { castMint, freeName } from "../../screens/kingdom/common.js";
import { burst, flash, floatText, flyTo, shake } from "../../engine/juice.js";
import { countdown, fmtLeft, grid, meter, presets, rewards, say, stat, station, tile, useCss, verb } from "../../engine/ui-game.js";
import { plusBps as plus } from "../../helpers.js";

const MERLINA = 6;
const DAVE = 4;
const PEPE = 7;
const DAY = 86400;
const E18 = 10n ** 18n;
const ONE_SHARE = 10n ** 24n;
const MAX = (1n << 256n) - 1n;
const MIN_PRINCIPAL = E18 / 100n;
const STATUS = ["", "Running", "Repaid", "In the hall", "Sold"];
const st = { pick: null, col: null, chat: null, owner: null, meterEl: null, deskFold: null };
/** n game ETH as text for an amount box (0.001 ETH each on the testnet, whose ETH comes from a faucet). */
const ethText = (n) => formatUnits(ethAmount(n), 18).replace(/\.0$/, "");
/** The hero floor the owner publishes: 1 ETH; on the testnet 0.05 ETH, so 30% of it still clears the 0.01 ETH smallest loan. */
const HERO_FLOOR = () => (NET.testnet ? 5n * 10n ** 16n : E18);
/** What Dave puts in: 2 ETH on the practice chain, half a game ETH (0.0005) on the testnet, where the cast keep their test ETH for gas. */
const CAST_ETH = () => (NET.testnet ? ethAmount(0.5) : 2n * E18);
/** A partial payment or a stray: 0.01 ETH, a game ETH (0.001) on the testnet. */
const PART = () => (NET.testnet ? ethAmount(1) : MIN_PRINCIPAL);
/** Whether `addr` is someone the game can sign for: the player, or a cast member (on the testnet other players are their own wallets). */
const canSignFor = (addr) => isMe(addr) || C.accounts.slice(1).some((a) => a.toLowerCase() === String(addr).toLowerCase());
const nm = (i) => `${CAST[i].emoji} ${CAST[i].name()}`;
const nameOfAddr = (a) => {
  const i = C.accounts.findIndex((x) => x.toLowerCase() === String(a).toLowerCase());
  return CAST[i] ? CAST[i].name() : who(a);
};
const fmtShares = (x) => `${fmtAmount(BigInt(x ?? 0n), 24, 4)} PVS`;
const chat = (who, text) => st.chat && clear(st.chat, say(who, text));
const clock = (ts, t, o) => (Number(ts) > t ? countdown(Number(ts), o) : h("span.countdown.chip.is-ready", o.tip ? { "data-tip": o.tip } : {}, o.ready));
const fold = (title, sub, tip, ...stations) => h("details.pl-lendVault-fold", h("summary", { "data-tip": tip }, title, h("small", sub)), grid(...stations));
const wei = (input, what) => {
  try {
    const v = parseUnits(String(input.value || "0").trim(), 18);
    if (v <= 0n) throw 0;
    return v;
  } catch {
    throw refuse(`${what}: "${input.value}" is not an amount above 0`);
  }
};
const pctBps = (input, what) => {
  const v = Number(input.value);
  if (!Number.isFinite(v) || v < 0) throw refuse(`${what}: "${input.value}" is not a percentage`);
  return BigInt(Math.round(v * 100));
};
const ethInput = (value, label, tip) => h("input", { type: "number", min: 0, step: "any", value, "aria-label": label, "data-tip": tip });

/** A token's card image, read with a plain call so it never ticks another building's Codex. */
function tokenImg(id, alt = "NFT card") {
  const img = h("img.pl-lendVault-img", { alt, loading: "lazy", decoding: "async" });
  (async () => {
    let src = null;
    try {
      if (kindOf(id) === KIND.DROP) {
        const s = jsonImage(await call(G.diamond, "DropViewFacet", "dropTokenURI", [BigInt(id)], me()));
        if (typeof s === "string" && /^data:image\/(svg\+xml|png|jpeg|gif|webp)[;,]/.test(s)) src = s;
      }
    } catch {}
    try {
      src ??= `data:image/svg+xml;base64,${btoa(unescape(encodeURIComponent(await call(G.diamond, "UriFacet", "uriSvgOf", [BigInt(id)], me()))))}`;
    } catch {}
    if (src) img.src = src;
    else img.replaceWith(h("div.fx-nftph", { "aria-hidden": "true" }, "🎟️"));
  })();
  return img;
}

/** The collection key of an NFT id (heroes, gear: the kind; drops: the drop). */
const keyOf = (id) => (kindOf(id) === KIND.DROP ? (BigInt(id) >> 64n) << 64n : makeId(kindOf(id), 0n));

/**
 * The NFTs `addr` could pledge: bare idle heroes and drops (nftsOf's pool rules),
 * plus unequipped gear (read with a plain call, so the Armory's Codex stays its own).
 */
async function bagOf(addr) {
  const out = await nftsOf(addr, null, { forPools: true });
  try {
    for (const g of await call(G.diamond, "EquipFacet", "equipGearOf", [addr], me())) out.push(BigInt(g.ledgerId));
  } catch {}
  return out;
}

/** Every collection with terms, and its live terms (lendVaultCollections / lendVaultTerms). */
async function termsAll() {
  const keys = [...(await view("LendVaultViewFacet", "lendVaultCollections"))].map(BigInt);
  return Promise.all(keys.map(async (k) => ({ key: k, t: await view("LendVaultViewFacet", "lendVaultTerms", [k]) })));
}

/**
 * A hero for the player. On the testnet the player mints from their own wallet
 * at the Hero Hall's price (castMint is the cast's: there it calls their free
 * drop and keeps them to pocket money); on the practice chain it is castMint as before.
 */
async function mintMine(base) {
  if (!NET.testnet) return (await castMint(P.player ?? 0)).r;
  const [name, cfg] = await Promise.all([freeName(base), view("HeroViewFacet", "heroConfig")]);
  return sendAs("HeroFacet", "heroMint", [name, true, 0n, me()], { value: cfg.mintPrice, label: `Mint ${name}` });
}

export default {
  hostWho: MERLINA,
  host: () => "Everyone's ETH in one jar, lent against NFTs. Deposit and you hold shares of the jar. Borrow and the jar holds your NFT. Miss the deadline and your NFT joins my hall.",
  intro: [
    { who: MERLINA, text: "Welcome to the Pooled Vault. Depositors pour ETH in and get vault shares: a ledger item, worth their slice of everything the vault holds or has lent out." },
    { who: MERLINA, text: "Shares have two prices. You leave at what has really landed: ETH in the jar and loans still out. You come in at that plus what is still to land, unpaid interest and what my hall will sell for, so nobody can hop in just before a payday and hop out with it." },
    { who: MERLINA, text: "Borrowers pledge a hero, a gear piece or a drop NFT and draw ETH, up to a share of the floor the owner publishes for that collection. Interest runs by the second, and only paid interest raises the share price." },
    { who: MERLINA, text: "The moment a loan passes its deadline, deposits and withdrawals wait, so nobody leaves at a price that ignores the loss. The borrower has an hour of grace to repay; after that anyone may hand the NFT to my hall." },
  ],

  async ready() {
    const [mine, t] = await Promise.all([view("LendVaultViewFacet", "lendVaultLoansOf", [me()]), now()]);
    for (const id of [...mine].slice(-6)) {
      const d = await view("LendVaultViewFacet", "lendVaultDue", [id]);
      const l = await view("LendVaultViewFacet", "lendVaultLoan", [id]);
      if (Number(l.status) === 1 && Number(d.deadline) - t < DAY) return { count: 1, text: `Vault loan #${id} is due ${Number(d.deadline) > t ? "within a day" : "now"}: repay it to keep your NFT` };
    }
    if (await view("LendVaultViewFacet", "lendVaultHasOverdueLoan")) return { count: 1, text: "A vault loan is past its deadline: once it is repaid or seized, deposits and withdrawals open again" };
    return null;
  },

  play(root) {
    useCss("css/play/lendVault.css");
    st.chat = h("div.pl-lendVault-chat", { "aria-live": "polite" });
    st.deskFold = fold("👑 Owner's desk", "terms, floors, fees, cap, hall prices, strays", "Settings only the diamond's owner can change; anyone else is refused", office());
    root.append(grid(desk(), shareMeter(), loanBook(), hall(), fold("📔 Your loans", "everything you drew here", "Every loan you drew at the Pooled Vault", yours()), st.deskFold));
  },
};

// --- the share meter: depositors -----------------------------------------------------------------------
function shareMeter() {
  const dep = ethInput(NET.testnet ? ethText(10) : "1", "ETH to deposit", "How much of your ETH to pour into the vault (any shortfall in your ledger comes from your wallet)");
  const out = ethInput(NET.testnet ? ethText(5) : "0.5", "ETH to withdraw", "How much ETH to take out (only ETH sitting idle in the vault can leave)");
  const body = live(async () => {
    const [v, a] = await Promise.all([view("LendVaultViewFacet", "lendVaultSummary"), view("LendVaultViewFacet", "lendVaultAccount", [me()])]);
    const [perShare, perEth] = await Promise.all([view("LendVaultViewFacet", "lendVaultPreviewRedeem", [ONE_SHARE]), view("LendVaultViewFacet", "lendVaultPreviewDeposit", [E18])]);
    const buyAt = BigInt(perEth) ? (E18 * ONE_SHARE) / BigInt(perEth) : 0n;
    const pending = BigInt(v.unpaidInterest) + BigInt(v.hallRecoverable);
    const total = BigInt(v.totalAssets);
    return h(
      "div.stack",
      v.frozen ? h("p.pl-lendVault-frozen", { "data-tip": "lendVaultSummary.frozen: a loan is past its deadline and not yet repaid or seized" }, "🧊 Frozen: a loan is past its deadline and still counted at par. Deposits and withdrawals wait until it is repaid, or seized after its hour of grace.") : null,
      meter({ label: "Vault fill", icon: "🫙", value: Number(fmtAmount(total, 18, 6)), max: Math.max(Number(fmtAmount(v.depositCap, 18, 6)), 1e-9), kind: "gold", text: `${fmtEth(total, 3)} of ${fmtEth(v.depositCap, 0)}`, tip: "lendVaultSummary: idle ETH plus principal lent out, against the deposit cap" }),
      meter({ label: "Lent out", icon: "🤝", value: Number(v.utilisationBps), max: 10000, kind: "ice", text: pct(v.utilisationBps), tip: "Utilisation: principal lent out over everything the shares are worth" }),
      meter({ label: "Your slice", icon: "🍰", value: total ? Number((BigInt(a.assets) * 10000n) / total) : 0, max: 10000, kind: "green", text: `${fmtShares(a.shares)} ≈ ${fmtEth(a.assets, 4)}`, tip: "lendVaultAccount: your shares and what they are worth now" }),
      h(
        "div.pl-lendVault-stats",
        stat({ label: "Idle", value: fmtEth(v.idle, 3), icon: "💧", tip: "ETH in the vault, ready to lend or redeem" }),
        stat({ label: "Lent", value: fmtEth(v.principalOutstanding, 3), icon: "🤝", kind: "ice", tip: "Principal borrowers still owe" }),
        stat({ label: "In the hall", value: fmtEth(v.seizedPrincipal, 3), icon: "🏛️", kind: "red", tip: "Principal written off when the vault took NFTs; written back only by what they sell for" }),
        stat({ label: "Still to land", value: fmtEth(pending, 4), icon: "⏳", kind: "gold", tip: `lendVaultSummary: unpaid interest due to depositors (${fmtEth(v.unpaidInterest, 6)}) plus what the hall NFTs would sell for (${fmtEth(v.hallRecoverable, 4)})` }),
      ),
      h(
        "div.pl-lendVault-stats",
        stat({ label: "1 share sells for", value: fmtEth(perShare, 6), icon: "📤", kind: "green", tip: "lendVaultPreviewRedeem(1 PVS): the exit price, realized value only. It rises when interest is paid and drops when the vault takes an NFT." }),
        stat({ label: "1 share costs", value: fmtEth(buyAt, 6), icon: "📥", kind: "gold", tip: "From lendVaultPreviewDeposit(1 ETH): the entry price also counts what is still to land, so a deposit can't capture a payday it didn't wait for" }),
      ),
      h("small.mute", { "data-tip": "lendVaultAccount" }, `You can redeem ${fmtShares(a.maxRedeem)} now (${fmtEth(a.maxWithdraw, 4)}): lent-out ETH comes back as borrowers repay.`),
    );
  });
  const preview = live(async () => {
    let p = 0n;
    try {
      p = wei(dep, "ETH");
    } catch {
      return null;
    }
    return h("p.pl-lendVault-quote", { "data-tip": "lendVaultPreviewDeposit: shares at the entry price" }, `💰 ${fmtEth(p, 4)} buys ${fmtShares(await view("LendVaultViewFacet", "lendVaultPreviewDeposit", [p]))} now.`);
  });
  dep.addEventListener("input", () => preview.redraw());
  const el = station({
    icon: "🫙",
    title: "The share meter",
    desc: "Pour ETH in for vault shares; redeem them for your slice. Shares sell for what has landed and cost that plus what is still to land (unpaid interest, hall sales), so no one profits from jumping in just before a payday.",
    children: [body, h("div.pl-lendVault-form", h("label.field", "ETH to lend", dep), h("label.field", { "data-more": "" }, "ETH to withdraw", out)), presets(dep, NET.testnet ? [5, 10, 20].map((n) => [ethText(n), ethText(n)]) : [["0.5", "0.5"], ["1", "1"], ["5", "5"]]), preview],
    actions: [
      verb("Lend ETH", "lendVaultDeposit: your ETH joins the vault for shares at the entry price, which pays your part of unpaid interest and hall sales (rounded down; at most 1% less than the preview). Refused while a loan is past its deadline, paused or above the deposit cap.", async () => {
        const p = wei(dep, "ETH to deposit");
        const shares = await view("LendVaultViewFacet", "lendVaultPreviewDeposit", [p]);
        return sendAs("LendVaultFacet", "lendVaultDeposit", [p, (BigInt(shares) * 99n) / 100n], { value: await ethShortfall(p), label: "Deposit ETH into the Pooled Vault" });
      }, { icon: "🫗", kind: "gold", fn: "LendVaultFacet.lendVaultDeposit", xp: 25, sound: "coin", fx: "coins", done: "ETH deposited", after: (r, b) => {
        const e = eventOf(r, "LendVaultDeposited");
        if (e) floatText(b, `+${fmtShares(e.shares)}`, { kind: "gain", big: true });
        chat(MERLINA, "Into the jar it goes. Your shares are in your ledger: hold them, send them, or bring them back for ETH.");
      } }),
      verb("Redeem what I can", "lendVaultRedeem: burns as many of your shares as the vault's idle ETH covers, at the exit price: realized value only, so unpaid interest and hall sales stay with whoever remains (the exact preview as your floor)", async () => {
        const a = await view("LendVaultViewFacet", "lendVaultAccount", [me()]);
        if (!BigInt(a.maxRedeem)) throw refuse(BigInt(a.shares) ? "Nothing redeemable right now: a loan is past its deadline, or all the vault's ETH is lent out." : "You hold no vault shares. Deposit first.");
        const assets = await view("LendVaultViewFacet", "lendVaultPreviewRedeem", [a.maxRedeem]);
        return sendAs("LendVaultFacet", "lendVaultRedeem", [a.maxRedeem, assets], { label: "Redeem vault shares" });
      }, { icon: "📤", kind: "ghost", fn: "LendVaultFacet.lendVaultRedeem", xp: 15, sound: "cashout", done: "Shares redeemed", after: (r, b) => {
        const e = eventOf(r, "LendVaultWithdrawn");
        flyTo(b, "#hud-send", { icon: "Ξ", count: 6 });
        if (e) floatText(b, `+${fmtEth(e.assets, 4)}`, { kind: "gain" });
      } }),
      verb("Withdraw ETH", "lendVaultWithdraw: takes exactly that much ETH out, burning the shares it costs at the exit price (rounded up, the preview as your ceiling)", async () => {
        const x = wei(out, "ETH to withdraw");
        const a = await view("LendVaultViewFacet", "lendVaultAccount", [me()]);
        const most = BigInt(a.maxWithdraw);
        if (most < x) throw refuse(most >= 10n ** 12n ? `You can withdraw at most ${fmtEth(most, 6)} now: lent-out ETH comes back as borrowers repay.` : BigInt(a.shares) ? "Nothing can leave right now: a loan is past its deadline, or all the vault's ETH is lent out." : "You hold no vault shares. Deposit first.");
        return sendAs("LendVaultFacet", "lendVaultWithdraw", [x, await view("LendVaultViewFacet", "lendVaultPreviewWithdraw", [x])], { label: "Withdraw ETH from the Pooled Vault" });
      }, { icon: "🏧", kind: "ghost", fn: "LendVaultFacet.lendVaultWithdraw", xp: 15, sound: "cashout", done: "ETH withdrawn", after: (r, b) => flyTo(b, "#hud-send", { icon: "Ξ", count: 6 }) }),
      verb(`Dave deposits ${fmtEth(CAST_ETH(), 4)}`, `Diamond Dave calls lendVaultDeposit from his own account with ${fmtEth(CAST_ETH(), 4)} (from his wallet), so the vault has more to lend`, async () => {
        const from = C.accounts[DAVE];
        const p = CAST_ETH();
        const shares = await view("LendVaultViewFacet", "lendVaultPreviewDeposit", [p]);
        return sendAs("LendVaultFacet", "lendVaultDeposit", [p, (BigInt(shares) * 99n) / 100n], { from, value: await ethShortfall(p, from), label: `${nm(DAVE)} deposits into the vault` });
      }, { icon: "💎", kind: "ghost", fn: "LendVaultFacet.lendVaultDeposit", xp: 10, sound: "coin", done: "Dave deposited", after: () => chat(DAVE, `${fmtEth(CAST_ETH(), 4)} in the jar. I never sell, but I do like interest.`) }),
    ],
  });
  // (lending is what the building is for: the page's main action, and its simple card: engine/front.js)
  el.querySelector(".station-actions .btn").dataset.main = "";
  return (st.meterEl = el);
}

// --- the lending desk: borrowers ---------------------------------------------------------------------
function desk() {
  const amt = ethInput("", "ETH to draw", "How much to borrow; empty draws the most the collection's terms allow now");
  const body = live(async () => {
    const [terms, bag, t] = await Promise.all([termsAll(), bagOf(me()), now()]);
    const open = new Map(terms.filter((x) => x.t.enabled).map((x) => [x.key, x.t]));
    const mine = bag.filter((id) => open.has(keyOf(id)));
    if (!mine.some((x) => x === st.pick)) st.pick = mine[0] ?? null;
    const chips = await Promise.all(
      terms.map(async ({ key, t: v }) =>
        h(
          `div.pl-lendVault-term${v.enabled ? "" : ".is-off"}`,
          { "data-tip": `lendVaultTerms: ${v.enabled ? "open" : "closed"}; lends ${pct(v.ltvBps)} of a ${fmtEth(v.floorWei, 3)} floor at ${pct(v.aprBps)} APR for ${fmtLeft(Number(v.duration))}` },
          h("b", await collectionName(key)),
          h("span", v.enabled ? `${pct(v.ltvBps)} LTV · ${pct(v.aprBps)} APR · ${fmtLeft(Number(v.duration))}` : "closed to new loans"),
          v.hasFloor ? h("span", `floor ${fmtEth(v.floorWei, 3)} · `, v.fresh ? clock(v.staleAt, t, { prefix: "fresh for", ready: "stale", tip: "A floor is believed for 6 hours, then borrowing waits for a new one" }) : h("span.chip.red", "stale")) : h("span.chip.red", "no floor yet"),
          h("span.pl-lendVault-max", `max now ${fmtEth(v.maxPrincipal, 4)}`),
        ),
      ),
    );
    return h(
      "div.stack",
      h("div.pl-lendVault-terms", chips),
      mine.length
        ? h("div.pl-lendVault-picks", await Promise.all(mine.slice(0, 12).map(async (x) => h(`button.pl-lendVault-pick${x === st.pick ? ".is-on" : ""}`, { type: "button", "aria-pressed": String(x === st.pick), "data-tip": "Pledge this one", onclick: () => ((st.pick = x), body.redraw(), bar.redraw()) }, tokenImg(x), h("span", await nftName(x))))))
        : h("p.dim", "You hold nothing the vault lends against: a bare, idle hero, unequipped gear, or a drop NFT of an open collection."),
    );
  });
  const castBorrow = async () => {
    const from = C.accounts[PEPE];
    const heroes = makeId(KIND.HERO, 0n);
    const tv = await view("LendVaultViewFacet", "lendVaultTerms", [heroes]);
    if (!BigInt(tv.maxPrincipal)) throw refuse("Heroes can't be borrowed against right now: the floor is missing or stale, the vault is empty, or heroes are closed.");
    let ids = (await nftsOf(from, heroes, { forPools: true })).filter((x) => kindOf(x) === KIND.HERO);
    if (!ids.length) {
      await castMint(PEPE);
      ids = (await nftsOf(from, heroes, { forPools: true })).filter((x) => kindOf(x) === KIND.HERO);
    }
    if (!ids.length) throw refuse("Pepe has no bare, idle hero to pledge.");
    const half = BigInt(tv.maxPrincipal) / 2n;
    return sendAs("LendVaultFacet", "lendVaultBorrow", [ids[ids.length - 1], half < MIN_PRINCIPAL ? MIN_PRINCIPAL : half], { from, label: `${nm(PEPE)} borrows from the vault` });
  };
  const pepeVerb = (big) => verb("Pepe borrows against a hero", "Pepe calls lendVaultBorrow from his own account: pledges a bare, idle hero (minting one at the Hero Hall first if he has none) for half the most heroes may draw now", castBorrow, { icon: "🐸", kind: big ? "primary" : "ghost", big, fn: "LendVaultFacet.lendVaultBorrow", xp: 15, sound: "coins", done: "Pepe borrowed", after: () => chat(PEPE, "Cash now, hero later. I'll be back before the deadline. Probably.") });
  const floorVerb = (big) => verb("Publish today's hero floor", `lendVaultPushFloor: the owner publishes ${fmtEth(HERO_FLOOR(), 2)} as the value of a hero; it is believed for 6 hours. Only the diamond's owner may.`, () => sendAs("LendVaultAdminFacet", "lendVaultPushFloor", [makeId(KIND.HERO, 0n), HERO_FLOOR()], { label: "Publish the hero floor" }), { icon: "📜", big, kind: big ? "primary" : "ghost", fn: "LendVaultAdminFacet.lendVaultPushFloor", xp: 10, sound: "stamp", done: "Floor published", after: () => chat(MERLINA, "A fresh floor: heroes may borrow for the next six hours.") });
  // the main action: borrow when it can work; else what unblocks it
  const bar = live(async () => {
    const [v, terms] = await Promise.all([view("LendVaultViewFacet", "lendVaultSummary"), termsAll()]);
    if (v.frozen) {
      // a loan is past its deadline: seize it once its hour of grace is over; before that its borrower may still repay
      let late = null;
      for (const id of await view("LendVaultViewFacet", "lendVaultActiveLoans")) {
        const d = await view("LendVaultViewFacet", "lendVaultDue", [id]);
        if (d.overdue && (!late || d.seizable)) late = { id, d };
        if (late?.d.seizable) break;
      }
      if (late?.d.seizable)
        return h("div.station-actions", verb("Seize the overdue loan", "lendVaultSeize: hands the overdue loan's NFT to the hall (open to anyone once its deadline and hour of grace have passed), which writes the loss off the exit price and unfreezes the vault", () => sendAs("LendVaultFacet", "lendVaultSeize", [late.id], { label: `Seize vault loan #${late.id}` }), { icon: "⚖️", big: true, kind: "danger", fn: "LendVaultFacet.lendVaultSeize", xp: 20, sound: "stamp", done: "Seized into the hall", after: (r, b) => seized(b, true) }));
      if (late && isMe((await view("LendVaultViewFacet", "lendVaultLoan", [late.id])).borrower))
        return h("div.station-actions", verb("Repay your late loan", "lendVaultRepay: you are inside the hour of grace; repaying in full gets your NFT back and unfreezes the vault (any shortfall from your wallet)", async () => sendAs("LendVaultFacet", "lendVaultRepay", [late.id, MAX], { value: await ethShortfall(plus(late.d.total, 50n)), label: `Repay vault loan #${late.id}` }), { icon: "💵", big: true, kind: "gold", fn: "LendVaultFacet.lendVaultRepay", xp: 30, sound: "cashout", done: "Loan repaid", after: (r, b) => repaid(r, b) }));
      if (late && NET.testnet)
        return h("div.stack", h("div.row", clock(Number(late.d.seizableAt), await now(), { prefix: "Seizable in", ready: "Seizable now", tip: "lendVaultDue.seizableAt: the deadline plus the hour of grace, on the chain's real clock" })), h("small.mute", `Loan #${late.id} is past its deadline: its borrower has the hour of grace to repay, after that anyone may seize it. Deposits and withdrawals wait until then.`), h("div.station-actions", verb("Read the loan", "lendVaultDue: what the late loan owes now and when its grace ends (a read, no transaction)", async () => (await view("LendVaultViewFacet", "lendVaultDue", [late.id]), true), { icon: "🔎", big: true, kind: "ghost", xp: 2, done: "Read" })));
      if (late)
        return h("div.station-actions", verb("Wait out the grace hour", "Time machine: the late borrower has an hour of grace to repay; this moves the clock past it, after which anyone may seize the loan", async () => timeTravel(Math.max(1, Number(late.d.seizableAt) - (await now()) + 30)), { icon: "⏩", big: true, kind: "ghost", quest: "time", sound: "time", xp: 5, done: "The grace hour is over", local: true, after: () => chat(MERLINA, "Grace is over. Anyone may seize that loan now.") }));
    }
    const pourIn = NET.testnet ? MIN_PRINCIPAL : E18; // the smallest loan, on the testnet
    if (BigInt(v.idle) < MIN_PRINCIPAL) return h("div.station-actions", verb(`Lend ${fmtEth(pourIn, 2)}`, `lendVaultDeposit: ${fmtEth(pourIn, 2)} of yours (any shortfall from your wallet) goes into the vault for shares, so it has something to lend${NET.testnet ? " (the smallest loan it can make)" : ""}`, async () => {
        const shares = await view("LendVaultViewFacet", "lendVaultPreviewDeposit", [pourIn]);
        return sendAs("LendVaultFacet", "lendVaultDeposit", [pourIn, (BigInt(shares) * 99n) / 100n], { value: await ethShortfall(pourIn), label: "Deposit ETH into the Pooled Vault" });
      }, { icon: "🫗", big: true, fn: "LendVaultFacet.lendVaultDeposit", xp: 25, sound: "coin", fx: "coins", done: "ETH deposited", after: () => chat(MERLINA, "The jar has ETH to lend now. Pick an NFT and draw against it.") }));
    const bag = await bagOf(me());
    const tv = new Map(terms.map((x) => [x.key, x.t]));
    const pick = bag.includes(st.pick) ? st.pick : bag.find((x) => tv.get(keyOf(x))?.enabled);
    const pt = pick !== undefined && pick !== null ? tv.get(keyOf(pick)) : null;
    if (!pt) return h("div.station-actions", verb("Mint a hero to pledge", "heroMint at the Hero Hall: mints you a fresh, idle, bare hero to pledge here", async () => mintMine("Pledge"), { icon: "🦸", big: true, fn: "HeroFacet.heroMint", xp: 20, sound: "powerup", fx: "magic", done: "A hero joins you" }), pepeVerb(false));
    if (!pt.fresh && NET.testnet && !isOwner()) {
      // only the owner publishes floors, and one is believed for 6 hours: meanwhile the jar still takes deposits
      const t = await now();
      const shares = verb(`Deposit ${fmtEth(MIN_PRINCIPAL, 2)} meanwhile`, `lendVaultDeposit: ${fmtEth(MIN_PRINCIPAL, 2)} of yours (any shortfall from your wallet) joins the vault for shares while borrowing waits for a floor`, async () => {
        const sh = await view("LendVaultViewFacet", "lendVaultPreviewDeposit", [MIN_PRINCIPAL]);
        return sendAs("LendVaultFacet", "lendVaultDeposit", [MIN_PRINCIPAL, (BigInt(sh) * 99n) / 100n], { value: await ethShortfall(MIN_PRINCIPAL), label: "Deposit ETH into the Pooled Vault" });
      }, { icon: "🫗", big: true, fn: "LendVaultFacet.lendVaultDeposit", xp: 20, sound: "coin", fx: "coins", done: "ETH deposited" });
      return h("div.stack", h("p.pl-lendVault-frozen", { "data-tip": "lendVaultTerms: hasFloor, staleAt" }, pt.hasFloor ? `📜 This collection's floor went stale ${fmtLeft(Math.max(0, t - Number(pt.staleAt)))} ago: a floor is believed for 6 hours, and only the diamond's owner publishes a new one. Borrowing against it waits for them.` : "📜 This collection has no floor yet: only the diamond's owner publishes one, and borrowing against it waits for them."), h("div.station-actions", shares, kindOf(pick) === KIND.HERO ? floorVerb(false) : null));
    }
    if (!pt.fresh) {
      if (kindOf(pick) === KIND.HERO) return h("div.station-actions", floorVerb(true), pepeVerb(false));
      return h("div.station-actions", verb("Publish a floor →", "This collection has no fresh floor: the owner publishes one in the Owner's desk below", async () => (st.deskFold?.setAttribute("open", ""), st.deskFold?.scrollIntoView({ block: "start" }), true), { icon: "📜", big: true, done: "To the owner's desk" }), pepeVerb(false));
    }
    return h(
      "div.station-actions",
      verb("Pledge and borrow", "lendVaultBorrow: the NFT you picked goes into the vault's escrow and the ETH (less any origination fee) into your ledger, at the collection's terms", async () => {
        const id = st.pick ?? pick;
        const t = await view("LendVaultViewFacet", "lendVaultTerms", [keyOf(id)]);
        let principal = BigInt(t.maxPrincipal);
        if (String(amt.value).trim()) principal = wei(amt, "ETH to draw");
        if (!principal) throw refuse("Nothing can be drawn against that collection right now.");
        return sendAs("LendVaultFacet", "lendVaultBorrow", [id, principal], { label: "Pledge an NFT at the Pooled Vault" });
      }, {
        icon: "🤝", big: true, fn: "LendVaultFacet.lendVaultBorrow", xp: 35, sound: "coins", done: "Loan drawn",
        after: (r, b) => {
          const e = eventOf(r, "LendVaultBorrowed");
          flyTo(b, "#hud-send", { icon: "Ξ", count: 8 });
          if (e) floatText(b, `+${fmtEth(BigInt(e.principal) - BigInt(e.originationFee), 4)}`, { kind: "gain", big: true });
          chat(MERLINA, "The ETH is yours, the NFT is mine until you repay. The loan book keeps the clock.");
        },
      }),
      pepeVerb(false),
    );
  });
  return station({
    icon: "🏦",
    title: "The lending desk",
    desc: "Pick an NFT and draw ETH against it: up to the collection's loan-to-value share of its published floor, at its APR, for its term. The floor must be fresh (6 hours).",
    glow: true,
    children: [body, h("div.pl-lendVault-form", h("label.field", "ETH to draw (empty = max)", amt)), bar, st.chat],
  });
}

// --- the loan book ----------------------------------------------------------------------------------------
function clockOf(d, t) {
  const left = Number(d.deadline) - t;
  if (d.seizable) return h("span.pl-lendVault-clock.is-dead", { "data-tip": "Past the deadline and the 1-hour grace: anyone may seize it into the hall" }, "⚠️ OVERDUE");
  if (d.overdue || left <= 0) return h("span.pl-lendVault-clock.is-late", { "data-tip": "Past the deadline: deposits and withdrawals wait; the borrower can still repay during the 1-hour grace" }, "⏰ Grace ", clock(Number(d.seizableAt), t, { prefix: "", ready: "over", onReady: () => refreshAll() }));
  return h(`span.pl-lendVault-clock${left < DAY ? ".is-red" : left < 3 * DAY ? ".is-amber" : ""}`, { "data-tip": "Time to the deadline, on the chain's clock (then 1 hour of grace)" }, "⏳ Due in ", clock(Number(d.deadline), t, { prefix: "", ready: "now", onReady: () => refreshAll() }));
}
function loanBook() {
  const body = live(async () => {
    const [ids, n, t] = await Promise.all([view("LendVaultViewFacet", "lendVaultActiveLoans"), view("LendVaultViewFacet", "lendVaultLoanCount"), now()]);
    if (!ids.length) return h("div.pl-lendVault-none", h("span", { "aria-hidden": "true" }, "📒"), h("p", n ? `No loans running. ${n} drawn so far.` : "No loans yet. Borrow at the lending desk."));
    const rows = [];
    for (const id of [...ids].slice(-8).reverse()) {
      const [l, d] = await Promise.all([view("LendVaultViewFacet", "lendVaultLoan", [id]), view("LendVaultViewFacet", "lendVaultDue", [id])]);
      const mine = isMe(l.borrower);
      const ours = canSignFor(l.borrower); // the testnet's other players sign their own moves
      rows.push(
        h(
          `div.pl-lendVault-row${d.seizable ? ".is-dead" : ""}`,
          h("div.pl-lendVault-coll", tokenImg(l.tokenId, "Collateral")),
          h(
            "div.stack",
            h("div.pl-lendVault-rowhead", h("b", `Loan #${id}`), h("span.pl-lendVault-what", await nftName(l.tokenId)), clockOf(d, t)),
            h("div.pl-lendVault-parties", h("span", `${nameOfAddr(l.borrower)}${mine ? " (you)" : ""}`), h("i", "owes the vault")),
            rewards([
              { icon: "Ξ", text: `${fmtEth(l.principal, 4)} of ${fmtEth(l.borrowed, 4)} at ${pct(l.aprBps)} APR`, kind: "ice" },
              { icon: "🧾", text: `owed now ${fmtEth(d.total, 6)} (interest ${fmtEth(d.interest, 6)})`, kind: "gold" },
            ]),
            h(
              "div.station-actions",
              !ours ? h("small.mute", "Another player's loan: only they can repay or surrender it.") : null,
              ours ? verb(mine ? "Repay in full" : `${nameOfAddr(l.borrower)} repays`, `lendVaultRepay, sent by ${who(l.borrower)}: interest first, then principal; anything above the debt is trimmed. Clearing it hands the NFT back. Works after the deadline until someone seizes it.`, async () => {
                const dd = await view("LendVaultViewFacet", "lendVaultDue", [id]);
                return sendAs("LendVaultFacet", "lendVaultRepay", [id, MAX], { from: l.borrower, value: await ethShortfall(plus(dd.total, 50n), l.borrower), label: `Repay vault loan #${id}` });
              }, { icon: "💵", kind: mine ? "gold" : "ghost", fn: "LendVaultFacet.lendVaultRepay", xp: 30, sound: "cashout", done: "Loan repaid", after: (r, b) => repaid(r, b) }) : null,
              ours ? verb(`Pay ${fmtEth(PART(), 3)}`, `lendVaultRepay(${fmtEth(PART(), 3)}), sent by ${who(l.borrower)}: a partial payment, interest first; the NFT stays until the debt is cleared`, async () => sendAs("LendVaultFacet", "lendVaultRepay", [id, PART()], { from: l.borrower, value: await ethShortfall(PART(), l.borrower), label: `Pay down vault loan #${id}` }), { icon: "🪙", kind: "ghost", fn: "LendVaultFacet.lendVaultRepay", xp: 10, sound: "coin", done: "Paid down" }) : null,
              ours ? verb("Surrender the NFT", `lendVaultSurrender, sent by ${who(l.borrower)} (the borrower): hands the NFT to the hall instead of repaying; anything it sells for above the debt still comes back to them`, () => sendAs("LendVaultFacet", "lendVaultSurrender", [id], { from: l.borrower, label: `Surrender the NFT of vault loan #${id}` }), { icon: "🏳️", kind: "ghost", fn: "LendVaultFacet.lendVaultSurrender", xp: 10, sound: "stamp", done: "NFT surrendered", after: (r, b) => seized(b, false) }) : null,
              verb("Seize it", "lendVaultSeize: anyone may hand an overdue loan's NFT to the hall once the deadline plus 1 hour has passed (earlier the contract refuses: LendVaultNotSeizable). It writes the loss down and lifts the freeze.", () => sendAs("LendVaultFacet", "lendVaultSeize", [id], { label: `Seize vault loan #${id}` }), { icon: "⚖️", kind: d.seizable ? "danger" : "ghost", fn: "LendVaultFacet.lendVaultSeize", xp: 20, sound: "stamp", done: "Seized into the hall", after: (r, b) => seized(b, true) }),
            ),
          ),
        ),
      );
    }
    return h("div.pl-lendVault-rows", rows);
  });
  return station({
    icon: "📒",
    title: "The loan book",
    desc: NET.testnet ? "Every running loan: what's owed by the second and the clock to its deadline, on the chain's real clock. Amber at 3 days, red at 1. Past the deadline the vault freezes; after an hour of grace anyone may seize it." : "Every running loan: what's owed by the second and the clock to its deadline. Amber at 3 days, red at 1. Past the deadline the vault freezes; after an hour of grace anyone may seize it.",
    wide: true,
    children: [body],
    actions: [
      verb("Wait a day", "Time machine: moves your private chain's clock forward 1 day; interest grows and deadlines come closer", () => timeTravel(DAY), { icon: "⏩", kind: "ghost", xp: 5, quest: "time", sound: "time", done: "A day passes", local: true }),
      verb("Skip past a deadline", "Time machine: jumps the clock past the nearest running loan's deadline and its hour of grace, so it can be seized (the vault is frozen from the deadline until it is repaid or seized)", async () => {
        const [ids, t] = await Promise.all([view("LendVaultViewFacet", "lendVaultActiveLoans"), now()]);
        let soon = 0;
        for (const id of ids) {
          const d = await view("LendVaultViewFacet", "lendVaultDue", [id]);
          if (!d.seizable && (!soon || Number(d.seizableAt) < soon)) soon = Number(d.seizableAt);
        }
        if (!soon) throw refuse("No running loan is still inside its deadline.");
        return timeTravel(Math.max(1, soon - t + 60));
      }, { icon: "⏭️", kind: "danger", xp: 5, quest: "time", sound: "time", done: "A deadline passed", local: true, after: () => chat(MERLINA, "Someone missed their deadline. The jar is frozen until that loan is repaid or seized.") }),
    ],
  });
}
function repaid(r, b) {
  const e = eventOf(r, "LendVaultRepaid");
  if (e) floatText(b, `−${fmtEth(BigInt(e.interestPaid) + BigInt(e.principalPaid), 5)}`, { kind: "loss" });
  burst(b, { kind: "sparks", count: 24 });
  flash("rgba(198,240,0,.25)", 300);
  chat(MERLINA, eventOf(r, "LendVaultLoanClosed") ? "Paid in full: the NFT goes home, and the interest lifts what every share sells for." : "Paid down. The NFT stays with me until the debt is clear.");
}
function seized(b, byClock) {
  shake(b.closest(".pl-lendVault-row") ?? b, 8, 360);
  burst(b, { kind: "smoke", count: 26 });
  floatText(b, "To the hall", { kind: "crit", big: true });
  chat(MERLINA, byClock ? "The clock ran out. The NFT joins my hall and the loss is shared fairly: the vault is unfrozen." : "Handed over instead of repaid. It's in the hall now.");
}

// --- the hall of defaulted NFTs ----------------------------------------------------------------------------
function hall() {
  const buy = (l, from) => async () => {
    const x = await view("LendVaultViewFacet", "lendVaultLoan", [l.id]);
    if (NET.testnet && !isMe(from) && BigInt(x.hallPrice) > ethAmount(1)) throw refuse(`Dave keeps his test ETH for gas: at ${fmtEth(x.hallPrice, 4)} this one is yours to buy.`);
    return sendAs("LendVaultFacet", "lendVaultBuyDefaulted", [l.id, x.hallPrice], { from, value: await ethShortfall(x.hallPrice, from), label: `Buy ${await nftName(x.tokenId)} from the vault's hall` });
  };
  const body = live(async () => {
    const ids = [...(await view("LendVaultViewFacet", "lendVaultHall"))];
    if (!ids.length) return h("div.pl-lendVault-none", h("span", { "aria-hidden": "true" }, "🏛️"), h("p", "The hall is empty: every borrower has kept their word, so far."));
    const cards = [];
    for (const id of ids.slice(-8).reverse()) {
      const l = await view("LendVaultViewFacet", "lendVaultLoan", [id]);
      const surplus = BigInt(l.hallPrice) > BigInt(l.hallDebt) ? BigInt(l.hallPrice) - BigInt(l.hallDebt) : 0n;
      cards.push(
        h(
          "div.pl-lendVault-plinth",
          tokenImg(l.tokenId, "Defaulted NFT"),
          h("b", await nftName(l.tokenId)),
          h("small", `taken from ${nameOfAddr(l.borrower)} · debt ${fmtEth(l.hallDebt, 4)}`),
          h("span.pl-lendVault-price", { "data-tip": surplus ? `${fmtEth(surplus, 4)} above the debt would go to ${nameOfAddr(l.borrower)}` : "Every wei goes back into the vault" }, `🏷️ ${fmtEth(l.hallPrice, 4)}`),
          h(
            "div.station-actions",
            verb("Buy it", "lendVaultBuyDefaulted: pay the asking price (from your ledger, any shortfall from your wallet); the vault is made whole up to the debt and anything above goes to the old borrower", buy(l, me()), { icon: "🛒", kind: "gold", fn: "LendVaultFacet.lendVaultBuyDefaulted", xp: 30, sound: "coins", win: () => true, done: "Bought from the hall", after: (r, b) => {
              const e = eventOf(r, "LendVaultHallSold");
              burst(b, { kind: "gems", count: 30 });
              if (e) floatText(b, `recovered ${fmtEth(e.recovered, 4)}`, { kind: "gain" });
              chat(MERLINA, "Sold. The depositors are made whole as far as the price goes.");
            } }),
            verb("Dave buys it", "Diamond Dave calls lendVaultBuyDefaulted from his own account at the asking price", buy(l, C.accounts[DAVE]), { icon: "💎", kind: "ghost", fn: "LendVaultFacet.lendVaultBuyDefaulted", xp: 10, sound: "coins", done: "Dave bought it", after: () => chat(DAVE, "A hall bargain. Into the cold wallet it goes, forever.") }),
          ),
        ),
      );
    }
    return h("div.pl-lendVault-hall", cards);
  });
  return station({
    icon: "🏛️",
    title: "The hall of defaulted NFTs",
    desc: "NFTs the vault took. Their principal left the exit price the moment they arrived (deposits still pay for what they'll recover); whatever they sell for comes back, up to the debt, and any surplus goes to the borrower who lost them.",
    wide: true,
    children: [body],
  });
}

// --- your loans ---------------------------------------------------------------------------------------
function yours() {
  const body = live(async () => {
    const ids = [...(await view("LendVaultViewFacet", "lendVaultLoansOf", [me()]))];
    if (!ids.length) return h("p.dim", "You haven't drawn a loan here yet.");
    const rows = [];
    for (const id of ids.slice(-6).reverse()) {
      const l = await view("LendVaultViewFacet", "lendVaultLoan", [id]);
      const holder = await view("LendVaultViewFacet", "lendVaultLoanOfToken", [l.tokenId]);
      rows.push(h("li", { "data-tip": "lendVaultLoan / lendVaultLoanOfToken" }, `#${id} ${await nftName(l.tokenId)}: ${STATUS[Number(l.status)]}, drew ${fmtEth(l.borrowed, 4)}, paid ${fmtEth(l.interestPaid, 6)} interest${BigInt(holder) ? ` (the vault holds it for loan #${holder})` : ""}.`));
    }
    return h("ul.pl-lendVault-list", rows);
  });
  return station({ icon: "📔", title: "Your loans", desc: "Every loan you drew at the Pooled Vault, newest first.", children: [body] });
}

// --- the owner's desk ----------------------------------------------------------------------------------
function office() {
  const ltv = h("input", { type: "number", min: 0, max: 50, step: "any", value: "30", "aria-label": "Loan-to-value in percent", "data-tip": "The share of the floor a loan may draw, in percent (at most 50%)" });
  const apr = h("input", { type: "number", min: 0, max: 200, step: "any", value: "15", "aria-label": "Yearly interest in percent", "data-tip": "Simple yearly interest on new loans, in percent (at most 200%)" });
  const days = h("input", { type: "number", min: 1, max: 365, step: 1, value: "30", "aria-label": "Loan length in days", "data-tip": "Days from drawing a loan to its deadline (1 to 365)" });
  const floor = ethInput(NET.testnet ? "0.05" : "1", "Floor in ETH", "The owner's value of one NFT of the collection picked, in ETH (at most 10,000); believed for 6 hours");
  const orig = h("input", { type: "number", min: 0, max: 1, step: "any", value: "0", "aria-label": "Origination fee in percent", "data-tip": "Taken from each draw for the treasury, in percent (at most 1%)" });
  const ifee = h("input", { type: "number", min: 0, max: 20, step: "any", value: "10", "aria-label": "Interest fee in percent", "data-tip": "The treasury's share of interest paid, in percent (at most 20%)" });
  const cap = ethInput("100", "Deposit cap in ETH", "The most the vault may hold and lend, in ETH (at most 100,000)");
  const hallPrice = ethInput("0.05", "Hall price in ETH", "A new asking price for the newest NFT in the hall (0.01 to 10,000 ETH)");
  const body = live(async () => {
    const [cols, lim, v] = await Promise.all([collections({ forPools: true }), view("LendVaultViewFacet", "lendVaultLimits"), view("LendVaultViewFacet", "lendVaultSummary")]);
    if (st.owner === null || !cols.some((x) => x.key === st.owner)) st.owner = cols[0]?.key ?? null;
    const chips = await Promise.all(cols.map(async (x) => [x, await view("LendVaultViewFacet", "lendVaultTerms", [x.key])]));
    const stray = BigInt(await call(G.diamond, "LedgerFacet", "balanceOf", [v.escrow, 1n], me())) - BigInt(v.idle);
    return h(
      "div.stack",
      h("div.row", chips.map(([x, t]) => h("button.chip.btnlike", { type: "button", "aria-pressed": String(x.key === st.owner), "data-tip": `${x.label}: ${t.enabled ? "open" : "closed"} for loans, ${t.activeLoans} running (lendVaultTerms)`, onclick: () => ((st.owner = x.key), body.redraw()) }, `${t.enabled ? "✅" : "⛔"} ${x.label}`))),
      h("small.mute", { "data-tip": "lendVaultLimits / lendVaultSummary" }, `Bounds: LTV ≤ ${pct(lim.maxLtvBps)}, APR ≤ ${pct(lim.maxAprBps)}, loans ${fmtLeft(Number(lim.minLoanDuration))} to ${fmtLeft(Number(lim.maxLoanDuration))}, at least ${fmtEth(lim.minPrincipal, 2)}; a floor lives ${fmtLeft(Number(lim.floorMaxAge))}, grace ${fmtLeft(Number(lim.seizeGrace))}, at most ${lim.maxActiveLoans} loans running. Fees for new loans (each loan keeps the fees it was drawn at): origination ${pct(v.originationFeeBps)}, interest ${pct(v.interestFeeBps)} to ${who(v.treasury)}. Cap ${fmtEth(v.depositCap, 0)}. Lifetime: lent ${fmtEth(v.totalBorrowed, 3)}, interest kept ${fmtEth(v.totalInterestEarned, 5)}, written off ${fmtEth(v.totalWrittenOff, 3)}, recovered ${fmtEth(v.totalRecovered, 3)}.`),
      stray > 0n ? h("p.pl-lendVault-hint", `🧹 ${fmtEth(stray, 4)} sits in the escrow outside the vault's books: sweep it.`) : null,
    );
  });
  const col = () => {
    if (st.owner === null) throw refuse("No collections yet.");
    return st.owner;
  };
  return station({
    icon: "🗝️",
    title: "The keeper's levers",
    desc: "The diamond's owner sets each collection's terms and floor, the fees, the deposit cap and the hall's prices, and returns ETH that reached the escrow outside the books.",
    tags: [{ text: "👑 Owner only", kind: "gold", tip: "Anyone else is refused (NotContractOwner)" }],
    children: [body, h("div.pl-lendVault-form", h("label.field", "LTV (%)", ltv), h("label.field", "APR (%)", apr), h("label.field", "Loan days", days), h("label.field", "Floor (ETH)", floor), h("label.field", "Origination fee (%)", orig), h("label.field", "Interest fee (%)", ifee), h("label.field", "Deposit cap (ETH)", cap), h("label.field", "Hall price (ETH)", hallPrice))],
    actions: [
      verb("Open for loans", "lendVaultSetTerms(enabled): the collection picked lends at these LTV, APR and days from now on. Only the diamond's owner may.", () => sendAs("LendVaultAdminFacet", "lendVaultSetTerms", [col(), true, pctBps(ltv, "LTV"), pctBps(apr, "APR"), BigInt(Math.round(Number(days.value) || 0)) * BigInt(DAY)], { label: "Set the vault's terms" }), { icon: "✅", kind: "ghost", fn: "LendVaultAdminFacet.lendVaultSetTerms", xp: 15, sound: "stamp", done: "Terms set" }),
      verb("Close to new loans", "lendVaultSetTerms(disabled): no new loans against the collection picked; running loans carry on. Only the diamond's owner may.", () => sendAs("LendVaultAdminFacet", "lendVaultSetTerms", [col(), false, pctBps(ltv, "LTV"), pctBps(apr, "APR"), BigInt(Math.round(Number(days.value) || 0)) * BigInt(DAY)], { label: "Close a collection to new loans" }), { icon: "⛔", kind: "ghost", fn: "LendVaultAdminFacet.lendVaultSetTerms", xp: 10, done: "Collection closed" }),
      verb("Publish the floor", "lendVaultPushFloor: the value of one NFT of the collection picked; borrowing against it is open for 6 hours. Only the diamond's owner may.", () => sendAs("LendVaultAdminFacet", "lendVaultPushFloor", [col(), wei(floor, "Floor")], { label: "Publish a collection floor" }), { icon: "📜", kind: "ghost", fn: "LendVaultAdminFacet.lendVaultPushFloor", xp: 10, sound: "stamp", done: "Floor published" }),
      verb("Set fees", "lendVaultSetFees: the origination fee and the treasury's share of interest, for loans drawn from now on (running loans keep theirs). Only the diamond's owner may.", () => sendAs("LendVaultAdminFacet", "lendVaultSetFees", [pctBps(orig, "Origination fee"), pctBps(ifee, "Interest fee")], { label: "Set the vault's fees" }), { icon: "🧾", kind: "ghost", fn: "LendVaultAdminFacet.lendVaultSetFees", xp: 10, done: "Fees set" }),
      verb("Set the deposit cap", "lendVaultSetDepositCap: the most the vault may hold and lend. Only the diamond's owner may.", () => sendAs("LendVaultAdminFacet", "lendVaultSetDepositCap", [wei(cap, "Deposit cap")], { label: "Set the vault's deposit cap" }), { icon: "🧢", kind: "ghost", fn: "LendVaultAdminFacet.lendVaultSetDepositCap", xp: 10, done: "Cap set" }),
      verb("Reprice the hall", "lendVaultSetHallPrice: a new asking price for the newest NFT in the hall; a surplus over its debt would go to its old borrower, and the entry price follows the new price. Only the diamond's owner may.", async () => {
        const ids = [...(await view("LendVaultViewFacet", "lendVaultHall"))];
        if (!ids.length) throw refuse("The hall is empty.");
        return sendAs("LendVaultAdminFacet", "lendVaultSetHallPrice", [ids[ids.length - 1], wei(hallPrice, "Hall price")], { label: "Reprice a hall NFT" });
      }, { icon: "🏷️", kind: "ghost", fn: "LendVaultAdminFacet.lendVaultSetHallPrice", xp: 10, done: "Hall repriced" }),
      verb(`Drop ${fmtEth(PART(), 3)} in`, `A plain ledger transfer (LedgerFacet.transfer) of ${fmtEth(PART(), 3)} (topped up from your wallet first if needed) straight into the vault's escrow: outside the books, so the sweep can return it`, async () => {
        const v = await view("LendVaultViewFacet", "lendVaultSummary");
        await ensureEth(PART());
        return sendAs("LedgerFacet", "transfer", [v.escrow, 1n, PART()], { label: "Drop ETH into the vault's escrow" });
      }, { icon: "🌊", kind: "ghost", xp: 5, done: "ETH dropped in" }),
      verb("Sweep the strays", "lendVaultSweepStranded(ETH): returns ETH above the vault's idle books to you (never depositors' ETH or collateral). Only the diamond's owner may.", () => sendAs("LendVaultAdminFacet", "lendVaultSweepStranded", [1n, me()], { label: "Sweep stray ETH home" }), { icon: "🧹", kind: "ghost", fn: "LendVaultAdminFacet.lendVaultSweepStranded", xp: 10, done: "Strays swept" }),
    ],
  });
}
