// The AirDrop Party sheet (UNIVERSE.md §4 "AirDrop Parties"): the parties going on, the 🎉 Start AirDrop Party
// form, and your AirDrop wallet with Redeem. Every move here is a real transaction to the diamond, signed by
// your own account (never relayed: money moves only on your own signature):
//   - Start: SEND from your wallet goes into the ledger if the ledger holds too little (approve + deposit), then
//     PartyFacet.partyStart puts it into the party's escrow.
//   - Redeem: PartyFacet.partyRedeem moves your AirDrop wallet to your own account as ledger SEND, then
//     LedgerFacet.ledgerWithdrawSend takes it out of the diamond as $SEND, into your wallet.
// The numbers come from GET /api/rh/meta/party (the chain's views, read by the server) and the ledger's own views.
import { NET } from "../../chain.js";
import { errorBox } from "../../engine/oops.js";
import { fmtN } from "../../engine/fmt.js";
import { btn, h, setDisabled, toast } from "../../ui.js";
import { isGuest, signUp } from "../../engine/guest.js";
import { RH } from "../../sendrh/rh.js";
import { ownerDesksHere } from "../../engine/meta.js";
import { Menu } from "../menu.js";
import { partyInfo, sendShort, usd, usdFloor, usdOf } from "./index.js";

const E18 = 10n ** 18n;
const SEND_ID = 2n; // the ledger's SEND
const game = () => import("../../game.js");
const HOST_WHY = { 1: "You need a Send ID to host: get one at the ID Office.", 2: "Your Send ID is read-only for now, so it can't host.", 3: "You already have a party open: one at a time.", 4: "Only that community's founder can host in its name.", 5: "That community isn't live yet." };

const fmtIn = (s) => (s <= 0 ? "now" : s < 90 ? `${Math.round(s)} s` : s < 5400 ? `${Math.round(s / 60)} min` : `${(s / 3600).toFixed(1)} h`);
const weth = (wei) => (Number(BigInt(wei ?? 0) / 10n ** 12n) / 1e6).toFixed(4);
const parseSend = (txt) => {
  const t = String(txt ?? "").replace(/[, _]/g, "").trim().toLowerCase();
  const m = /^(\d+(?:\.\d+)?)([kmb]?)$/.exec(t);
  if (!m) return 0n;
  const mult = { "": 1, k: 1e3, m: 1e6, b: 1e9 }[m[2]];
  const [whole, frac = ""] = m[1].split(".");
  const base = BigInt(whole) * E18 + BigInt((frac + "0".repeat(18)).slice(0, 18));
  return (base * BigInt(mult * 1000)) / 1000n;
};

/** The most a player may type, as a short number rounded down (sendShort rounds to the nearest, which may be too much). */
const shortDown = (wei) => {
  const n = BigInt(wei) / E18;
  for (const [unit, mark] of [[10n ** 9n, "B"], [10n ** 6n, "M"], [1000n, "K"]]) {
    if (n < unit) continue;
    const t = (n * 10n) / unit;
    return `${t / 10n}${t % 10n ? `.${t % 10n}` : ""}${mark}`;
  }
  return String(n);
};

/** Opens the sheet. `focus`: "start" opens the form at once, "wallet" scrolls to the wallet. */
const spiral = () => window.meta?.layout?.kind === "spiral"; // (Sendy Universe: its plaza is on the ground, at the palace's foot; its home is up on the Deck)

export async function openPartySheet({ focus = null } = {}) {
  const body = h("div.party-sheet", h("p.dim", "Reading the parties…"));
  const p = Menu.panel({ id: "party", title: "🎉 AirDrop Party", body, wide: true });
  let info;
  try {
    info = await partyInfo({ fresh: true });
  } catch (e) {
    body.replaceChildren(errorBox("The parties didn't load", "The game server didn't answer. Nothing was lost.", { detail: e.message ?? null, retry: () => (p.close?.(), openPartySheet({ focus })), retryTip: "Read the parties again" }));
    return p;
  }
  draw(body, info, focus, p);
  return p;
}

function draw(body, info, focus, sheet) {
  const usdPerEth = info.usdPerEth ?? 2700;
  const intro = h(
    "div.party-intro",
    h("p.party-honest", h("b", "Practice only. "), NET.testnet ? "Robinhood Chain Testnet: test tokens only, nothing here is real money." : "The shared practice world: free play money, nothing here is real. Anyone can see the parties and who caught what."),
    h("p", h("b", "Throw SEND into the sky."), " Start a party and your SEND splits into equal drops that float down over the world on little parachutes. Whoever reaches one first catches it: it goes into their ", h("b", "AirDrop wallet"), " on the diamond (no key holds it), and once that's worth about a practice $10 they redeem it to their own wallet."),
  );
  if (!info.ready) {
    body.replaceChildren(intro, h("p.party-soon", h("span.chip", "Coming"), " ", info.why ?? "AirDrop Parties aren't in this world's diamond yet."));
    return;
  }
  const now = Date.now() / 1000;
  const list = (info.parties ?? []).filter((x) => x.state === 1);
  const parties = h(
    "section.party-now",
    { "aria-label": "Parties now" },
    h("h3.meta-sub", "🎉 Parties now"),
    list.length
      ? h(
          "div.party-list",
          list.map((x) => {
            const started = now >= x.startsAt;
            const left = x.drops - x.taken;
            const mine = info.me && x.host === info.me.account;
            const acts = h(
              "div.party-row-acts",
              btn("⤳ Go there", `Warp to ${spiral() ? "the plaza at the Crystal Palace's foot" : "Town Center, in Send Town"}: drops fall where players are, and on the plaza when nobody is around`, () => (sheet.close(), window.meta?.warp?.(spiral() ? { at: { x: window.meta.layout.launchpad.x, z: window.meta.layout.launchpad.z } } : { launchpad: true }))),
              mine && !started ? btn("Call it off", "Your party hasn't started: call it off and all its SEND comes back to you", () => partyMove("Call off my AirDrop Party", "partyCancel", [BigInt(x.id)], sheet)) : null,
              now >= x.closesAt || left === 0 ? btn("Close it", "Its drops have had their time: close it and what nobody caught goes back to its host (anyone may)", () => partyMove("Close an AirDrop Party", "partyClose", [BigInt(x.id)], sheet)) : null,
            );
            return h(
              "div.party-row",
              { "data-party": x.id },
              h("span.party-row-host", h("b", x.hostName ?? `Send ID #${x.host}`), x.community ? h("small", ` · community #${x.community}`) : null, mine ? h("small", " · yours") : null),
              h("span.party-row-what", `${left} of ${x.drops} drops left · ${sendShort(x.dropAmount)} SEND each · at most ${x.perPlayer} a player`, h("span.party-row-mine")),
              h("small.party-row-when", started ? (now < x.endsAt ? `falling for ${fmtIn(x.endsAt - now)} more` : `last drops on the ground for ${fmtIn(x.closesAt - now)}`) : `starts in ${fmtIn(x.startsAt - now)}`),
              acts,
            );
          }),
        )
      : h("p.dim", "No party right now. Start one!"),
  );
  const startBtn = btn("🎉 Start AirDrop Party", "Put SEND into a party: it falls from the sky as drops for everyone to catch", () => openForm(), { kind: "gold", sm: false, cls: "party-start" });
  const formBox = h("div.party-form-box");
  const start = h("section.party-start-box", { "aria-label": "Start an AirDrop Party" }, startBtn, formBox);
  const walletBox = h("section.party-wallet", { "aria-label": "Your AirDrop wallet" });
  const extra = h("section.party-extra");
  body.replaceChildren(intro, start, parties, walletBox, extra);
  drawWallet(walletBox, info, usdPerEth);
  drawExtras(body, extra, info, list, sheet).catch(() => {});
  if (focus === "start") openForm();
  if (focus === "wallet") requestAnimationFrame(() => walletBox.scrollIntoView({ block: "start" }));

  function openForm() {
    if (isGuest()) {
      formBox.replaceChildren(h("p", "👀 You're exploring as a guest. Sign up free to host a party: it takes a Send ID."), btn("🆔 Sign up free", "Make your free account and Send ID: one screen, no wallet needed", signUp, { kind: "primary" }));
      return;
    }
    if (!info.me) {
      formBox.replaceChildren(h("p", "🆔 Hosting takes a Send ID. Get yours at the ID Office, free."), btn("Open the ID Office", "Where Send IDs are made", () => (sheet.close(), Menu.openPlace("idoffice"))));
      return;
    }
    if (info.me.hosting) {
      formBox.replaceChildren(h("p", `🎉 Your party #${info.me.hosting} is still open: one at a time. Its leftover SEND comes back to you when it closes.`));
      return;
    }
    if (!info.me.canHost.ok) {
      formBox.replaceChildren(h("p", HOST_WHY[info.me.canHost.why] ?? "Your Send ID can't host right now."));
      return;
    }
    startBtn.hidden = true;
    buildForm(formBox, info, usdPerEth, () => (sheet.close(), toast("🎉 Your AirDrop Party is on! Look up.", { kind: "good", ms: 5000 })));
  }
}

/** One of the party's own moves (cancel, close, the owner's), then the sheet again. */
async function partyMove(label, fn, args, sheet, contract = "PartyFacet") {
  const g = await game();
  const ok = await g.act(label, () => g.sendAs(contract, fn, args, { label }), { okText: `✅ ${label}` });
  if (ok) openPartySheet();
  return ok;
}

/** What the chain says besides: how many of each party you caught, the module's totals, and the owner's dials. */
async function drawExtras(body, box, info, list, sheet) {
  const g = await game();
  const me = info.me?.account ? BigInt(info.me.account) : 0n;
  if (me) {
    for (const x of list) {
      const n = Number(await g.view("PartyViewFacet", "partyCollectedBy", [BigInt(x.id), me]).catch(() => 0n));
      const slot = body.querySelector(`[data-party="${x.id}"] .party-row-mine`);
      if (slot && n) slot.textContent = ` · you caught ${n}`;
    }
  }
  const [count, totals, owner] = await Promise.all([g.view("PartyViewFacet", "partyCount").catch(() => 0n), g.view("PartyViewFacet", "partyTotals").catch(() => null), g.view("OwnershipFacet", "owner").catch(() => null)]);
  const parts = [];
  if (totals) parts.push(h("p.dim.party-totals", `${Number(count)} parties so far · ${sendShort(totals[0] ?? totals.held)} SEND in open parties · ${sendShort(totals[1] ?? totals.owed)} SEND in AirDrop wallets · ${sendShort(totals[3] ?? totals.collected)} caught and ${sendShort(totals[4] ?? totals.redeemed)} redeemed all-time`));
  // the owner's dials are an owner's desk: the Playground's alone (engine/meta.js ownerDesksHere)
  if (owner && String(owner).toLowerCase() === String(g.me()).toLowerCase() && ownerDesksHere()) parts.push(ownerDials(info, list, sheet, g));
  box.replaceChildren(...parts);
}

/** The owner's dials (PartyAdminFacet): the limits, the floor, the price pair, calling off a party, stray SEND. */
function ownerDials(info, list, sheet, g) {
  const cfg = info.config;
  const num = (v, label, min, max, step = 1) => h("input.party-in", { type: "number", value: v, min, max, step, "aria-label": label });
  const maxDrops = num(cfg.maxDrops, "Most drops a party may have", 5, 1000);
  const maxMin = num(Math.round(cfg.maxDuration / 60), "Longest a party may fall, in minutes", 5, 1440);
  const minDrop = h("input.party-in", { type: "text", value: sendShort(cfg.minDrop), "aria-label": "Smallest drop, in SEND" });
  const floor = h("input.party-in", { type: "number", value: Number(BigInt(cfg.redeemFloor)) / 1e18, min: 0.000001, step: 0.0001, "aria-label": "Redeem floor in WETH" });
  const age = num(Math.round(cfg.maxPriceAge / 3600), "Oldest price reading the floor accepts, in hours", 1, 24);
  const pair = h("input.party-in", { type: "text", value: cfg.pricePair, "aria-label": "The SEND/WETH price pair's address", spellcheck: "false" });
  const sweepTo = h("input.party-in", { type: "text", value: g.me(), "aria-label": "Where stray SEND goes", spellcheck: "false" });
  const dials = () => [Number(maxDrops.value), Number(maxMin.value) * 60, parseSend(minDrop.value), BigInt(Math.round(Number(floor.value) * 1e6)) * 10n ** 12n, Number(age.value) * 3600];
  return h(
    "div.party-owner",
    h("h3.meta-sub", "👑 The owner's dials"),
    h("div.party-row2", h("label.party-field", h("span.party-field-label", "Most drops"), maxDrops), h("label.party-field", h("span.party-field-label", "Longest (min)"), maxMin), h("label.party-field", h("span.party-field-label", "Smallest drop (SEND)"), minDrop), h("label.party-field", h("span.party-field-label", "Floor (WETH)"), floor), h("label.party-field", h("span.party-field-label", "Price age (h)"), age)),
    btn("Save the dials", "PartyAdminFacet.partySetConfig: the limits for new parties, and the floor and price age for every redeem from now on", () => partyMove("Set the AirDrop Party dials", "partySetConfig", dials(), sheet, "PartyAdminFacet"), { kind: "primary" }),
    h("label.party-field", h("span.party-field-label", "SEND/WETH price pair"), pair, h("small.dim", "rhCalls must have observed it; the floor is priced on it")),
    btn("Name the price pair", "PartyAdminFacet.partySetPricePair: the pool the $10 floor reads", () => partyMove("Name the AirDrop price pair", "partySetPricePair", [pair.value.trim()], sheet, "PartyAdminFacet")),
    list.filter((x) => Date.now() / 1000 < x.startsAt).length
      ? h("div.row.wrap", list.filter((x) => Date.now() / 1000 < x.startsAt).map((x) => btn(`Call off #${x.id}`, `PartyAdminFacet.partyAdminCancel: party #${x.id} hasn't started; all its SEND goes back to its funder`, () => partyMove(`Call off party #${x.id}`, "partyAdminCancel", [BigInt(x.id)], sheet, "PartyAdminFacet"))))
      : null,
    h("label.party-field", h("span.party-field-label", "Stray SEND to"), sweepTo, h("small.dim", "SEND sent to the module outside any party; open parties and wallets are never touched")),
    btn("Sweep stray SEND", "PartyAdminFacet.partySweepStranded", () => partyMove("Sweep stray AirDrop SEND", "partySweepStranded", [sweepTo.value.trim()], sheet, "PartyAdminFacet")),
  );
}

// --- the form -----------------------------------------------------------------------------------------
async function buildForm(box, info, usdPerEth, done) {
  const cfg = info.config;
  const minDrop = BigInt(cfg.minDrop);
  const g = await game();
  const who = g.me();
  const [ledgerBal, walletBal, communities, feeRaw] = await Promise.all([
    g.view("LedgerFacet", "balanceOf", [who, SEND_ID]).catch(() => 0n),
    g.walletSend(who).catch(() => 0n),
    g.view("RhCommunityViewFacet", "rhCommunitiesOf", [BigInt(RH.account || 0)]).catch(() => []),
    g.view("PartyViewFacet", "partyStartFee", [0n]).catch(() => null), // [fee, bps]; a world from before the start fee has none
  ]);
  // what starting costs: a share of the party's SEND at the contract's rate, paid on top (PartyFacet.partyStart), never refunded
  let feeBps = BigInt(feeRaw?.[1] ?? 0n);
  const feeOf = (total) => (total * feeBps) / 10_000n; // LibParty.startFeeOf: rounded down, as the chain does
  const pct = () => String(Number(feeBps) / 100);
  const most = () => (have * 10_000n) / (10_000n + feeBps); // the most that leaves room for its fee
  const hostable = [];
  for (const cid of communities ?? []) {
    const r = await g.view("PartyViewFacet", "partyCanHost", [BigInt(RH.account || 0), cid]).catch(() => null);
    if (r && (r[0] ?? r.ok)) hostable.push(Number(cid));
  }
  // what the wallet can bring in: $SEND's own transfer fee comes out of a deposit, so less arrives than leaves
  const arrives = BigInt(walletBal) ? await g.view("LedgerFacet", "ledgerDepositSendPreview", [who, walletBal]).then((r) => BigInt(r[1])).catch(() => BigInt(walletBal)) : 0n;
  const have = BigInt(ledgerBal) + arrives;
  const field = (label, input, hint) => h("label.party-field", h("span.party-field-label", label), input, hint ? h("small.dim", hint) : null);
  const amount = h("input.party-in", { type: "text", inputmode: "decimal", value: most() >= 10_000_000n * E18 ? "10M" : shortDown(have / 2n), "aria-label": "How much SEND" });
  const drops = h("input.party-in", { type: "number", min: cfg.minDrops, max: cfg.maxDrops, step: 1, value: Math.min(100, cfg.maxDrops), "aria-label": "How many drops" });
  const share = h("input.party-in", { type: "number", min: 1, max: cfg.maxDrops, step: 1, value: 10, "aria-label": "Most drops one player may catch" });
  const mins = [5, 10, 15, 30, 60, 120].filter((m) => m * 60 >= cfg.minDuration && m * 60 <= cfg.maxDuration);
  const minutes = h("select.party-in", { "aria-label": "How long the drops fall" }, mins.map((m) => h("option", { value: m, selected: m === 10 || null }, `${m} minutes`)));
  const leads = [0, 5, 15, 30, 60].filter((m) => m * 60 <= cfg.maxLead);
  const when = h("select.party-in", { "aria-label": "When it starts" }, leads.map((m) => h("option", { value: m }, m ? `in ${m} minutes` : "now")));
  const as = h("select.party-in", { "aria-label": "Whose party" }, h("option", { value: 0 }, `Mine (${RH.session?.username ? "@" + RH.session.username : `Send ID #${RH.account}`})`), hostable.map((c) => h("option", { value: c }, `Community #${c} (you founded it)`)));
  const preview = h("p.party-preview", { role: "status", "aria-live": "polite" });
  const go = btn("🎉 Throw the party", "Sends the SEND into the party on the diamond: the drops start falling at the time you chose", null, { kind: "gold", sm: false });
  const max = h("button.chip.btnlike", { type: "button", "data-tip": "All the SEND you have, in the ledger and your wallet", onclick: () => ((amount.value = shortDown(most())), update()) }, "Max");

  function plan() {
    const total = parseSend(amount.value);
    const n = Math.max(0, Math.floor(Number(drops.value) || 0));
    const per = Math.max(0, Math.floor(Number(share.value) || 0));
    const drop = n ? total / BigInt(n) : 0n;
    const priceX112 = BigInt(info.price?.price ?? 0);
    const dropWeth = info.price?.ok ? (drop * priceX112) >> 112n : null;
    let bad = null;
    if (total <= 0n) bad = "How much SEND? (like 10M or 250000)";
    else if (total > have) bad = `You can drop ${shortDown(most())} SEND or less (${sendShort(ledgerBal)} in the ledger, ${sendShort(walletBal)} in your wallet, less the fees).`;
    else if (total + feeOf(total) > have) bad = `Starting costs ${pct()}% (${sendShort(feeOf(total))} SEND) on top, so drop ${shortDown(most())} SEND or less.`;
    else if (n < cfg.minDrops || n > cfg.maxDrops) bad = `Between ${cfg.minDrops} and ${cfg.maxDrops} drops.`;
    else if (per < 1 || per > n) bad = `A player may catch between 1 and ${n} of them.`;
    else if (drop < minDrop) bad = `Each drop must be at least ${sendShort(minDrop)} SEND: fewer drops, or more SEND.`;
    return { total, n, per, drop, dropWeth, fee: feeOf(total), bad };
  }
  function update() {
    const x = plan();
    if (x.bad) {
      preview.replaceChildren(h("span.party-bad", x.bad));
      setDisabled(go, true);
      go.title = x.bad;
      return x;
    }
    const each = x.dropWeth != null ? ` (≈ ${usd(usdOf(x.dropWeth, usdPerEth))} each at $${fmtN(usdPerEth)} per ETH)` : "";
    const need = x.total + x.fee > BigInt(ledgerBal) ? x.total + x.fee - BigInt(ledgerBal) : 0n;
    preview.replaceChildren(
      h("b", `${x.n} drops of ${sendShort(x.drop)} SEND`),
      each,
      ` fall over ${minutes.value} minutes, starting ${when.value === "0" ? "now" : `in ${when.value} minutes`}. One player catches at most ${x.per}. Whatever nobody catches comes back to you ${Math.round(cfg.grace / 60)} minutes after the end.`,
      feeBps ? ` Starting costs ${pct()}% (${sendShort(x.fee)} SEND), paid to the treasury on top: it doesn't come back, even if you cancel.` : "",
      need ? h("small.dim", ` First ${sendShort(need)} SEND moves from your wallet into the ledger (the $SEND transfer fee applies).`) : "", // replaceChildren writes a null as "null"
    );
    setDisabled(go, false);
    return x;
  }
  for (const el of [amount, drops, share, minutes, when, as]) el.addEventListener("input", update);
  drops.addEventListener("change", () => {
    const n = Math.floor(Number(drops.value) || 0);
    if (n > 0 && Number(share.value) > n) share.value = n;
    update();
  });
  go.addEventListener("click", async () => {
    const x = update();
    if (x.bad) return;
    // the fee is the chain's rate at the moment of starting: if it changed since the form showed it, show the new cost first
    const now = await g.view("PartyViewFacet", "partyStartFee", [x.total]).catch(() => null);
    if (now && BigInt(now[1]) !== feeBps) {
      feeBps = BigInt(now[1]);
      update();
      return toast(`The start fee is now ${pct()}%: check the cost, then throw the party again.`, { kind: "gold" });
    }
    const ok = await g.act(
      "Start an AirDrop Party",
      async () => {
        const bal = BigInt(await g.view("LedgerFacet", "balanceOf", [who, SEND_ID]));
        if (bal < x.total + x.fee) {
          // the ledger credits what arrives: the $SEND fee comes out of a deposit, so ask for that much more
          const need = x.total + x.fee - bal;
          const [fee] = await g.view("LedgerFacet", "ledgerDepositSendPreview", [who, need]);
          const gross = BigInt(fee) ? (need * need) / (need - BigInt(fee)) + 1n : need;
          const held = BigInt(await g.walletSend(who)); // (the sum above rounds up: never a little more than the wallet holds)
          await g.depositSend(gross > held ? held : gross, who);
        }
        const startsAt = Number(when.value) ? BigInt(Math.floor(Date.now() / 1000) + Number(when.value) * 60) : 0n;
        return g.sendAs("PartyFacet", "partyStart", [x.total, x.n, x.per, startsAt, BigInt(Number(minutes.value) * 60), BigInt(as.value)], { label: "Start an AirDrop Party" });
      },
      { okText: "🎉 AirDrop Party started", win: true, feature: "party", xp: 25 },
    );
    if (ok) done();
  });
  box.replaceChildren(
    h(
      "div.party-form",
      field(h("span", "SEND to drop ", max), amount, `You have ${sendShort(ledgerBal)} SEND in the ledger and ${sendShort(walletBal)} in your wallet.`),
      h("div.party-row2", field("Drops", drops, `${cfg.minDrops} to ${cfg.maxDrops}`), field("Most one player catches", share, "keeps it fair")),
      h("div.party-row2", field("Falls for", minutes), field("Starts", when)),
      hostable.length ? field("Whose party", as, "a live community you founded can host in its name") : null,
      preview,
      go,
    ),
  );
  update();
  amount.focus({ preventScroll: true });
}

// --- the wallet ------------------------------------------------------------------------------------------
function drawWallet(box, info, usdPerEth) {
  const head = h("h3.meta-sub", "🪂 My AirDrop wallet");
  if (isGuest() || !info.me) {
    box.replaceChildren(head, h("p", isGuest() ? "👀 Guests see the drops but can't catch them: sign up free (no wallet) and your catches land in your AirDrop wallet." : "🆔 Catches go to a Send ID's AirDrop wallet: get your Send ID at the ID Office."), isGuest() ? btn("🆔 Sign up free", "Make your free account and Send ID: one screen, no wallet needed", signUp, { kind: "primary" }) : null);
    return;
  }
  const w = info.me.wallet;
  const amount = BigInt(w.amount), pending = BigInt(w.pending), floor = BigInt(w.floorWeth), value = BigInt(w.valueWeth);
  const pct = floor ? Math.min(100, Number((value * 1000n) / floor) / 10) : 0;
  const status = !w.priced
    ? w.canRedeem
      ? "No price to check the floor against for two weeks: the floor is waived, you can redeem it to your own wallet."
      : `No price to check the floor against yet: ${w.priceWords}.`
    : w.canRedeem
      ? "Over the floor: you can redeem it to your own wallet."
      : amount
        ? `Worth ${usd(usdOf(value, usdPerEth))} of the ${usdFloor(usdOf(floor, usdPerEth))} floor: keep catching.`
        : "Empty: catch some drops!";
  const redeem = btn(
    amount ? `💸 Redeem ${sendShort(amount)} SEND to my wallet` : "💸 Nothing to redeem yet",
    w.canRedeem ? "Moves your AirDrop wallet to your own account, then out of the diamond as $SEND (two transactions)" : `Redeem opens once the wallet is worth ${usdFloor(usdOf(floor, usdPerEth))} (${weth(floor)} WETH at the SEND/WETH pool's time-averaged price). ${status}`,
    async () => {
      const g = await game();
      const ok = await g.act(
        "Redeem my AirDrop wallet",
        async () => {
          await g.sendAs("PartyFacet", "partyRedeem", [], { label: "Redeem my AirDrop wallet" });
          return g.sendAs("LedgerFacet", "ledgerWithdrawSend", [amount], { label: "Withdraw the redeemed $SEND to my wallet" });
        },
        { okText: `💸 ${sendShort(amount)} SEND redeemed to your wallet`, win: true, feature: "party" },
      );
      if (ok) openPartySheet({ focus: "wallet" }); // the wallet and the all-time totals, read again
    },
    { kind: "primary", sm: false, disabled: !w.canRedeem, cls: "party-redeem" },
  );
  box.replaceChildren(
    head,
    h(
      "div.party-wallet-card",
      h("div.party-wallet-n", h("b", `${sendShort(amount)} SEND`), pending ? h("small", ` + ${sendShort(pending)} on its way to the chain`) : null),
      h("div.party-wallet-usd", w.priced ? `≈ ${usd(usdOf(value, usdPerEth))} (${weth(value)} WETH)` : "not priced yet"),
      h("div.party-bar", { role: "progressbar", "aria-label": "Toward the practice $10 redeem floor", "aria-valuemin": 0, "aria-valuemax": 100, "aria-valuenow": Math.round(pct) }, h("i", { style: { width: `${pct}%` } })),
      h("p.party-wallet-status", status),
      redeem,
      h("small.dim.party-fine", `The floor is ${weth(floor)} WETH (${usdFloor(usdOf(floor, usdPerEth))} at $${fmtN(usdPerEth)} per ETH, the rate the owner set it at), checked on-chain against the SEND/WETH pool's time-averaged price, which one block can't move. Your catches wait safely in the AirDrop wallet: it's your Send ID's, on the diamond, and nobody else can take them.`),
    ),
  );
}
