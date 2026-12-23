// The Valley Bank: A lender escrows ETH in an
// offer for any NFT of a whitelisted collection; a holder pledges one and gets
// the ETH at once; repay principal plus interest before the deadline (plus a
// one-hour grace), or the lender takes the NFT. Diamond Dave runs the vault.
//   The loan ledger    every loan, its collateral and its deadline, ticking red
//   The teller window  borrow: pledge an NFT against an open offer
//   The vault          lend: post an offer and watch the cast pledge to you
//   Your book          your offers and loans
//   The manager's office  whitelists, fees, strays (owner only)
import { C, NET, TOKEN, call, headBlock, iface, KIND, kindOf, makeId, parseUnits, subOf, timeTravel } from "../../chain.js";
import { CAST, G, me, refreshAll, sendAs, view } from "../../game.js";
import { P } from "../../state.js";
import { clear, h } from "../../ui.js";
import { eventOf, fmtSend, isOwner, live, pct, refuse } from "../../screens/kit.js";
import { fmtEth } from "../../screens/farms/common.js"; // three more ETH decimals on the testnet
import { ZERO, collectionName, collections, ensureEth, ensureSend, ethAmount, ethPresets, ethShortfall, ethText, isMe, nftName, nftsOf, now, seedOf, who, jsonImage } from "../../screens/farms/common.js";
import { castMint } from "../../screens/kingdom/common.js";
import { burst, flash, floatText, flyTo, pulse, shake } from "../../engine/juice.js";
import { countdown, fmtLeft, grid, presets, rewards, say, stat, station, tile, useCss, verb } from "../../engine/ui-game.js";
import { isSendlingId, sendlingIdOf } from "../../meta/sendlings/data.js";
import { travelsWith } from "./travels.js";
import { plusBps as plus } from "../../helpers.js";

const DAVE = 4;
const PEPE = 7;
const DAY = 86400;
const HOUR = 3600;
const E18 = 10n ** 18n;
const STATUS = ["", "Active", "Repaid", "Defaulted"];
const st = { offer: null, pledge: null, col: null, apr: 1500n, days: 14n, chat: null, owner: null, pin: null };

// --- Sendling loan offers (#40 and #8 of the f4d8199 check) ------------------------------------------------------------
// An offer on the Sendling collection names one Sendling and pins what travels with it: the lender commits to the travel
// hash it was shown and a Fuel floor (nftLoanCreateOfferPinned). A world whose NFT loan facet predates that (the call
// isn't on its diamond) gets no Sendling offers from the page at all, and the page never reads a pin off the offer
// struct (it isn't there): only nftLoanOfferPin, and only for a Sendling offer.
let pinP = null;
/** Does this world's diamond serve the pinned Sendling offer? (asked once a visit, by the loupe) */
const pinnable = () =>
  (pinP ??= (async () => {
    try {
      const s = iface("NftLoanFacet").getFunction("nftLoanCreateOfferPinned").selector;
      return BigInt(await call(G.diamond, "DiamondLoupeFacet", "facetAddress", [s], me())) !== 0n;
    } catch {
      return false;
    }
  })());
/** The pin of Sendling offer `o` ({ pin, minFuel }), or null for any other offer or a world without it. */
async function pinOf(o) {
  if (!isSendlingId(o.collection) || !(await pinnable())) return null;
  try {
    const [pin, minFuel] = await call(G.diamond, "NftLoanFacet", "nftLoanOfferPin", [o.id], me());
    return BigInt(pin) ? { pin, minFuel: BigInt(minFuel) } : null;
  } catch {
    return null;
  }
}
const ADOPTED = 4;
/** What Sendling #`serial` is at `stage` when it is not an adopted Sendling (R19 of the c0b2dc9 check). */
const loanStageWords = (serial, stage) =>
  stage === 2
    ? `Sendling #${serial} is a Toy Box being opened (its seed can be known before it settles)`
    : stage === 1
      ? `Sendling #${serial} is a sealed Toy Box`
      : stage === 3
        ? `Sendling #${serial} is an opened Toy Box, not adopted yet`
        : stage === 5
          ? `Sendling #${serial} was sent off`
          : `There is no Sendling #${serial} yet`;
const pinText = (p) => `pinned: travel hash ${String(p.pin).slice(0, 10)}…, Fuel at least ${fmtSend(p.minFuel, 0)}`;
const meIdx = () => P.player ?? 0;
const nm = (i) => `${CAST[i].emoji} ${CAST[i].name()}`;
/** A cast member's first name for an address ("Pepe the Hodler"), else the chain's name for it. */
const nameOfAddr = (a) => {
  const i = C.accounts.findIndex((x) => x.toLowerCase() === String(a).toLowerCase());
  return i >= 0 ? CAST[i].name() : who(a);
};
/** Whether the game can send for `a`: the player, or (on the testnet) a cast member the server signs for. Another player's loan is theirs to settle. */
const signable = (a) => C.accounts.some((x) => x.toLowerCase() === String(a).toLowerCase());
/** countdown() for a time still ahead; a plain "ready" chip once it has passed (so a redraw never re-rings it). */
const clock = (ts, t, o) => (Number(ts) > t ? countdown(Number(ts), o) : h("span.countdown.chip.is-ready", o.tip ? { "data-tip": o.tip } : {}, o.ready));
/** A collapsed shelf of secondary stations at the bottom of the building. */
const fold = (title, sub, tip, ...stations) => h("details.pl-nftLoan-fold", h("summary", { "data-tip": tip }, title, h("small", sub)), grid(...stations));
const pctBps = (input, what) => {
  const v = Number(input.value);
  if (!Number.isFinite(v) || v < 0) throw refuse(`${what}: "${input.value}" is not a percentage`);
  return BigInt(Math.round(v * 100));
};
const chat = (who, text) => st.chat && clear(st.chat, say(who, text));
const wei = (input, what) => {
  try {
    const v = parseUnits(String(input.value || "0").trim(), 18);
    if (v <= 0n) throw 0;
    return v;
  } catch {
    throw refuse(`${what}: "${input.value}" is not an amount above 0`);
  }
};
/** The NFTs of a collection an account holds (heroes, drops). */
const bagOf = (addr, key) => nftsOf(addr, key);
/** What `addr` may pledge for offer `o`: its one Sendling when `addr` holds it (a Sendling offer names one), else its bag. */
async function pledgeable(addr, o) {
  if (isSendlingId(o.collection)) {
    const holder = await view("LedgerFacet", "ledgerOwnerOf", [o.tokenId]).catch(() => null);
    return holder && String(holder).toLowerCase() === String(addr).toLowerCase() ? [BigInt(o.tokenId)] : [];
  }
  return (await bagOf(addr, o.collection)).filter((x) => !o.tokenId || x === o.tokenId);
}
/** Mints one NFT of a launchpad drop (a collection key) for cast member or player `i`, paid in its currency. */
async function mintDrop(i, key) {
  const c = subOf(key) >> 64n;
  const from = C.accounts[i];
  const [d, q] = await Promise.all([view("DropViewFacet", "dropAt", [c]), view("DropViewFacet", "dropQuote", [c, 1n])]);
  if (Number(d.phase) !== 2 || d.minted >= d.maxSupply) throw refuse(`${d.name} isn't open for minting right now: pick another collection.`);
  let value = 0n;
  if (d.payToken === TOKEN.ETH) value = await ethShortfall(q, from);
  else if (q) await ensureSend(q, from);
  return sendAs("DropFacet", "dropMint", [c, 1n, 0n, [], q], { from, value, label: `${nm(i)} mints a ${d.symbol} to pledge` });
}
/** Dave's loan: 0.2 game ETH, or the bank's smallest loan when that is more (nftLoanConfig.minPrincipal). */
async function daveLoan() {
  const cfg = await view("NftLoanViewFacet", "nftLoanConfig");
  return ethAmount(0.2) > cfg.minPrincipal ? ethAmount(0.2) : cfg.minPrincipal;
}
const daveTip = () => `Diamond Dave calls nftLoanCreateOffer from his own account: ${NET.testnet ? "the bank's smallest loan (0.001 ETH)" : `${ethText(0.2)} ETH`} at 15% APR for 14 days against any ${NET.testnet ? "Send Tomato (from the NFT Gallery, cheap to mint in SEND)" : "hero (or the first whitelisted collection)"}, open for 7 days`;
/** The whitelisted collection keys (outputs read by position: ethers' Result.keys is a method). */
async function whitelisted() {
  const r = await view("NftLoanViewFacet", "nftLoanCollections");
  return [...r[0]].filter((_, k) => r[1][k]).map(BigInt);
}

/**
 * A token's card image, read with a plain call so it never ticks another
 * building's Codex: a drop shows its own token URI's picture, anything else
 * the diamond's on-chain card (the Card Museum teaches those).
 */
function tokenImg(id, { cls, alt = "Token card" } = {}) {
  const img = h(`img.${cls}`, { alt, loading: "lazy", decoding: "async" });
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

export default {
  hostWho: DAVE,
  host: () => "Need ETH without selling? Pledge an NFT and walk out with the cash. Pay it back before the deadline and it's yours again. Miss it, and the lender keeps it. I never miss.",
  intro: [
    { who: DAVE, text: "Welcome to the Valley Bank. Lenders post offers here: so much ETH, at such an APR, for so many days, against any NFT of a collection we accept." },
    { who: DAVE, text: "Pledge one of yours and the ETH lands in your ledger at once. Interest runs by the second." },
    { who: DAVE, text: "Repay before the deadline, plus an hour's grace, and your NFT comes home. After that the lender may claim it. Watch the clocks: they turn red." },
  ],

  async ready() {
    const [mine, t] = await Promise.all([view("NftLoanViewFacet", "nftLoansOfBorrower", [me()]), now()]);
    for (const id of [...mine].slice(-6)) {
      const l = await view("NftLoanViewFacet", "nftLoanGet", [id]);
      if (Number(l.status) === 1 && Number(l.deadline) - t < DAY) return { count: 1, text: `Loan #${id} is due ${Number(l.deadline) > t ? "within a day" : "now"}: repay it to keep your NFT` };
    }
    const lent = await view("NftLoanViewFacet", "nftLoansOfLender", [me()]);
    for (const id of [...lent].slice(-6)) {
      const d = await view("NftLoanViewFacet", "nftLoanDue", [id]);
      const l = await view("NftLoanViewFacet", "nftLoanGet", [id]);
      if (Number(l.status) === 1 && d.defaulted) return { count: 1, text: `Loan #${id} defaulted: claim the collateral` };
    }
    return null;
  },

  play(root) {
    useCss("css/play/nftLoan.css");
    st.chat = h("div.pl-nftLoan-chat", { "aria-live": "polite" });
    root.append(grid(teller(), ledgerBoard(), vault(), fold("📔 Your book", "everything you offered, borrowed and lent", "Your offers and loans at the Valley Bank", book()), fold("👑 Owner's desk", "accepted collections, fees, strays", "Settings only the diamond's owner can change; anyone else is refused", office())));
  },
};

// --- the loan ledger -------------------------------------------------------------------------------------
function clockOf(l, due, t) {
  const left = Number(l.deadline) - t;
  const cls = due.defaulted ? ".is-dead" : left <= 0 ? ".is-late" : left < DAY ? ".is-red" : left < 3 * DAY ? ".is-amber" : "";
  if (due.defaulted) return h(`span.pl-nftLoan-clock${cls}`, { "data-tip": "Past the deadline and the 1-hour grace: the lender may claim the NFT" }, "⚠️ DEFAULTED");
  if (left <= 0) return h(`span.pl-nftLoan-clock${cls}`, { "data-tip": "Past the deadline: the borrower can still repay during the 1-hour grace" }, "⏰ Grace ", clock(due.repayBy, t, { prefix: "", ready: "over", onReady: () => refreshAll() }));
  return h(`span.pl-nftLoan-clock${cls}`, { "data-tip": "Time to the deadline, on the chain's clock (then 1 hour of grace)" }, "⏳ Due in ", clock(l.deadline, t, { prefix: "", ready: "now", onReady: () => refreshAll() }));
}
function ledgerBoard() {
  const body = live(async () => {
    const [n, t] = await Promise.all([view("NftLoanViewFacet", "nftLoanCount"), now()]);
    if (!n) return h("div.pl-nftLoan-none", h("span", { "aria-hidden": "true" }, "📒"), h("p", "No loans on the books yet. Borrow at the teller window, or lend from the vault."));
    const rows = [];
    for (let k = n - 1n; k >= 0n && rows.length < 8; k--) {
      const l = await view("NftLoanViewFacet", "nftLoanAt", [k]);
      const id = l.id;
      const s = Number(l.status);
      const due = s === 1 ? await view("NftLoanViewFacet", "nftLoanDue", [id]) : null;
      const youBorrow = isMe(l.borrower);
      const youLend = isMe(l.lender);
      rows.push(
        h(
          `div.pl-nftLoan-row${s === 1 ? (due.defaulted ? ".is-dead" : "") : s === 2 ? ".is-repaid" : ".is-seized"}`,
          h("div.pl-nftLoan-coll", tokenImg(l.tokenId, { cls: "pl-nftLoan-img", alt: "Collateral" })),
          h(
            "div.stack",
            h("div.pl-nftLoan-rowhead", h("b", `Loan #${id}`), h("span.pl-nftLoan-what", await nftName(l.tokenId)), s === 1 ? clockOf(l, due, t) : h(`span.chip${s === 2 ? ".green" : ".red"}`, s === 2 ? "✅ Repaid" : "⚖️ Collateral claimed")),
            h("div.pl-nftLoan-parties", h("span", `${who(l.borrower)}${youBorrow ? " (you)" : ""}`), h("i", s === 1 ? "owes" : s === 2 ? "repaid" : "lost the NFT to"), h("span", `${who(l.lender)}${youLend ? " (you)" : ""}`)),
            rewards([
              { icon: "Ξ", text: `${fmtEth(l.principal, 4)} at ${pct(l.aprBps)} APR`, kind: "ice" },
              due ? { icon: "🧾", text: `owed now ${fmtEth(due.total, 6)} (interest ${fmtEth(due.interest, 6)})`, kind: "gold" } : { icon: "🧾", text: `interest paid ${fmtEth(l.interestPaid, 6)}` },
            ]),
            s === 1
              ? h(
                  "div.station-actions",
                  !signable(l.borrower) ? h("small.mute", { "data-tip": "nftLoanRepay: only the borrower may repay" }, `Only ${who(l.borrower)}, the borrower, can repay it.`) : verb(youBorrow ? "Repay and get it back" : `${nameOfAddr(l.borrower)} repays`, `nftLoanRepay, sent by ${who(l.borrower)} (the borrower): principal plus interest from their ledger (any shortfall sent from their wallet with the call); the NFT goes back to them. Only before the deadline plus 1 hour.`, async () => {
                    const d = await view("NftLoanViewFacet", "nftLoanDue", [id]);
                    return sendAs("NftLoanFacet", "nftLoanRepay", [id], { from: l.borrower, value: await ethShortfall(plus(d.total, 50n), l.borrower), label: `Repay loan #${id}` });
                  }, { icon: "💵", kind: youBorrow ? "gold" : "ghost", fn: "NftLoanFacet.nftLoanRepay", xp: 30, sound: "cashout", done: "Loan repaid", after: (r, b) => repaid(r, b) }),
                  !signable(l.lender) ? h("small.mute", { "data-tip": "nftLoanClaimDefault: only the lender may claim, after the deadline and its grace" }, `Only ${who(l.lender)}, the lender, can claim it${due.defaulted ? " now" : " after the deadline and its grace"}.`) : verb(youLend ? "Claim the collateral" : `${nameOfAddr(l.lender)} claims it`, `nftLoanClaimDefault, sent by ${who(l.lender)} (the lender): after the deadline plus 1 hour of grace, the pledged NFT is theirs. Before that the contract refuses (NftLoanNotDefaulted).`, () => sendAs("NftLoanFacet", "nftLoanClaimDefault", [id], { from: l.lender, label: `Claim the collateral of loan #${id}` }), { icon: "⚖️", kind: due.defaulted ? "danger" : "ghost", fn: "NftLoanFacet.nftLoanClaimDefault", win: youLend ? () => true : undefined, xp: 20, sound: "stamp", done: "Collateral claimed", after: (r, b) => seized(b, l) }),
                )
              : null,
          ),
        ),
      );
    }
    return h("div.pl-nftLoan-rows", rows);
  });
  return station({
    icon: "📒",
    title: "The loan ledger",
    desc: "Every loan on the bank's books: who owes whom, what's owed by the second, and the clock to the deadline. It turns amber at 3 days, red at 1, then grace, then default.",
    wide: true,
    children: [body, st.chat],
    actions: [
      verb("Wait a day", "Time machine: moves your private chain's clock forward 1 day (one empty block); interest grows and deadlines come closer", () => timeTravel(DAY), { icon: "⏩", kind: "ghost", xp: 5, quest: "time", sound: "time", done: "A day passes", local: true }),
      verb("Skip past a deadline", "Time machine: jumps the chain's clock past the nearest active loan's deadline and its 1-hour grace, so the loan defaults", async () => {
        const [n, t] = await Promise.all([view("NftLoanViewFacet", "nftLoanCount"), now()]);
        let soon = 0;
        for (let k = 0n; k < n; k++) {
          const l = await view("NftLoanViewFacet", "nftLoanAt", [k]);
          if (Number(l.status) === 1) {
            const d = await view("NftLoanViewFacet", "nftLoanDue", [l.id]);
            if (!d.defaulted && (!soon || Number(d.repayBy) < soon)) soon = Number(d.repayBy);
          }
        }
        if (!soon) throw refuse("No active loan is still inside its deadline.");
        return timeTravel(Math.max(1, soon - t + 60));
      }, { icon: "⏭️", kind: "danger", xp: 5, quest: "time", sound: "time", done: "The deadline passed", local: true, after: () => chat(DAVE, "Clock ran out on someone. The lender may knock.") }),
    ],
  });
}
function repaid(r, b) {
  const e = eventOf(r, "NftLoanRepaid");
  if (e) floatText(b, `−${fmtEth(e.principal + e.interest, 5)}`, { kind: "loss" });
  burst(b, { kind: "sparks", count: 24 });
  flash("rgba(198,240,0,.25)", 300);
  chat(DAVE, "Paid in full. The NFT's back where it belongs. Pleasure doing business.");
}
function seized(b, l) {
  shake(b.closest(".pl-nftLoan-row") ?? b, 8, 360);
  burst(b, { kind: "smoke", count: 26 });
  floatText(b, "NFT seized", { kind: "crit", big: true });
  chat(DAVE, isMe(l.lender) ? "A deal's a deal. The collateral is yours now." : "The lender took the collateral. That's the bank's one rule: repay on time.");
}

// --- the teller window: borrow --------------------------------------------------------------------------
/** Open offers from others, newest first (at most 6). */
async function openOffers() {
  const [n, t] = await Promise.all([view("NftLoanViewFacet", "nftLoanOfferCount"), now()]);
  const offers = [];
  for (let k = n - 1n; k >= 0n && offers.length < 6; k--) {
    const o = await view("NftLoanViewFacet", "nftLoanOfferAt", [k]);
    if (o.active && Number(o.expiry) > t && !isMe(o.lender)) offers.push(o);
  }
  return offers;
}
function teller() {
  const body = live(async () => {
    const [offers, t] = await Promise.all([openOffers(), now()]);
    if (!offers.some((o) => o.id === st.offer)) st.offer = offers[0]?.id ?? null;
    const sel = offers.find((o) => o.id === st.offer);
    const mine = sel ? await pledgeable(me(), sel) : [];
    if (!mine.includes(st.pledge)) st.pledge = mine[0] ?? null;
    const cards = await Promise.all(
      offers.map(async (o) =>
        tile({
          icon: "💸",
          title: `${fmtEth(o.principal, 3)} from ${nameOfAddr(o.lender)}`,
          sub: `${pct(o.aprBps)} APR · ${fmtLeft(Number(o.duration))} · ${o.tokenId ? await nftName(o.tokenId) : await collectionName(o.collection)}${await pinOf(o).then((p) => (p ? ` · ${pinText(p)}` : ""))}`,
          rarity: o.id === st.offer ? "legendary" : "rare",
          selected: o.id === st.offer,
          tip: `Offer #${o.id}: closes in ${fmtLeft(Math.max(0, Number(o.expiry) - t))}; interest on the full term ${fmtEth(await view("NftLoanViewFacet", "nftLoanInterest", [o.principal, o.aprBps, o.duration]), 6)} (nftLoanInterest)`,
          onclick: () => ((st.offer = o.id), body.redraw()),
        }),
      ),
    );
    return h(
      "div.stack",
      cards.length ? h("div.loot-grid", cards) : h("p.dim", "No open offers from others. Ask Dave: he lends against heroes."),
      sel
        ? h(
            "div.stack",
            h("h4.pl-nftLoan-h", `Pledge for offer #${sel.id}`),
            mine.length
              ? h("div.pl-nftLoan-picks", await Promise.all(mine.slice(0, 10).map(async (x) => h(`button.pl-nftLoan-pick${x === st.pledge ? ".is-on" : ""}`, { type: "button", "aria-pressed": String(x === st.pledge), "data-tip": "Pledge this one", onclick: () => ((st.pledge = x), body.redraw()) }, tokenImg(x, { cls: "pl-nftLoan-img", alt: "NFT" }), h("span", await nftName(x))))))
              : h("p.dim", `You hold nothing this offer accepts (${await collectionName(sel.collection)}).`),
          )
        : null,
    );
  });
  const castOffer = (i) => async () => {
    const from = C.accounts[i];
    const keys = (await whitelisted()).filter((k) => !isSendlingId(k)); // a Sendling offer names one Sendling: not Dave's
    // on the testnet a hero costs ETH to mint, so Dave lends against the launchpad's tomatoes (minted in SEND)
    const tom = (seedOf("nftLoan").collections ?? []).map(BigInt).find((k) => keys.includes(k));
    const key = (NET.testnet ? tom : null) ?? keys.find((k) => kindOf(k) === KIND.HERO) ?? keys[0];
    if (!key) throw refuse("No collection is whitelisted: the manager accepts them in the office.");
    const principal = await daveLoan();
    await ensureEth(principal, from);
    return sendAs("NftLoanFacet", "nftLoanCreateOffer", [key, 0n, principal, 1500n, BigInt(14 * DAY), BigInt((await now()) + 7 * DAY)], { from, label: `${nm(i)} offers a loan` });
  };
  // the main action: borrow when there's an offer and something to pledge; else get an offer, or something to pledge
  const bar = live(async () => {
    const offers = await openOffers();
    const daveLine = () => chat(DAVE, NET.testnet ? "A loan on the counter. Any Send Tomato will do as collateral." : `${ethText(0.2)} ETH on the counter. Any hero will do as collateral.`);
    if (!offers.length) return h("div.station-actions", verb("Get a loan offer", daveTip(), castOffer(DAVE), { icon: "💎", big: true, fn: "NftLoanFacet.nftLoanCreateOffer", step: "f-nftloan", xp: 10, sound: "coin", done: "Dave posted an offer", after: daveLine }));
    const o = offers.find((x) => x.id === st.offer) ?? offers[0];
    const mine = await pledgeable(me(), o);
    if (!mine.length && kindOf(o.collection) === KIND.HERO) return h("div.station-actions", verb("Mint a hero to pledge", "heroMint at the Hero Hall: mints you a fresh, idle hero, paid in ETH, to pledge here", async () => (await castMint(meIdx())).r, { icon: "🦸", big: true, fn: "HeroFacet.heroMint", step: "f-nftloan", xp: 20, sound: "powerup", fx: "magic", done: "A hero joins you" }), verb("Get a loan offer", daveTip(), castOffer(DAVE), { icon: "💎", kind: "ghost", fn: "NftLoanFacet.nftLoanCreateOffer", xp: 10, sound: "coin", done: "Dave posted an offer", after: daveLine }));
    if (!mine.length && kindOf(o.collection) === KIND.DROP && !o.tokenId)
      return h("div.station-actions", verb(`Mint a ${(await collectionName(o.collection)).replace(/^\S+\s/, "").replace(/oes$/, "o").replace(/s$/, "")} to pledge`, "dropMint at the NFT Gallery: mints you one NFT of the collection this offer takes, paid from your ledger (SEND topped up from your wallet, or ETH sent with the call), so you have something to pledge here", () => mintDrop(meIdx(), o.collection), { icon: "🖼️", big: true, fn: "DropFacet.dropMint", step: "f-nftloan", xp: 20, sound: "chest", fx: "magic", done: "Minted something to pledge" }));
    return h("div.station-actions", verb("Pledge and borrow", "nftLoanAccept: pledges the NFT you picked (or your first one it accepts) against the offer you picked (or the newest); it goes into the bank's escrow and the offer's ETH goes to your ledger (heroes must be idle)", async () => {
        const offerId = st.offer ?? (await openOffers())[0]?.id ?? null;
        if (offerId === null) throw refuse("No open offer from anyone else: have Dave offer you a loan.");
        const o = await view("NftLoanViewFacet", "nftLoanOffer", [offerId]);
        const mine = await pledgeable(me(), o);
        const pledge = mine.includes(st.pledge) ? st.pledge : mine[0];
        if (pledge === undefined) throw refuse(`You hold nothing this offer accepts (${await collectionName(o.collection)}). Mint one to pledge first.`);
        return sendAs("NftLoanFacet", "nftLoanAccept", [offerId, pledge], { label: `Pledge for offer #${offerId}` });
      }, {
        icon: "🤝", big: true, fn: "NftLoanFacet.nftLoanAccept", step: "f-nftloan", xp: 35, quest: "nft-trade", sound: "coins", done: "Loan taken",
        after: (r, b) => {
          const e = eventOf(r, "NftLoanAccepted");
          flyTo(b, "#hud-send", { icon: "Ξ", count: 8 });
          if (e) floatText(b, `+${fmtEth(e.principal, 4)}`, { kind: "gain", big: true });
          chat(DAVE, "Cash is in your ledger. Mind the clock on the loan ledger: it turns red.");
        },
      }), verb("Get a loan offer", daveTip(), castOffer(DAVE), { icon: "💎", kind: "ghost", fn: "NftLoanFacet.nftLoanCreateOffer", xp: 10, sound: "coin", done: "Dave posted an offer", after: daveLine }));
  });
  return station({
    icon: "🪟",
    title: "The teller window",
    desc: "Pick an open offer, pick the NFT to pledge, and the lender's ETH lands in your ledger at once. Repay before the deadline to get your NFT back.",
    glow: true,
    children: [body, bar],
  });
}

// --- the vault: lend --------------------------------------------------------------------------------------
function vault() {
  // the bank's smallest loan is 0.001 ETH: one game ETH on the testnet
  const principal = h("input", { type: "number", min: 0, step: "any", value: NET.testnet ? ethText(1) : "0.1", "aria-label": "ETH to lend", "data-tip": "How much ETH to lend (0.001 to 1,000), escrowed now" });
  const openDays = h("input", { type: "number", min: 1, step: 1, value: "3", "aria-label": "Offer open for days", "data-tip": "How many days the offer stays open (1 to 90)" });
  const opts = h("div.stack");
  // a Sendling offer: which Sendling, and what travels with it as the lender is shown it (the hash and Fuel it commits to).
  // R20 of the c0b2dc9 check and T17 of the a00ccec one: the lender sees what goes with it here, and every read of the
  // look (its stage, its travel hash, what goes with it) is made at one block, so the pin is the hash of exactly what is
  // shown, whatever lands meanwhile and whatever a cache holds (on the testnet the server and the gate share a "latest"
  // answer for a moment, so a second read at "latest" can be the first one's answer). The hash is then read again at the
  // newest block: a Sendling that changed since asks for another look. R19: only an adopted Sendling.
  const serialIn = h("input", { type: "number", min: 1, step: 1, "aria-label": "Sendling number", "data-tip": "The one Sendling this offer lends against (its number)" });
  const shown = h("div.stack.pl-nftLoan-shown", { "aria-live": "polite" });
  serialIn.addEventListener("input", () => ((st.pin = null), shown.replaceChildren()));
  const readPin = verb("See what travels with it", "Its stage (sendlingStageOf: only an adopted Sendling takes a loan offer, never a Toy Box, least of all one being opened) and what goes with it (its Fuel, its own pieces, every token in its pocket by address), all read at one block with its travel hash (sendlingTravelHashOf), then the hash again at the newest block: if anything changed you are asked to look again. Your offer pins exactly the hash of what is shown, and its Fuel as a floor (anyone may add Fuel, never take it). Free reads.", async () => {
    st.pin = null;
    shown.replaceChildren();
    const serial = Math.floor(Number(serialIn.value) || 0);
    if (serial < 1) throw refuse("Which Sendling? Type its number.");
    const id = sendlingIdOf(serial);
    const at = { block: await headBlock() }; // one block for every read of the look (T17)
    const [readable, hash, fuel] = await view("SendlingViewFacet", "sendlingTravelHashOf", [id], undefined, at);
    const stage = Number(await view("SendlingViewFacet", "sendlingStageOf", [id], undefined, at));
    if (stage !== ADOPTED) throw refuse(`${loanStageWords(serial, stage)}: a loan offer needs an adopted Sendling.`);
    if (!readable) throw refuse(`What goes with Sendling #${serial} can't be read right now (one of its modules doesn't answer), so nothing can be pinned: try again later.`);
    const goes = await travelsWith(id, at);
    // the re-check: the hash at the newest block (a read at a block number, never a cached "latest" answer)
    const [again, hashAgain] = await view("SendlingViewFacet", "sendlingTravelHashOf", [id], undefined, { block: await headBlock() });
    if (!again || hashAgain !== hash) throw refuse(`What goes with Sendling #${serial} changed while you looked: press “See what travels with it” again and check it.`);
    st.pin = { id, serial, hash, fuel: BigInt(fuel) };
    shown.replaceChildren(goes ?? "", h("small.dim", `Sendling #${serial}, an adopted Sendling: travel hash `, h("code", hash), `, Fuel ${fmtSend(fuel, 0)}. Your offer pins exactly what is shown here (its Fuel as a floor).`));
    return serial;
  }, { icon: "🧳", kind: "ghost", fn: ["SendlingViewFacet.sendlingTravelHashOf", "SendlingViewFacet.sendlingStageOf"], done: "Read" });
  const sendlingPick = h("div.stack", { hidden: true }, h("div.row", h("label.field", "Sendling #", serialIn), readPin), shown);
  const preview = live(async () => {
    let p = 0n;
    try {
      p = wei(principal, "ETH");
    } catch {}
    const pins = await pinnable();
    const keys = (await whitelisted()).filter((k) => pins || !isSendlingId(k));
    if (!keys.some((k) => k === st.col)) st.col = keys.find((k) => kindOf(k) === KIND.HERO) ?? keys[0] ?? null;
    const labels = await Promise.all(keys.map(async (k) => [k, await collectionName(k)]));
    clear(
      opts,
      h("div.row", labels.map(([k, l]) => h("button.chip.btnlike", { type: "button", "aria-pressed": String(k === st.col), "data-tip": `Lend against any ${l.replace(/^\S+\s/, "")}`, onclick: () => ((st.col = k), preview.redraw()) }, l))),
      h("div.row", [500n, 1500n, 5000n].map((a) => h("button.chip.btnlike", { type: "button", "aria-pressed": String(st.apr === a), "data-tip": `${pct(a)} a year`, onclick: () => ((st.apr = a), preview.redraw()) }, `${pct(a)} APR`)), h("span.pl-nftLoan-sep", "·"), [1n, 7n, 14n, 30n].map((d) => h("button.chip.btnlike", { type: "button", "aria-pressed": String(st.days === d), "data-tip": `Repay within ${d} day${d === 1n ? "" : "s"}`, onclick: () => ((st.days = d), preview.redraw()) }, `${d} day${d === 1n ? "" : "s"}`))),
    );
    sendlingPick.hidden = !(st.col !== null && isSendlingId(st.col)); // kept outside the redrawn chips: typing keeps its focus
    if (!p || st.col === null) return null;
    const i = await view("NftLoanViewFacet", "nftLoanInterest", [p, st.apr, st.days * BigInt(DAY)]);
    return h("p.pl-nftLoan-quote", { "data-tip": "nftLoanInterest: the interest on the full term" }, `💰 Lend ${fmtEth(p, 4)} for ${st.days} days at ${pct(st.apr)}: the borrower owes ${fmtEth(p + i, 6)} at the deadline (interest ${fmtEth(i, 6)}, before the protocol's cut).`);
  });
  principal.addEventListener("input", () => preview.redraw());
  const myOffer = async () => {
    const ids = await view("NftLoanViewFacet", "nftLoanOffersOf", [me()]);
    for (const id of [...ids].reverse()) if ((await view("NftLoanViewFacet", "nftLoanOffer", [id])).active) return id;
    return null;
  };
  // once your offer is up, a borrower can take it, or you can take it back
  const lendBar = live(async () => ((await myOffer()) === null ? null : h("div.station-actions", verb("Pepe pledges to you", "Pepe calls nftLoanAccept on your newest open offer with one of his NFTs of that collection (he mints one first if he has none: a hero at the Hero Hall, or a drop at the NFT Gallery): he borrows your ETH", async () => {
        const id = await myOffer();
        if (id === null) throw refuse("You have no open offer. Post one first.");
        const o = await view("NftLoanViewFacet", "nftLoanOffer", [id]);
        if (isSendlingId(o.collection)) throw refuse("Only the holder of that Sendling can pledge it: Pepe doesn't hold it.");
        const from = C.accounts[PEPE];
        let ids = await bagOf(from, o.collection);
        if (!ids.length && kindOf(o.collection) === KIND.HERO) {
          await castMint(PEPE);
          ids = await bagOf(from, o.collection);
        }
        if (!ids.length && kindOf(o.collection) === KIND.DROP && !o.tokenId) {
          await mintDrop(PEPE, o.collection);
          ids = await bagOf(from, o.collection);
        }
        if (!ids.length) throw refuse(`Pepe holds nothing from ${await collectionName(o.collection)}.`);
        return sendAs("NftLoanFacet", "nftLoanAccept", [id, ids[ids.length - 1]], { from, label: `${nm(PEPE)} borrows against an NFT` });
      }, { icon: "🐸", kind: "ghost", fn: "NftLoanFacet.nftLoanAccept", xp: 15, sound: "coins", done: "Pepe borrowed from you", after: () => chat(PEPE, "Thanks fren. I'll pay you back. Probably. Before the deadline. Maybe.") }), verb("Withdraw my offer", "nftLoanCancelOffer: takes back your newest open offer and refunds its whole deposit", async () => {
        const id = await myOffer();
        if (id === null) throw refuse("You have no open offer to withdraw.");
        return sendAs("NftLoanFacet", "nftLoanCancelOffer", [id], { label: `Withdraw loan offer #${id}` });
      }, { icon: "↩️", kind: "ghost", fn: "NftLoanFacet.nftLoanCancelOffer", xp: 10, sound: "purse", done: "Offer withdrawn" }))));
  return station({
    icon: "🏦",
    title: "The vault",
    desc: "Lend: escrow ETH in an offer for any NFT of a collection. Someone pledges, the ETH goes to them, and you're owed principal plus interest, or the NFT.",
    children: [opts, sendlingPick, h("div.pl-nftLoan-form", h("label.field", "ETH to lend", principal), h("label.field", "Offer open (days)", openDays)), presets(principal, NET.testnet ? ethPresets(1, 2, 5) : [["0.05", "0.05"], ["0.1", "0.1"], ["0.5", "0.5"]]), preview, lendBar],
    actions: [
      verb("Post an offer", "nftLoanCreateOffer: escrows that ETH (from your ledger, any shortfall from your wallet with the call) as an offer for any NFT of the collection picked, at the APR and length picked. On the Sendling collection it is nftLoanCreateOfferPinned instead: one Sendling, and the travel hash and Fuel floor you were shown (it is refused if the Sendling changed since).", async () => {
        if (st.col === null) throw refuse("No collection is whitelisted yet: accept one in the manager's office.");
        const p = wei(principal, "ETH to lend");
        const open = Math.max(1, Math.min(90, Math.floor(Number(openDays.value) || 1)));
        const expiry = BigInt((await now()) + open * DAY);
        if (isSendlingId(st.col)) {
          if (!(await pinnable())) throw refuse("This world's NFT loans predate pinned Sendling offers: no loan offers on Sendlings here.");
          if (!st.pin) throw refuse("Which Sendling? Type its number and press “See what travels with it”: your offer pins exactly what you see.");
          return sendAs("NftLoanFacet", "nftLoanCreateOfferPinned", [st.col, st.pin.id, p, st.apr, st.days * BigInt(DAY), expiry, st.pin.hash, st.pin.fuel], { value: await ethShortfall(p), label: `Post a loan offer on Sendling #${st.pin.serial}` });
        }
        return sendAs("NftLoanFacet", "nftLoanCreateOffer", [st.col, 0n, p, st.apr, st.days * BigInt(DAY), expiry], { value: await ethShortfall(p), label: "Post a loan offer" });
      }, { icon: "💸", kind: "gold", fn: ["NftLoanFacet.nftLoanCreateOffer", "NftLoanFacet.nftLoanCreateOfferPinned", "NftLoanFacet.nftLoanOfferPin"], xp: 30, sound: "coin", fx: "coins", done: "Offer posted", after: () => chat(DAVE, "Your ETH is in the vault, waiting for a borrower. Pepe looks interested.") }),
    ],
  });
}

// --- your book -----------------------------------------------------------------------------------------
function book() {
  const body = live(async () => {
    const [offers, open, asB, asL] = await Promise.all([view("NftLoanViewFacet", "nftLoanOffersOf", [me()]), view("NftLoanViewFacet", "nftLoanOpenOffersOf", [me()]), view("NftLoanViewFacet", "nftLoansOfBorrower", [me()]), view("NftLoanViewFacet", "nftLoansOfLender", [me()])]);
    const last = asB.length ? await view("NftLoanViewFacet", "nftLoanGet", [asB[asB.length - 1]]) : null;
    const lastOffer = offers.length ? await view("NftLoanViewFacet", "nftLoanOffer", [offers[offers.length - 1]]) : null;
    return h(
      "div.stack",
      h("div.pl-nftLoan-purse", stat({ label: "Offers made", value: String(offers.length), unit: `(${open} open)`, icon: "💸", tip: "nftLoanOffersOf / nftLoanOpenOffersOf" }), stat({ label: "Borrowed", value: String(asB.length), unit: asB.length === 1 ? "loan" : "loans", icon: "🤝", kind: "ice", tip: "nftLoansOfBorrower" }), stat({ label: "Lent", value: String(asL.length), unit: asL.length === 1 ? "loan" : "loans", icon: "🏦", kind: "gold", tip: "nftLoansOfLender" })),
      last ? h("small.mute", { "data-tip": "nftLoanGet / nftLoanOfToken" }, `Your latest borrowing: ${await nftName(last.tokenId)}, ${STATUS[Number(last.status)].toLowerCase()}. ${await (async () => { const lid = await view("NftLoanViewFacet", "nftLoanOfToken", [last.tokenId]); return lid ? `That NFT backs loan #${lid} now.` : "That NFT backs no loan now."; })()}`) : null,
      lastOffer ? h("small.mute", { "data-tip": "nftLoanOffer" }, `Your latest offer: ${fmtEth(lastOffer.principal, 4)} at ${pct(lastOffer.aprBps)}, ${lastOffer.active ? "open" : lastOffer.loanId ? `taken (loan #${lastOffer.loanId})` : "withdrawn"}.`) : null,
    );
  });
  return station({ icon: "📔", title: "Your book", desc: "Everything you've offered, borrowed and lent at the Valley Bank.", children: [body] });
}

// --- the manager's office (owner) --------------------------------------------------------------------------
function office() {
  const fee = h("input", { type: "number", min: 0, max: 10, step: "any", value: "5", "aria-label": "Protocol's cut of interest in percent", "data-tip": "The protocol's share of the interest borrowers pay, in percent (at most 10%)" });
  const orig = h("input", { type: "number", min: 0, max: 2, step: "any", value: "0", "aria-label": "Opening fee in percent", "data-tip": "A fee taken from each offer's ETH when it's borrowed, in percent (at most 2%)" });
  const minApr = h("input", { type: "number", min: 0, max: 10, step: "any", value: "0", "aria-label": "Lowest yearly interest in percent", "data-tip": "The lowest yearly interest (APR) an offer may carry, in percent (at most 10%)" });
  const findStray = async (esc) => {
    // an NFT in the escrow that no active loan holds is a stray (pledged collateral sits in the same escrow)
    for (const x of await nftsOf(esc)) {
      const lid = await view("NftLoanViewFacet", "nftLoanOfToken", [x]);
      if (!lid || Number((await view("NftLoanViewFacet", "nftLoanGet", [lid])).status) !== 1) return x;
    }
    return null;
  };
  const body = live(async () => {
    const [c, cols] = await Promise.all([view("NftLoanViewFacet", "nftLoanConfig"), collections()]);
    if (st.owner === null || !cols.some((x) => x.key === st.owner)) st.owner = cols[0]?.key ?? null;
    const chips = await Promise.all(cols.map(async (x) => [x, await view("NftLoanViewFacet", "nftLoanIsWhitelisted", [x.key]), await view("NftLoanViewFacet", "nftLoanActiveLoansOf", [x.key])]));
    const stray = await findStray(c.escrow);
    return h(
      "div.stack",
      h("div.row", chips.map(([x, w, a]) => h("button.chip.btnlike", { type: "button", "aria-pressed": String(x.key === st.owner), "data-tip": `${x.label}: ${w ? "accepted" : "not accepted"} as collateral, ${a} active loans (nftLoanIsWhitelisted / nftLoanActiveLoansOf)`, onclick: () => ((st.owner = x.key), body.redraw()) }, `${w ? "✅" : "⛔"} ${x.label}`))),
      h("small.mute", { "data-tip": "nftLoanConfig" }, `Protocol ${pct(c.protocolFeeBps)} of interest, origination ${pct(c.originationFeeBps)}, minimum APR ${pct(c.minAprBps)} (max APR ${pct(c.maxAprBps)}). Loans run ${fmtLeft(Number(c.minDuration))} to ${fmtLeft(Number(c.maxDuration))}, ${fmtEth(c.minPrincipal, 3)} to ${fmtEth(c.maxPrincipal, 0)}; grace ${fmtLeft(Number(c.gracePeriod))}. The vault holds ${fmtEth(c.ethHeld, 4)} for ${c.openOffers} open offers. Escrow ${who(c.escrow)}.`),
      stray ? h("p.pl-nftLoan-hint", "🧹 A stray NFT sits in the escrow outside any loan: sweep it.") : null,
    );
  });
  return station({
    icon: "🗝️",
    title: "The manager's office",
    desc: "The diamond's owner decides which collections the bank accepts, sets its fees and minimum APR, and returns NFTs that reached the escrow outside any loan.",
    tags: [{ text: "👑 Owner only", kind: "gold", tip: "Anyone else is refused (NotContractOwner)" }],
    children: [body, h("div.pl-nftLoan-form", h("label.field", "Protocol's cut of interest (%)", fee), h("label.field", "Opening fee (%)", orig), h("label.field", "Lowest APR (%)", minApr))],
    actions: [
      verb("Accept as collateral", "nftLoanSetCollection(true): new offers may name the collection picked. Only the diamond's owner may.", () => {
        if (st.owner === null) throw refuse("No collections yet.");
        return sendAs("NftLoanAdminFacet", "nftLoanSetCollection", [st.owner, true], { label: "Accept a collection as collateral" });
      }, { icon: "✅", kind: "ghost", fn: "NftLoanAdminFacet.nftLoanSetCollection", xp: 15, sound: "stamp", done: "Collection accepted" }),
      verb("Stop accepting it", "nftLoanSetCollection(false): no new offers for the collection picked; refused while it has active loans. Only the diamond's owner may.", () => sendAs("NftLoanAdminFacet", "nftLoanSetCollection", [st.owner ?? makeId(KIND.HERO, 0), false], { label: "Stop accepting a collection" }), { icon: "⛔", kind: "ghost", fn: "NftLoanAdminFacet.nftLoanSetCollection", xp: 10, done: "Collection refused" }),
      verb("Set protocol fee", "nftLoanSetProtocolFee: the protocol's share of interest on new offers. Only the diamond's owner may.", () => sendAs("NftLoanAdminFacet", "nftLoanSetProtocolFee", [pctBps(fee, "Protocol's cut")], { label: "Set the loan protocol fee" }), { icon: "🏛️", kind: "ghost", fn: "NftLoanAdminFacet.nftLoanSetProtocolFee", xp: 10, done: "Protocol fee set" }),
      verb("Set origination fee", "nftLoanSetOriginationFee: a fee taken from each new offer's deposit when it's taken. Only the diamond's owner may.", () => sendAs("NftLoanAdminFacet", "nftLoanSetOriginationFee", [pctBps(orig, "Opening fee")], { label: "Set the origination fee" }), { icon: "🧾", kind: "ghost", fn: "NftLoanAdminFacet.nftLoanSetOriginationFee", xp: 10, done: "Origination fee set" }),
      verb("Set minimum APR", "nftLoanSetMinApr: offers below this APR are refused. Only the diamond's owner may.", () => sendAs("NftLoanAdminFacet", "nftLoanSetMinApr", [pctBps(minApr, "Lowest APR")], { label: "Set the minimum APR" }), { icon: "📉", kind: "ghost", fn: "NftLoanAdminFacet.nftLoanSetMinApr", xp: 10, done: "Minimum APR set" }),
      verb("Drop an NFT in", "A plain ledger transfer (LedgerFacet.transfer) of your first NFT straight into the bank's escrow: no loan counts it, so the owner's sweep can return it. Only the owner may sweep, so only the owner may drop one in here.", async () => {
        if (!isOwner()) throw refuse("Only the diamond's owner can sweep a stray NFT back out of the escrow, so yours would be lost: this is the owner's demonstration.");
        const [x] = (await nftsOf(me())).filter((y) => kindOf(y) !== KIND.STAKE);
        if (!x) throw refuse("You hold no NFT to drop in.");
        return sendAs("LedgerFacet", "transfer", [(await view("NftLoanViewFacet", "nftLoanConfig")).escrow, x, 1n], { label: "Drop an NFT into the bank's escrow" });
      }, { icon: "🌊", kind: "ghost", xp: 5, done: "NFT dropped in" }),
      verb("Sweep the stray", "nftLoanSweepStranded: returns an NFT that reached the escrow outside any loan to you (never collateral or offer ETH). Only the diamond's owner may.", async () => {
        const stray = await findStray((await view("NftLoanViewFacet", "nftLoanConfig")).escrow);
        if (!stray) throw refuse("No stray NFT in the escrow. Drop one in first.");
        return sendAs("NftLoanAdminFacet", "nftLoanSweepStranded", [stray, me()], { label: "Sweep a stray NFT home" });
      }, { icon: "🧹", kind: "ghost", fn: "NftLoanAdminFacet.nftLoanSweepStranded", xp: 10, done: "Stray swept home" }),
    ],
  });
}
