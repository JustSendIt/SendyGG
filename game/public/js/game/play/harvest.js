// The Harvest Silo: an auto-compounder over the Fields. Pour SEND/ETH LP
// shares in for silo shares; the silo plants the LP in its field, and anyone
// may run its harvest, which takes the field's SEND, pays the owner's fee and
// a tip to whoever ran it, swaps half to ETH at the Riverside Market, pools
// both back into LP and plants that too. Every share redeems for more LP over
// time. Farmer Send runs it.
//   The silo           the silo filling with the field's SEND, and the next thing to do
//   Your sacks         your silo shares: pour LP in, take LP out
//   The harvest board  what a harvest would do now, checked against the Oracle Tower
//   The farmhands      the cast pour in, run harvests for the tip; Rugger tries his luck
//   Owner's desk       open or retire a silo, the fee, the tip, the slippage band,
//                      the TWAP window, the keepers
import { C, KIND, NET, TOKEN, ethAmount, makeId, timeTravel } from "../../chain.js";
import { CAST, me, sendAs, view } from "../../game.js";
import { clear, h } from "../../ui.js";
import { eventOf, isOwner, live, now, refuse } from "../../screens/kit.js";
import { ensureEth, ensureSend, ethShortfall } from "../../screens/farms/common.js";
import { castSwap, poolId, poolInfo, reservesOf } from "../../screens/farms/dex.js";
import { burst, countUp, flash, floatText, flyTo, shake } from "../../engine/juice.js";
import { castPicker, countdown, grid, presets, rewards, say, stat, station, useCss, verb } from "../../engine/ui-game.js";
import { DAY, E18, amountInput, cname, compact, fmt, goVerb, num, ownerDesk, pct, phoneTidy, readWei, timeVerb, whoName } from "./staking.js";

const FARMER = 5;
const PEPE = 7;
const RUGGER = 2;
const st = { silo: null, chat: null, keeper: 1 };
/** The SEND a trip to the Riverside Market pairs into LP: on the testnet a tenth (its ETH side is test ETH from a faucet). */
const LP_SEND = () => (NET.testnet ? 1_000_000n : 13_200_000n) * E18;
const chat = (who, text) => st.chat && clear(st.chat, say(who, text));
const eth = (w, d = 6) => `${(num(w) || 0).toLocaleString("en-US", { maximumFractionDigits: d })} ETH`;
const lp = (w) => `${compact(w)} LP`;

/** The SEND/ETH LP's ledger id (its pool id is fixed once the pool opens). */
const lpIdNow = async () => makeId(KIND.LP, (await poolId()) || 1n);
/** The silo picked (the first one by default), or null when none stands. */
async function siloId() {
  const n = await view("HarvestViewFacet", "harvestSiloCount");
  if (!n) return (st.silo = null);
  if (st.silo !== null && st.silo <= n) return st.silo;
  return (st.silo = (await view("HarvestViewFacet", "harvestSiloAt", [0n])).id);
}
const need = async () => {
  const id = await siloId();
  if (id === null) throw refuse("No silo stands yet: the diamond's owner opens one on a field (harvestOpenSilo).");
  return id;
};
/** Pours `send` SEND and the matching ETH (sent along, 1% spare) into the SEND/ETH pool for LP. */
async function fetchLp(send, from = me()) {
  await ensureSend(send, from);
  const p = await poolInfo();
  const r = p ? reservesOf(p) : null;
  // with no pool to read, the price $SEND trades at: 13,200,000 SEND per game ETH
  const ethAmt = r && r.send && r.eth ? (send * r.eth + r.send - 1n) / r.send : (send * ethAmount(1)) / (13_200_000n * E18);
  return sendAs("AmmFacet", "ammAddLiquidityEth", [TOKEN.SEND, send, (send * 99n) / 100n, (ethAmt * 99n) / 100n, from], { from, value: (ethAmt * 101n) / 100n, label: `${from === me() ? "Fetch" : `${whoName(from)} fetches`} LP from the Riverside Market` });
}
/**
 * Deposits `amount` LP for `from`: first tops their ledger up with the SEND and
 * ETH the deposit buys in with (the new shares' part of what waits to be
 * pooled, harvestPreviewDeposit, plus a margin), then calls harvestDeposit.
 */
async function pourIn(id, amount, from = me(), label = "Pour LP into the silo") {
  const q = await view("HarvestViewFacet", "harvestPreviewDeposit", [id, amount]);
  // the field keeps paying the silo until the deposit lands, so the buy-in
  // grows a little: keep a margin in the ledger (the deposit takes the exact amount)
  if (q.send > 0n) await ensureSend(q.send + q.send / 10n + 1000n * E18, from);
  if (q.eth > 0n) await ensureEth(q.eth + q.eth / 10n, from);
  return sendAs("HarvestFacet", "harvestDeposit", [id, amount], { from, label });
}
/**
 * On the testnet, with no average price for the silo to check a harvest
 * against, the useful thing is a snapshot for the Oracle Tower right here:
 * one twapUpdate every 15 minutes on the chain's real clock, until a
 * 30-minute average answers and anyone may harvest. (A pool quiet for 2 hours
 * makes a snapshot that cannot end an average, so Pepe makes a crumb of a trade first.)
 */
async function snapshotStep() {
  const pid = await poolId();
  if (!pid) return null;
  const [o, can, cfg, pool] = await Promise.all([view("TwapFacet", "twapOracle", [pid]), view("TwapFacet", "twapCanUpdate", [pid]), view("TwapFacet", "twapConfig"), view("AmmViewFacet", "ammPool", [pid])]);
  if (o.ownerOnlyNext && !isOwner()) return verb("Ask the Oracle Tower", `twapOracle: the oracle's first four snapshots are the owner's and ${o.count} of 4 are taken, so only the owner and keepers may harvest until it answers`, async () => (await view("TwapFacet", "twapOracle", [pid]), true), { icon: "🔭", big: true, kind: "ghost", xp: 2, done: "The Tower answered" });
  const t = await now();
  if (!can.ok) return h("div.stack", h("div.row", countdown(Number(can.readyAt), { prefix: "Next oracle snapshot in", ready: "🔭 A snapshot may be taken", tip: "twapCanUpdate: snapshots are 15 minutes apart, on the chain's real clock" })), h("small.mute", "No average price yet, so only keepers may harvest. Come back for the next snapshot; the field keeps paying meanwhile."));
  return verb("Take an oracle snapshot", `twapUpdate (fee ${eth(cfg.updateFee, 5)}): a snapshot of the SEND/ETH pool for the Oracle Tower. The silo checks a harvest against a ${Math.round(Number((await view("HarvestViewFacet", "harvestConfig")).twapPeriod) / 60)}-minute average, so it takes a row of snapshots 15 minutes apart; then anyone may harvest`, async () => {
    if (t - Number(pool.blockTimestampLast) > Number(cfg.maxBridgingGap) - 120) await castSwap(PEPE, "buy", ethAmount(0.05));
    return sendAs("TwapFacet", "twapUpdate", [pid], { value: await ethShortfall(cfg.updateFee), label: "Oracle snapshot" });
  }, { icon: "🔭", big: true, kind: "gold", fn: "TwapFacet.twapUpdate", xp: 15, sound: "magic", done: "Snapshot taken" });
}

/** "+1.2K LP · 3.4K SEND · 0.0001 ETH": what a withdrawal paid. */
const outText = (e) => [`+${lp(e.lp)}`, e.sendOut > 0n ? `${compact(e.sendOut)} SEND` : null, e.ethOut > 0n ? eth(e.ethOut, 6) : null].filter(Boolean).join(" · ");
/** The SEND/ETH farms (by id) that could carry a silo. */
async function sendEthFarms() {
  if (!(await poolId())) return [];
  return [...(await view("FarmViewFacet", "farmIdsOfLp", [await lpIdNow()]))];
}

export default {
  hostWho: FARMER,
  host: async () => {
    const id = await siloId().catch(() => null);
    if (id === null) return "The silo's ready to stand, partner, once the owner picks a field for it. Then pour your LP in and let it do the farming.";
    const a = await view("HarvestViewFacet", "harvestAccount", [id, me()]).catch(() => null);
    return a?.shares ? "Your LP's in the silo, working the field day and night. Every harvest turns the SEND back into LP for you." : "Pour SEND/ETH LP in and I'll keep it planted. Anybody can run the harvest and keep a little tip for the trouble.";
  },
  intro: [
    { who: FARMER, text: "This here's the Harvest Silo. You pour LP shares in, the silo plants them in its field for you." },
    { who: FARMER, text: "Every harvest takes the field's SEND, swaps half to ETH at the Riverside Market, pools the two back into LP and plants it. Your silo shares stay the same; what each one is worth grows." },
    { act: "point", text: "Anyone can run the harvest and keep a small tip. The swap must land close to the Oracle Tower's average price, so nobody can push the pool and rob the silo. Without the Tower, only the owner's keepers may run it." },
  ],

  async ready() {
    const id = await siloId().catch(() => null);
    if (id === null) return null;
    const pv = await view("HarvestViewFacet", "harvestPreview", [id]);
    if (!pv.canRun) return null;
    const keeper = await view("HarvestViewFacet", "harvestIsKeeper", [me()]);
    return !pv.keeperOnly || keeper ? { count: 1, text: `The silo is ready to harvest: ${compact(pv.pending)} SEND waiting, ${compact(pv.callerReward)} of it your tip` } : null;
  },

  play(root) {
    useCss("css/play/staking.css"); // the owner's desk
    useCss("css/play/harvest.css");
    st.chat = h("div.pl-harvest-chat", { "aria-live": "polite" });
    const live$ = { pending: null };
    root.append(grid(silo(live$), sacks(), board(), farmhands()), ownerDesk(office()));
    phoneTidy(root);
    let busy = false;
    const iv = setInterval(async () => {
      if (busy || document.hidden || !live$.pending?.el.isConnected) return;
      busy = true;
      try {
        const id = await siloId();
        if (id === null) return;
        const v = await view("HarvestViewFacet", "harvestSilo", [id]);
        const o = live$.pending;
        if (v.pending !== o.last) {
          countUp(o.el, num(o.last), num(v.pending), { ms: 1500, format: (n) => n.toLocaleString("en-US", { maximumFractionDigits: 0 }) });
          o.fill?.style.setProperty("--fill", String(fillOf(v.pending)));
          o.last = v.pending;
        }
      } catch {
        // the next tick reads again
      } finally {
        busy = false;
      }
    }, 3000);
    return () => clearInterval(iv);
  },
};

/** How full the silo looks: the field's SEND waiting, full at 50,000 SEND. */
const fillOf = (pending) => Math.min(1, 0.04 + num(pending) / 50_000);

function runVerb(id, { big = false, from = null, label = "Harvest now" } = {}) {
  const who = from ?? me();
  return verb(label, `harvestRun(${id}): takes the field's SEND, pays the owner's fee to the treasury and the tip to ${from ? whoName(from) : "you"}, swaps about half the rest to ETH, pools both into LP and plants it. The swap must land within the slippage band of the Oracle Tower's average (and the pool's price inside it too); with no average to read only the owner and keepers may run it.`, async () => {
    // too little grown: say it in SEND (the contract's refusal names raw wei)
    const [pv, cfg] = await Promise.all([view("HarvestViewFacet", "harvestPreview", [id]), view("HarvestViewFacet", "harvestConfig")]);
    if (pv.toPool < cfg.minHarvest) throw refuse(`Only ${compact(pv.toPool)} SEND waits to be pooled, and a harvest needs at least ${compact(cfg.minHarvest)}. The field pays by the second: come back when it has grown.`);
    return sendAs("HarvestFacet", "harvestRun", [id, 0n, 0n], { from: who, label: from ? `${whoName(from)} runs the silo's harvest` : "Run the silo's harvest" });
  }, {
    icon: "🌽",
    big,
    kind: big ? "primary" : "ghost",
    fn: "HarvestFacet.harvestRun",
    xp: from ? 10 : 35,
    quest: from ? null : "claim",
    sound: "cashout",
    done: "Harvest in",
    after: (r, b) => {
      const e = eventOf(r, "HarvestRun");
      const tower = document.querySelector(".pl-harvest-tower");
      if (tower) {
        tower.classList.remove("is-churn");
        void tower.offsetWidth;
        tower.classList.add("is-churn");
      }
      flash("rgba(255,214,120,.25)", 320);
      burst(tower ?? b, { kind: "coins", count: 28 });
      if (!e) return;
      if (!from) flyTo(b, "#hud-send", { icon: "🪙", count: 6 });
      floatText(b, `+${lp(e.lpMinted)} into the silo · tip ${compact(e.callerReward)} SEND`, { kind: "gain", big: true });
      chat(FARMER, `${compact(e.harvested)} SEND off the field, ${compact(e.swappedSend)} of it swapped for ${eth(e.ethOut, 5)}, and back in the ground as ${lp(e.lpMinted)}. ${e.twapPriced ? "Priced by the Tower, fair and square." : "No Tower price: a keeper ran it on the pool's own quote."}`);
    },
  });
}

// --- the silo itself ----------------------------------------------------------------------------------------
function silo(live$) {
  const art = live(async () => {
    const id = await siloId();
    const v = id === null ? null : await view("HarvestViewFacet", "harvestSilo", [id]);
    const fill = v ? fillOf(v.pending) : 0.04;
    const count = h("b.pl-harvest-count", v ? num(v.pending).toLocaleString("en-US", { maximumFractionDigits: 0 }) : "0");
    const tower = h(
      "div.pl-harvest-tower",
      { style: { "--fill": String(fill) }, role: "img", "aria-label": v ? `Silo #${v.id}: ${compact(v.pending)} SEND waiting in its field` : "An empty silo" },
      h("div.pl-harvest-roof", { "aria-hidden": "true" }),
      h("div.pl-harvest-body", { "aria-hidden": "true" }, h("i.pl-harvest-grain")),
      h("div.pl-harvest-door", { "aria-hidden": "true" }),
    );
    live$.pending = { el: count, last: v?.pending ?? 0n, fill: tower };
    if (!v) return h("div.pl-harvest-scene", tower, h("p.dim", "No silo stands yet."));
    return h(
      "div.pl-harvest-scene",
      tower,
      h(
        "div.stack",
        h("div.pl-harvest-ready", { "data-tip": "harvestSilo: the SEND the field owes the silo now (re-read every few seconds)" }, h("small.pl-harvest-k", "SEND ripening in the field"), count),
        h(
          "div.pl-harvest-stats",
          stat({ label: "LP in the silo", value: compact(v.totalAssets), icon: "🌾", tip: `${fmt(v.staked)} LP planted in field #${v.farmId}, ${fmt(v.idle)} waiting at the silo` }),
          stat({ label: "LP per share", value: (num(v.lpPerShareE18) || 0).toLocaleString("en-US", { maximumFractionDigits: 6 }), icon: "📈", kind: "gold", tip: "What one silo share redeems for: it only grows, with every harvest" }),
          stat({ label: "Harvests", value: String(v.harvests), icon: "🌽", kind: "ice", tip: v.lastHarvest ? `The last one ${new Date(Number(v.lastHarvest) * 1000).toLocaleString("en-US")}` : "None yet" }),
        ),
        rewards([
          { icon: "🪴", text: v.active ? `Planted in field #${v.farmId}` : "Retired: nothing planted", kind: v.active ? "green" : "red" },
          { icon: "♻️", text: `${lp(v.totalCompounded)} grown so far`, kind: "ice" },
          v.sendHeld || v.ethHeld ? { icon: "🧺", text: `waiting to pool: ${compact(v.sendHeld)} SEND + ${eth(v.ethHeld, 6)}` } : null,
          v.tipJar ? { icon: "🫙", text: `tip jar ${compact(v.tipJar)} SEND` } : null,
        ]),
      ),
    );
  });
  const bar = live(async () => {
    const id = await siloId();
    let main;
    let extra = null;
    if (id === null) {
      const farms = await sendEthFarms();
      if (!(await poolId())) main = goVerb("Open the SEND/ETH pool →", "Walks to the Riverside Market: the first liquidity there opens the SEND/ETH pool whose LP the silo farms", "amm");
      else if (!farms.length) main = goVerb("Break ground at the Fields →", "Walks to The Fields, where the diamond's owner adds a field for the SEND/ETH LP (farmAdd): the silo is planted in one", "farm");
      else if (isOwner()) main = verb(`Open the silo on field #${farms[0]}`, `harvestOpenSilo(${farms[0]}): stands a silo over that SEND/ETH field (one silo per field). Only the diamond's owner may.`, async () => sendAs("HarvestAdminFacet", "harvestOpenSilo", [farms[0]], { label: `Open a silo on field #${farms[0]}` }), { icon: "🏗️", big: true, fn: "HarvestAdminFacet.harvestOpenSilo", xp: 30, sound: "hammer", done: "The silo stands", after: (r) => { const e = eventOf(r, "HarvestSiloOpened"); if (e) st.silo = e.siloId; } });
      else main = goVerb("Visit the Fields →", "No silo stands yet and only the diamond's owner can open one: meanwhile, farm by hand at The Fields", "farm");
    } else {
      const [pv, keeper, a, lpId, v] = await Promise.all([view("HarvestViewFacet", "harvestPreview", [id]), view("HarvestViewFacet", "harvestIsKeeper", [me()]), view("HarvestViewFacet", "harvestAccount", [id, me()]), lpIdNow(), view("HarvestViewFacet", "harvestSilo", [id])]);
      const myLp = await view("LedgerFacet", "balanceOf", [me(), lpId]);
      const cfg = await view("HarvestViewFacet", "harvestConfig");
      if (pv.canRun && (!pv.keeperOnly || keeper)) main = runVerb(id, { big: true });
      else if (v.active && myLp >= cfg.minDeposit) main = depositVerb(id, myLp, { big: true });
      else if (NET.testnet && v.active && a.shares === 0n) main = verb("Get shares and add them", `ammAddLiquidityEth at the Riverside Market: ${compact(LP_SEND())} SEND and the ETH that pairs with it (sent from your wallet) for SEND/ETH LP shares, then pour them into the silo on the next click`, () => fetchLp(LP_SEND()), { icon: "💧", big: true, kind: "primary", fn: "AmmFacet.ammAddLiquidityEth", xp: 15, sound: "pour", done: "LP fetched" });
      else if (NET.testnet && pv.toPool >= cfg.minHarvest && pv.keeperOnly && !keeper) main = await snapshotStep();
      else if (a.shares > 0n || v.totalShares > 0n) {
        const f = await view("FarmViewFacet", "farmConfig");
        const growing = f.rewardRate > 0n && Number(f.periodFinish) > (await now());
        main = growing && NET.testnet
          ? verb("Read the harvest board", `harvestPreview: what the field owes the silo now (${compact(pv.pending)} SEND). A harvest needs ${compact(cfg.minHarvest)} SEND grown; the field pays by the second, on the chain's real clock, so come back when it has grown`, async () => (await view("HarvestViewFacet", "harvestPreview", [id]), true), { icon: "📋", big: true, kind: "ghost", xp: 2, done: "The board is read" })
          : growing
            ? verb("Let a day grow", "Time machine: moves your private chain's clock forward a day (one empty block) so the field pays the silo", () => timeTravel(DAY), { icon: "⏩", big: true, kind: "primary", sound: "time", xp: 5, quest: "time", done: "A day of growing", local: true })
            : goVerb("Fund the Fields →", "Walks to The Fields, whose owner funds a harvest period (farmNotifyReward): nothing grows until then", "farm");
        if (pv.toPool >= cfg.minHarvest && pv.keeperOnly && !keeper) extra = goVerb("Update the Oracle Tower →", "No average price to check a harvest against: walk to the Oracle Tower and feed it observations (twapUpdate), then anyone may harvest", "twap", { big: false, kind: "ghost" });
      } else main = verb("Get shares and add them", `ammAddLiquidityEth at the Riverside Market: ${compact(LP_SEND())} SEND and the ETH that pairs with it (sent from your wallet) for SEND/ETH LP shares, then pour them in on the next click`, () => fetchLp(LP_SEND()), { icon: "💧", big: true, kind: "primary", fn: "AmmFacet.ammAddLiquidityEth", xp: 15, sound: "pour", done: "LP fetched" });
    }
    // the story's "Go" lands on whatever the main button is right now (open the silo, fetch LP, …)
    if (main?.dataset) main.dataset.step = [main.dataset.step, "fr-harvest"].filter(Boolean).join(" ");
    return h("div.station-actions", main, extra);
  });
  return station({
    icon: "🌽",
    title: "The silo",
    desc: "The silo keeps its LP planted in a field. As the field pays SEND, the silo fills; a harvest swaps half of it to ETH, pools the two back into LP and plants that, so every share holds more LP than before.",
    wide: true,
    glow: true,
    children: [art, st.chat, bar],
  });
}

function depositVerb(id, amount, { big = false } = {}) {
  return verb(big ? `Put in ${lp(amount)}` : "Put shares in", `harvestDeposit(${id}, ${fmt(amount)}): moves that much SEND/ETH LP from your ledger into the silo for shares at today's LP-per-share, with the shares' part of the SEND and ETH already waiting to be pooled, at par (your ledger is topped up from your wallet first); the silo plants the LP once its idle LP reaches the field's 1,000 LP minimum`, () => pourIn(id, amount), {
    icon: "🪣",
    big,
    kind: big ? "primary" : "gold",
    fn: "HarvestFacet.harvestDeposit",
    xp: 30,
    quest: "stake",
    sound: "pour",
    done: "LP in the silo",
    after: (r, b) => {
      const e = eventOf(r, "HarvestDeposited");
      flyTo(b, document.querySelector(".pl-harvest-tower") ?? b, { icon: "💧", count: 8 });
      if (e) floatText(b, `+${compact(e.shares)} silo shares`, { kind: "gain" });
      chat(FARMER, "In it goes. I'll keep it planted and turn every harvest back into LP for you.");
    },
  });
}

// --- your sacks: shares in, LP out ---------------------------------------------------------------------------
function sacks() {
  // on the testnet a faucet's SEND pairs into a few LP shares, not thousands
  const amount = amountInput(NET.testnet ? "5" : "1000", "LP to pour in", "SEND/ETH LP shares to pour into the silo, in whole shares");
  const out = amountInput(NET.testnet ? "5" : "100", "Shares to take out", "Silo shares to redeem for LP, in whole shares");
  const body = live(async () => {
    const id = await siloId();
    if (id === null) return h("p.dim", "No silo yet.");
    const [a, lpId, sid] = await Promise.all([view("HarvestViewFacet", "harvestAccount", [id, me()]), lpIdNow(), view("HarvestViewFacet", "harvestShareId", [id])]);
    const myLp = await view("LedgerFacet", "balanceOf", [me(), lpId]);
    let inWant = 0n;
    let outWant = 0n;
    try {
      inWant = readWei(amount, "LP");
    } catch {}
    try {
      outWant = readWei(out, "Shares");
    } catch {}
    const [sharesFor, lpFor] = await Promise.all([view("HarvestViewFacet", "harvestPreviewDeposit", [id, inWant]), view("HarvestViewFacet", "harvestPreviewWithdraw", [id, outWant])]);
    return h(
      "div.stack",
      h(
        "div.pl-harvest-stats",
        stat({ label: "Your shares", value: compact(a.shares), icon: "🎟️", kind: "gold", tip: `harvestAccount: ${fmt(a.shares)} silo shares (ledger id ${String(sid).slice(0, 8)}…, kind LP)` }),
        stat({ label: "Worth", value: lp(a.lp), icon: "🌾", tip: `harvestAccount: your shares redeem for ${fmt(a.lp)} LP, ${fmt(a.send)} SEND and ${eth(a.eth, 8)} now (their part of what waits to be pooled, the field's owed SEND counted)` }),
        stat({ label: "LP in your ledger", value: lp(myLp), icon: "💧", kind: "ice", tip: "SEND/ETH LP shares you hold and could pour in" }),
      ),
      h("small.mute", { "data-tip": "harvestPreviewDeposit / harvestPreviewWithdraw" }, `Pouring ${compact(inWant)} LP in now would give ${compact(sharesFor.shares)} shares, buying into the waiting harvest with ${compact(sharesFor.send)} SEND${sharesFor.eth > 0n ? ` and ${eth(sharesFor.eth, 8)}` : ""}; taking ${compact(outWant)} shares out would give ${lp(lpFor.lp)}${lpFor.send > 0n ? ` + ${compact(lpFor.send)} SEND` : ""}${lpFor.eth > 0n ? ` + ${eth(lpFor.eth, 8)}` : ""}. Your share of the waiting SEND: ${compact(a.send)}.`),
    );
  });
  [amount, out].forEach((i) => i.addEventListener("input", () => body.redraw()));
  const bar = live(async () => {
    const id = await siloId();
    if (id === null) return null;
    const a = await view("HarvestViewFacet", "harvestAccount", [id, me()]);
    return h(
      "div.station-actions",
      verb("Put shares in", "harvestDeposit: moves the LP typed from your ledger into the silo for shares, with their part of the SEND and ETH waiting to be pooled (your ledger is topped up from your wallet first)", async () => {
        const id = await need();
        const want = readWei(amount, "LP to pour in");
        const have = await view("LedgerFacet", "balanceOf", [me(), await lpIdNow()]);
        if (have < want) throw refuse(have ? `You hold ${lp(have)}: pour in at most that, or fetch more LP at the silo above.` : "You hold no SEND/ETH LP: fetch some at the silo above first.");
        return pourIn(id, want);
      }, { icon: "🪣", kind: "gold", fn: "HarvestFacet.harvestDeposit", xp: 25, sound: "pour", done: "LP in the silo" }),
      verb("Take shares out", "harvestWithdraw: redeems the shares typed for their part of everything the silo holds for shareholders: LP (idle first, then out of the field) and the SEND and ETH waiting to be pooled, the field's owed SEND collected first. Always open, even when paused.", async () => {
        const id = await need();
        const want = readWei(out, "Shares to take out");
        const { shares } = await view("HarvestViewFacet", "harvestAccount", [id, me()]);
        if (shares < want) throw refuse(shares ? `You hold ${compact(shares)} silo shares: take out at most that.` : "You hold no silo shares: pour LP in first.");
        return sendAs("HarvestFacet", "harvestWithdraw", [id, want], { label: "Take shares out of the silo" });
      }, { icon: "🫳", kind: "ghost", fn: "HarvestFacet.harvestWithdraw", xp: 15, sound: "cashout", done: "LP back", after: (r, b) => { const e = eventOf(r, "HarvestWithdrawn"); if (e) floatText(b, outText(e), { kind: "gain" }); } }),
      a.shares > 0n
        ? verb("Empty my sack", `harvestWithdraw: redeems all ${compact(a.shares)} of your shares for their LP, SEND and ETH`, async () => sendAs("HarvestFacet", "harvestWithdraw", [await need(), a.shares], { label: "Empty my silo sack" }), { icon: "🧺", kind: "ghost", fn: "HarvestFacet.harvestWithdraw", xp: 15, sound: "cashout", done: "Sack emptied", after: (r, b) => { const e = eventOf(r, "HarvestWithdrawn"); if (e) floatText(b, outText(e), { kind: "gain", big: true }); } })
        : null,
    );
  });
  return station({
    icon: "🎟️",
    title: "Your sacks",
    desc: "Silo shares are ledger items you can hold or hand on. Put LP in for shares; take shares out for LP whenever you like.",
    children: [body, h("div.pl-harvest-form", h("label.field", "LP to pour in", amount), h("label.field", "Shares to take out", out)), presets(amount, NET.testnet ? [["1", "1"], ["5", "5"], ["20", "20"]] : [["1,000", "1000"], ["5,000", "5000"]]), bar],
  });
}

// --- the harvest board: what a harvest would do -------------------------------------------------------------
function board() {
  const body = live(async () => {
    const id = await siloId();
    if (id === null) return h("p.dim", "No silo yet.");
    const [pv, cfg, keeper] = await Promise.all([view("HarvestViewFacet", "harvestPreview", [id]), view("HarvestViewFacet", "harvestConfig"), view("HarvestViewFacet", "harvestIsKeeper", [me()])]);
    const off = pv.twapOk && pv.twapOut > 0n ? (100 * (num(pv.spotOut) - num(pv.twapOut))) / num(pv.twapOut) : 0;
    return h(
      "div.stack",
      h(
        "div.pl-harvest-split",
        { "data-tip": "harvestPreview: where the field's SEND goes in a harvest now" },
        h("span.pl-harvest-seg.is-fee", { style: { flex: String(Math.max(0.05, num(pv.fee))) } }, `Fee ${compact(pv.fee)}`),
        h("span.pl-harvest-seg.is-tip", { style: { flex: String(Math.max(0.05, num(pv.callerReward))) } }, `Tip ${compact(pv.callerReward)}`),
        h("span.pl-harvest-seg.is-swap", { style: { flex: String(Math.max(0.05, num(pv.swapSend))) } }, `Swap ${compact(pv.swapSend)}`),
        h("span.pl-harvest-seg.is-pool", { style: { flex: String(Math.max(0.05, num(pv.toPool) - num(pv.swapSend))) } }, `Pool ${compact(pv.toPool - pv.swapSend)}`),
      ),
      rewards([
        { icon: "🌾", text: `${compact(pv.pending)} SEND in the field`, kind: pv.pending > 0n ? "green" : "" },
        pv.twapOk ? { icon: "🔭", text: `Tower: ${eth(pv.twapOut, 6)} for the swap`, kind: "ice" } : { icon: "🔭", text: "No Tower price: keepers only", kind: "red" },
        pv.swapSend ? { icon: "🛡️", text: `floor ${eth(pv.minEthOut, 6)}` } : null,
        pv.twapOk ? { icon: pv.priceOk ? "✅" : "⚠️", text: `pool ${off >= 0 ? "+" : ""}${off.toFixed(2)}% off the Tower`, kind: pv.priceOk ? "green" : "red" } : null,
      ]),
      h("small.mute", { "data-tip": "harvestConfig / harvestKeepers / harvestIsKeeper" }, `Fee ${pct(cfg.feeBps)} to the treasury (${whoName(cfg.treasury)}), tip ${pct(cfg.callerRewardBps)}, slippage band ${pct(cfg.slippageBps)} around a ${Math.round(Number(cfg.twapPeriod) / 60)}-minute Tower average. A harvest needs at least ${compact(cfg.minHarvest)} SEND. ${keeper ? "You may harvest without the Tower (owner or keeper)." : "You are not a keeper."} ${pv.canRun ? "Ready to run." : pv.toPool < cfg.minHarvest ? "Not enough grown yet." : pv.priceOk ? "" : "The pool has been pushed: wait for it to settle."}`),
    );
  });
  const bar = live(async () => {
    const id = await siloId();
    if (id === null) return null;
    return h(
      "div.station-actions",
      runVerb(id),
      verb("Plant the idle LP", "harvestPlant: plants LP waiting at the silo in its field (deposits and harvests do this by themselves once the field's 1,000 LP minimum is met). Anyone may.", async () => sendAs("HarvestFacet", "harvestPlant", [await need()], { label: "Plant the silo's idle LP" }), { icon: "🌱", kind: "ghost", fn: "HarvestFacet.harvestPlant", xp: 10, done: "Planted" }),
      timeVerb(DAY, "Wait a day", undefined, { local: true }),
      goVerb("Oracle Tower →", "Walks to the Oracle Tower, whose observations (twapUpdate) give the silo the average price every harvest is checked against", "twap", { big: false, kind: "ghost" }),
    );
  });
  return station({
    icon: "📋",
    title: "The harvest board",
    desc: "Before a harvest runs, the board shows where the SEND goes and checks the pool against the Oracle Tower's average: a pushed pool makes the harvest refuse instead of selling cheap.",
    children: [body, bar],
  });
}

// --- the farmhands: the cast join in --------------------------------------------------------------------------
function farmhands() {
  const list = live(async () => {
    const id = await siloId();
    if (id === null) return null;
    const rows = await Promise.all([FARMER, PEPE, RUGGER, 4].map(async (i) => [i, await view("HarvestViewFacet", "harvestAccount", [id, C.accounts[i]])]));
    return h("div.pl-harvest-hands", rows.map(([i, a]) => h("div.pl-harvest-hand", { "data-tip": `harvestAccount: ${fmt(a.shares)} shares worth ${fmt(a.lp)} LP and ${fmt(a.send)} SEND` }, h("span", { "aria-hidden": "true" }, CAST[i].emoji), h("b", CAST[i].name()), h("small.mute", a.shares ? `${compact(a.shares)} shares · ${lp(a.lp)}` : "no sack yet"))));
  });
  const bar = live(async () => {
    const id = await siloId();
    if (id === null) return null;
    const [pv, pepeKeeper, rug] = await Promise.all([view("HarvestViewFacet", "harvestPreview", [id]), view("HarvestViewFacet", "harvestIsKeeper", [C.accounts[PEPE]]), view("HarvestViewFacet", "harvestAccount", [id, C.accounts[RUGGER]])]);
    const pepeCan = pv.canRun && (!pv.keeperOnly || pepeKeeper);
    return h(
      "div.station-actions",
      verb("Farmer pours his LP in", `Farmer Send fetches SEND/ETH LP at the Riverside Market (ammAddLiquidityEth, ${compact(LP_SEND())} SEND and its ETH) and pours it all into the silo (harvestDeposit), buying into the SEND waiting to be pooled at par`, async () => {
        const from = C.accounts[FARMER];
        const lpId = await lpIdNow();
        const before = await view("LedgerFacet", "balanceOf", [from, lpId]);
        await fetchLp(LP_SEND(), from);
        const got = (await view("LedgerFacet", "balanceOf", [from, lpId])) - before;
        if (got <= 0n) throw refuse("Farmer Send came back without LP.");
        return pourIn(id, got + before, from, `${cname(FARMER)} pours his LP into the silo`);
      }, { icon: "🧑‍🌾", kind: "ghost", fn: "HarvestFacet.harvestDeposit", xp: 10, sound: "pour", done: "The Farmer's LP is in", after: () => chat(FARMER, "There. My LP works harder in the silo than it ever did in my barn.") }),
      pepeCan
        ? runVerb(id, { from: C.accounts[PEPE], label: "Pepe harvests for the tip" })
        : verb("Pepe tries to harvest", `Pepe calls harvestRun for the tip, but ${pv.toPool < 1000n * E18 ? "there is too little SEND grown (HarvestTooSmall)" : pv.keeperOnly ? "with no Tower price only keepers may (HarvestKeeperOnly)" : "the pool's price is off the Tower's (HarvestPriceOff)"}`, () => sendAs("HarvestFacet", "harvestRun", [id, 0n, 0n], { from: C.accounts[PEPE], label: `${cname(PEPE)} tries to run the harvest` }), { icon: "🐸", kind: "ghost", fn: "HarvestFacet.harvestRun", xp: 10, expectRevert: true, revertText: "The silo said not yet", done: "Pepe was turned away", after: () => chat(PEPE, "Not yet? Fine. I'll be back when it's ripe.") }),
      rug.shares === 0n
        ? verb("Rugger raids the silo", "Rugger calls harvestWithdraw for 1,000 shares he never bought: shares are ledger items and his ledger holds none (HarvestInsufficientShares)", () => sendAs("HarvestFacet", "harvestWithdraw", [id, 1000n * E18], { from: C.accounts[RUGGER], label: `${cname(RUGGER)} tries to empty the silo` }), { icon: "🦹", kind: "danger", fn: "HarvestFacet.harvestWithdraw", xp: 10, expectRevert: true, revertText: "The silo stays shut", done: "Rugger got nothing", after: (r, b) => (shake(b, 6, 260), chat(RUGGER, "Locked tighter than a bank! Who builds a silo like that?")) })
        : null,
    );
  });
  return station({
    icon: "👥",
    title: "The farmhands",
    desc: "The cast pour their own LP in and run harvests for the tip. The same silo, the same shares: whoever runs it, every shareholder's LP grows.",
    children: [list, bar],
  });
}

// --- the silo office (owner) --------------------------------------------------------------------------------
function office() {
  const farmIn = amountInput("1", "Field id", "The id of a SEND/ETH field at The Fields to stand a silo on");
  farmIn.step = "1";
  const fee = amountInput("3", "Fee %", "The owner's cut of each harvest's SEND, in percent (at most 10)");
  const tip = amountInput("0.5", "Tip %", "Whoever runs a harvest keeps this percent (at most 1)");
  const slip = amountInput("3", "Slippage %", "How far the swap may land from the Tower's average, and the pool's price from it (0.1 to 10)");
  const win = amountInput("30", "Tower window (min)", "The Oracle Tower average every harvest is checked against, in minutes (15 to 720)");
  const pick = castPicker({ value: st.keeper, onPick: (i) => (st.keeper = i), label: "Keeper" });
  const bps = (input, what) => {
    const v = Number(input.value);
    if (!Number.isFinite(v) || v < 0) throw refuse(`${what}: "${input.value}" is not a percent`);
    return BigInt(Math.round(v * 100));
  };
  const info = live(async () => {
    const [n, keepers, cfg] = await Promise.all([view("HarvestViewFacet", "harvestSiloCount"), view("HarvestViewFacet", "harvestKeepers"), view("HarvestViewFacet", "harvestConfig")]);
    const farms = await sendEthFarms();
    const taken = await Promise.all(farms.map((f) => view("HarvestViewFacet", "harvestSiloOfFarm", [f])));
    const silos = await Promise.all(Array.from({ length: Number(n) }, (_, i) => view("HarvestViewFacet", "harvestSilo", [BigInt(i + 1)])));
    return h(
      "div.stack",
      h("small.mute", { "data-tip": "harvestSiloCount / harvestSilo / harvestSiloOfFarm" }, `${n} silo${n === 1n ? "" : "s"}: ${silos.map((v) => `#${v.id} on field #${v.farmId}${v.active ? "" : " (retired)"}`).join(", ") || "none"}. SEND/ETH fields: ${farms.map((f, i) => `#${f}${taken[i] ? ` (silo #${taken[i]})` : " (free)"}`).join(", ") || "none yet"}.`),
      h("small.mute", { "data-tip": "harvestKeepers / harvestConfig" }, `Keepers: ${keepers.length ? keepers.map(whoName).join(", ") : "only the owner"}. Caps: fee ${pct(cfg.maxFeeBps)}, tip ${pct(cfg.maxCallerRewardBps)}, slippage ${pct(cfg.minSlippageBps)} to ${pct(cfg.maxSlippageBps)}, window ${Number(cfg.minTwapPeriod) / 60} to ${Number(cfg.maxTwapPeriod) / 60} minutes. Deposits from ${fmt(cfg.minDeposit, 0)} LP; the field plants from ${fmt(cfg.farmMinStake, 0)} LP.`),
    );
  });
  const toggle = live(async () => {
    const id = await siloId();
    if (id === null) return null;
    const v = await view("HarvestViewFacet", "harvestSilo", [id]);
    return verb(v.active ? "Retire the silo" : "Reopen the silo", `harvestSetSiloActive(${id}, ${!v.active}): ${v.active ? "pulls every planted LP back to the silo, ready to withdraw, and takes no deposits" : "plants the idle LP again and takes deposits"}. Only the diamond's owner may.`, () => sendAs("HarvestAdminFacet", "harvestSetSiloActive", [id, !v.active], { label: v.active ? "Retire the silo" : "Reopen the silo" }), { icon: v.active ? "🚧" : "🏗️", kind: "ghost", fn: "HarvestAdminFacet.harvestSetSiloActive", xp: 10, done: v.active ? "Silo retired" : "Silo reopened" });
  }, "div.row");
  return station({
    icon: "🏚️",
    title: "The silo office",
    desc: "The diamond's owner stands silos over SEND/ETH fields, retires them, and sets the fee, the tip, the slippage band, the Tower window and who may harvest without the Tower.",
    tags: [{ text: "👑 Owner only", kind: "gold", tip: "Anyone else is refused (NotContractOwner)" }],
    children: [info, h("div.pl-harvest-form", h("label.field", "Field id", farmIn), h("label.field", "Fee %", fee), h("label.field", "Tip %", tip), h("label.field", "Slippage %", slip), h("label.field", "Tower window (min)", win)), h("small.pl-harvest-k", "Keeper"), pick, toggle],
    actions: [
      verb("Open a silo", "harvestOpenSilo(field): stands a silo over that field, which must farm the SEND/ETH LP (one silo per field). Only the diamond's owner may.", () => sendAs("HarvestAdminFacet", "harvestOpenSilo", [BigInt(Math.max(0, Math.floor(Number(farmIn.value) || 0)))], { label: "Open a silo" }), { icon: "🏗️", kind: "ghost", fn: "HarvestAdminFacet.harvestOpenSilo", xp: 20, sound: "hammer", done: "A silo stands" }),
      verb("Set the fee", "harvestSetFee(bps): the owner's cut of each harvest's SEND (at most 10%). Only the diamond's owner may.", () => sendAs("HarvestAdminFacet", "harvestSetFee", [bps(fee, "Fee")], { label: "Set the silo's fee" }), { icon: "💼", kind: "ghost", fn: "HarvestAdminFacet.harvestSetFee", xp: 10, done: "Fee set" }),
      verb("Set the tip", "harvestSetCallerReward(bps): what whoever runs a harvest keeps (at most 1%). Only the diamond's owner may.", () => sendAs("HarvestAdminFacet", "harvestSetCallerReward", [bps(tip, "Tip")], { label: "Set the harvest tip" }), { icon: "🪙", kind: "ghost", fn: "HarvestAdminFacet.harvestSetCallerReward", xp: 10, done: "Tip set" }),
      verb("Set the slippage band", "harvestSetSlippage(bps): 0.1% to 10%. Only the diamond's owner may.", () => sendAs("HarvestAdminFacet", "harvestSetSlippage", [bps(slip, "Slippage")], { label: "Set the slippage band" }), { icon: "🛡️", kind: "ghost", fn: "HarvestAdminFacet.harvestSetSlippage", xp: 10, done: "Band set" }),
      verb("Set the Tower window", "harvestSetTwapPeriod(seconds): 15 minutes to 12 hours. Only the diamond's owner may.", () => sendAs("HarvestAdminFacet", "harvestSetTwapPeriod", [BigInt(Math.round((Number(win.value) || 0) * 60))], { label: "Set the Tower window" }), { icon: "🔭", kind: "ghost", fn: "HarvestAdminFacet.harvestSetTwapPeriod", xp: 10, done: "Window set" }),
      verb("Make keeper", "harvestSetKeeper(picked, true): lets the picked character run harvests when the Tower has no price (at most 20 keepers). Only the diamond's owner may.", () => sendAs("HarvestAdminFacet", "harvestSetKeeper", [C.accounts[pick.read()], true], { label: `Make ${cname(pick.read())} a keeper` }), { icon: "🗝️", kind: "ghost", fn: "HarvestAdminFacet.harvestSetKeeper", xp: 10, done: "Keeper named" }),
      verb("Drop 1 SEND in", "A plain ledger transfer (LedgerFacet.transfer) of 1 SEND straight into the silo's escrow: no book counts it, so the sweep beside this can return it", async () => {
        await ensureSend(E18);
        return sendAs("LedgerFacet", "transfer", [(await view("HarvestViewFacet", "harvestConfig")).escrow, TOKEN.SEND, E18], { label: "Drop SEND into the silo's escrow" });
      }, { icon: "🌊", kind: "ghost", xp: 5, done: "SEND dropped in" }),
      verb("Sweep stray SEND", "harvestSweepStranded(SEND, you): returns SEND in the escrow beyond what the silos hold for shareholders and their tip jars. Only the diamond's owner may.", () => sendAs("HarvestAdminFacet", "harvestSweepStranded", [TOKEN.SEND, me()], { label: "Sweep stray SEND from the silo" }), { icon: "🧹", kind: "ghost", fn: "HarvestAdminFacet.harvestSweepStranded", xp: 10, sound: "coins", done: "Strays swept" }),
      verb("Sweep stray LP", "harvestSweepStranded(LP, you): returns SEND/ETH LP in the escrow beyond the silos' idle LP (planted LP sits in the field, never here). Only the diamond's owner may.", async () => sendAs("HarvestAdminFacet", "harvestSweepStranded", [await lpIdNow(), me()], { label: "Sweep stray LP from the silo" }), { icon: "🧹", kind: "ghost", fn: "HarvestAdminFacet.harvestSweepStranded", xp: 10, sound: "coins", done: "Strays swept" }),
      verb("Dismiss keeper", "harvestSetKeeper(picked, false). Only the diamond's owner may.", () => sendAs("HarvestAdminFacet", "harvestSetKeeper", [C.accounts[pick.read()], false], { label: `Dismiss ${cname(pick.read())} as keeper` }), { icon: "🚪", kind: "ghost", fn: "HarvestAdminFacet.harvestSetKeeper", xp: 5, done: "Keeper dismissed" }),
    ],
  });
}
