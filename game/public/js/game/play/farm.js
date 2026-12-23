// The Fields: plant SEND/ETH LP shares, harvest SEND. Farmer Send works the land.
//   The seed barn      LP shares from the Riverside Market (AmmFacet.ammAddLiquidityEth)
//   The fields         every farm as a plot: crops that grow with your harvest (re-read
//                      from the chain every few seconds), plant, harvest, pull some up,
//                      exit, abandon, refresh your veSEND boost
//   Over the fence     Farmer Send plants his own LP; check a neighbour's stale boost
//   The almanac        the stream, the period, each field's share, catch-up, the time machine
//   The barn office    the owner's levers: break new ground, allocation, open/close,
//                      fund a harvest period, its length, reclaim
import { C, KIND, NET, makeId } from "../../chain.js";
import { CAST, me, sendAs, view, walletSend } from "../../game.js";
import { clear, h } from "../../ui.js";
import { isOwner, live, refuse, now } from "../../screens/kit.js";
import { ensureSend } from "../../screens/farms/common.js";
import { poolId, poolInfo, reservesOf } from "../../screens/farms/dex.js";
import { burst, countUp, floatText, shake } from "../../engine/juice.js";
import { countdown, grid, meter, presets, rewards, say, stat, station, useCss, verb } from "../../engine/ui-game.js";
import { DAY, E18, SEND_ID as SEND, amountInput, cname, compact, durLabel, fmt, fmtE, isMe, num, ownerDesk, pct, phoneTidy, readWei, timeVerb, whoName, x } from "./staking.js";
import { go } from "../../nav.js";

const FIELD_NAMES = ["", "North Field", "River Bend", "Hilltop Acre", "Old Orchard", "Windmill Patch", "Pumpkin Row", "Back Forty", "Sunflower Strip"];
const fieldName = (id) => `${FIELD_NAMES[Number(id)] ?? "Field"} (#${id})`;
const FARMER = 5;
/** The SEND/ETH LP's ledger id (pool 1 before anyone opens the pool: its LP ids are fixed by the pool number). */
const lpId = async () => makeId(KIND.LP, (await poolId()) || 1n);
const lpOf = async (addr = me()) => view("LedgerFacet", "balanceOf", [addr, await lpId()]);
/** ETH that pairs with `send` at the pool's price (10,000,000 SEND per ETH when the pool is new: the first deposit sets the price). */
async function ethFor(send) {
  const p = await poolInfo();
  if (!p) return { eth: send / 10_000_000n, fresh: true };
  const r = reservesOf(p);
  if (!r.send || !r.eth) return { eth: send / 10_000_000n, fresh: true };
  return { eth: (send * r.eth + r.send - 1n) / r.send, fresh: false };
}
/** LP shares the pool mints for `send` SEND (and the matching ETH): send × supply / SEND reserve. */
async function lpFor(send) {
  const p = await poolInfo();
  if (!p || !p.totalSupply) return 0n;
  const r = reservesOf(p);
  return r.send ? (send * p.totalSupply) / r.send : 0n;
}
/** SEND (with matching ETH) that mints `lp` LP shares at the pool's ratio, rounded up to a whole 100,000. */
async function sendForLp(lp) {
  const p = await poolInfo();
  if (!p || !p.totalSupply || lp <= 0n) return 0n;
  const need = (lp * reservesOf(p).send) / p.totalSupply + 1n;
  const step = 100_000n * E18;
  return ((need + step - 1n) / step) * step;
}
/** Pours `send` SEND and the matching ETH (from the wallet, 1% spare stays in the vault) into the pool for LP. */
async function fetchLp(send, from = me()) {
  // say what is short before anything is sent: SEND from the wallet and vault, ETH from the wallet
  if (String(from).toLowerCase() === me().toLowerCase()) {
    const [w, v] = await Promise.all([walletSend(from), view("LedgerFacet", "balanceOf", [from, SEND])]);
    // $SEND takes 1% on the way into the vault, so a wallet's SEND counts for 99% of itself here
    if ((w * 99n) / 100n + v < send) throw refuse(`That takes ${fmt(send)} SEND and you hold ${fmt((w * 99n) / 100n + v)} (your vault, plus your wallet after $SEND's 1% transfer fee). ${NET.testnet ? "Take the faucet's daily test $SEND (the 🌐 pill), or buy SEND at the Riverside Market." : "Buy SEND at the Riverside Market."}`);
  }
  await ensureSend(send, from);
  const { eth } = await ethFor(send);
  return sendAs("AmmFacet", "ammAddLiquidityEth", [SEND, send, (send * 99n) / 100n, (eth * 99n) / 100n, from], { from, value: (eth * 101n) / 100n, label: `${from === me() ? "Fetch" : `${whoName(from)} fetches`} LP from the Riverside Market` });
}
const stage = (pending) => (pending <= 0n ? 0 : pending < E18 ? 1 : pending < 1000n * E18 ? 2 : 3);
const CROP = ["🟫", "🌱", "🌿", "🌾"];

export default {
  hostWho: FARMER,
  host: async () => {
    const stakes = await view("FarmViewFacet", "farmStakesOf", [me()]).catch(() => []);
    const ripe = [...stakes].filter((s) => s.pending > 0n);
    if (ripe.length) return "Smell that? Your crops are ripe. Harvest them before Rugger gets ideas.";
    if (stakes.length) return "Your LP is in the ground. Every second the stream runs, the crops grow.";
    return "Howdy. LP shares from the Riverside Market go in the ground here, and SEND comes up. Lock SEND at the Temple and they grow faster.";
  },
  intro: [
    { who: FARMER, text: "Farmer Send. I grow SEND the honest way: LP in, SEND out." },
    { who: FARMER, text: "Bring SEND/ETH LP shares from the Riverside Market and plant them in a field. Each field gets a share of the stream, and that share is set by the Town Hall's gauge vote." },
    { act: "point", text: "Your veSEND from the Staking Temple boosts your weight in every field, up to 4.5x. A bigger boost, a bigger harvest." },
  ],

  async ready() {
    const stakes = await view("FarmViewFacet", "farmStakesOf", [me()]).catch(() => []);
    const ripe = [...stakes].filter((s) => s.pending >= 1000n * E18).length; // worth the trip: 1,000 SEND or more
    return ripe ? { count: ripe, text: `Crops are ripe in ${ripe} field${ripe > 1 ? "s" : ""}: harvest at The Fields` } : null;
  },

  play(root) {
    useCss("css/play/staking.css"); // the owner's desk
    useCss("css/play/farm.css");
    const growing = new Map(); // field id → { el, crops, last }
    const amount = amountInput("1000", "LP to plant", "LP shares to plant or pull up, in whole shares (at least 1,000 to plant)");
    const pair = amountInput("10000000", "SEND to pair", "SEND to pour into the SEND/ETH pool with matching ETH from your wallet");
    root.append(grid(fields(amount, growing, pair), barn(amount, pair), fence(), almanac()), ownerDesk(office()));
    phoneTidy(root);
    let busy = false;
    const iv = setInterval(async () => {
      if (busy || document.hidden) return;
      busy = true;
      try {
        for (const [fid, o] of growing) {
          if (!o.el.isConnected) {
            growing.delete(fid);
            continue;
          }
          const v = await view("FarmViewFacet", "farmPending", [fid, me()]).catch(() => null);
          if (v === null || v === o.last) continue;
          countUp(o.el, num(o.last), num(v), { ms: 1600, format: (n) => n.toLocaleString("en-US", { maximumFractionDigits: 3 }) });
          if (stage(v) !== stage(o.last)) drawCrops(o.crops, v, true);
          o.last = v;
        }
      } finally {
        busy = false;
      }
    }, 3000);
    return () => clearInterval(iv);
  },
};

function drawCrops(el, pending, grow = false) {
  const s = stage(pending);
  clear(el, Array.from({ length: 12 }, (_, i) => h(`span.pl-farm-crop.s${s}`, { style: { "--d": `${(i % 6) * 0.18}s` } }, CROP[s])));
  if (grow) burst(el, { kind: "sparks", count: 14 });
}

// --- the fields --------------------------------------------------------------------------------------
/** The fields' main verb, picked from the chain: whatever the next useful thing is, and it can succeed now. */
function leadVerb(pair) {
  const harvest = (fid, pending) =>
    verb(`Harvest ${fieldName(fid)}`, `farmClaim(${fid}): pays the ${fmt(pending, 2)} SEND waiting there (and re-reads your boost)`, () => sendAs("FarmFacet", "farmClaim", [fid], { label: `Harvest ${fieldName(fid)}` }), {
      icon: "🧺", big: true, kind: "gold", step: "f-farm", fn: "FarmFacet.farmClaim", xp: 25, quest: "claim", sound: "harvest", done: "Harvested",
      fly: { icon: "🌾", to: "#hud-send", count: 12 },
      float: (r) => {
        const e = r?.logs?.find((l) => l.name === "FarmRewardPaid")?.args;
        return e ? `+${fmt(e.amount, 2)} SEND` : "+ SEND";
      },
    });
  const plantAll = (fid, lp) =>
    verb(`Plant ${compact(lp)} LP in ${fieldName(fid)}`, `farmStake(${fid}, all your LP): every LP share in your vault goes in the ground`, async () => sendAs("FarmFacet", "farmStake", [fid, await lpOf()], { label: `Plant LP in ${fieldName(fid)}` }), {
      icon: "🌱", big: true, step: "f-farm", fn: "FarmFacet.farmStake", xp: 40, quest: "farm", sound: "plant", done: "Planted", fx: "sparks", fxCount: 34,
    });
  const fetch = () =>
    verb("Get shares to plant", "AmmFacet.ammAddLiquidityEth: the SEND typed at the seed barn (topped up from your wallet) and the matching ETH from your wallet go into the SEND/ETH pool; the LP shares land in your vault", () => fetchLp(readWei(pair, "SEND to pair")), {
      icon: "💧", big: true, kind: "gold", step: "f-farm", xp: 30, quest: "lp", sound: "pour", done: "LP shares fetched", fx: "gems",
    });
  return live(async () => {
    const [list, mine, lp, cfg, t] = await Promise.all([view("FarmViewFacet", "farmList"), view("FarmViewFacet", "farmStakesOf", [me()]), lpOf(), view("FarmViewFacet", "farmConfig"), now()]);
    const open = [...list].filter((f) => f.active);
    // The Town Hall needs two open fields to take a vote (at most 50% on one), so the owner breaks two first.
    if (open.length < 2 && (!open.length || isOwner()))
      return verb(open.length ? "Break a second field" : "Break new ground", `farmAdd(lpId, 100): registers the SEND/ETH LP as a new field (and a Town Hall gauge) with 100 allocation points.${open.length ? " The Town Hall needs two fields to take a vote." : ""} Only the owner may.`, async () => sendAs("FarmAdminFacet", "farmAdd", [await lpId(), 100n], { label: "Break new ground at The Fields" }), { icon: "⛏️", big: true, step: ["f-farm", "f-vote"], fn: "FarmAdminFacet.farmAdd", xp: 20, sound: "hammer", done: "A new field is broken", fx: "smoke" });
    const stakes = [...mine];
    const best = stakes.sort((a, b) => (b.pending > a.pending ? 1 : b.pending < a.pending ? -1 : 0))[0];
    if (best && best.pending >= E18) return harvest(best.farmId, best.pending);
    if (!stakes.length) return lp >= cfg.minStake ? plantAll(open[0].id, lp) : fetch();
    const funded = Number(cfg.periodFinish) > t;
    const cooled = !Number(cfg.lastNotifyTime) || t >= Number(cfg.lastNotifyTime) + Number(cfg.notifyCooldown);
    if (!funded && cooled && isOwner()) {
      const d = cfg.rewardsDuration || 7n * BigInt(DAY);
      const cap = (cfg.maxRewardRate * d * 8n) / 10n;
      const a = cap < 5_000_000n * E18 ? cap : 5_000_000n * E18;
      return verb("Fund a harvest period", `farmNotifyReward(${compact(a)} SEND, ${durLabel(Number(d))}): nothing is streaming, so your crops can't grow. As the owner you fund the next period from your vault (topped up from your wallet).`, async () => {
        await ensureSend(a);
        return sendAs("FarmAdminFacet", "farmNotifyReward", [a, d], { label: "Fund a harvest period" });
      }, { icon: "💰", big: true, kind: "gold", step: "f-farm", fn: "FarmAdminFacet.farmNotifyReward", xp: 20, sound: "pour", done: "Harvest period funded", fx: "coins" });
    }
    if (lp >= cfg.minStake) return plantAll(stakes[0].farmId, lp);
    if (best && best.pending > 0n) return harvest(best.farmId, best.pending);
    return fetch();
  }, "div.pl-staking-lead");
}

function fields(amount, growing, pair) {
  const body = live(async () => {
    const [list, mine, boost, lp, t] = await Promise.all([view("FarmViewFacet", "farmList"), view("FarmViewFacet", "farmStakesOf", [me()]), view("StakingViewFacet", "stakeBoostOf", [me()]), lpOf(), now()]);
    growing.clear();
    const head = h(
      "div.pl-farm-head",
      stat({ label: "Shares you have", value: compact(lp), icon: "💧", kind: "ice", tip: "SEND/ETH LP shares in your ledger: fetch them at the seed barn" }),
      stat({ label: "Your veSEND boost", value: boost.boostBps ? x(boost.boostBps) : "1.0x", icon: "🚜", kind: "gold", tip: boost.until ? `stakeBoostOf: lasts until your earliest lock ends, ${new Date(Number(boost.until) * 1000).toLocaleDateString("en-US")}` : "Lock SEND at the Staking Temple to raise it (up to 4.5x)" }),
      h("label.field", "Shares to plant", amount),
    );
    if (!list.length) return h("div.stack", head, h("div.pl-farm-empty", h("div.pl-farm-soil", Array.from({ length: 12 }, () => h("span.pl-farm-crop.s0", "🟫"))), h("p", "No fields have been broken yet. The owner registers the SEND/ETH LP as fields; two or more give the Town Hall something to vote between.")));
    const byField = new Map([...mine].map((s) => [String(s.farmId), s]));
    return h(
      "div.stack",
      head,
      presets(amount, [["1,000", "1000"], ["5,000", "5000"], ["All my LP", async () => String(num(await lpOf()))]]),
      h("div.pl-farm-plots", [...list].map((f) => plot(f, byField.get(String(f.id)), amount, growing))),
    );
  });
  return station({
    icon: "🌾",
    title: "The fields",
    desc: "Plant LP shares and SEND grows from the stream. Each field's share of the stream follows last epoch's Town Hall vote (or the owner's allocation when the vote missed quorum); your veSEND multiplies your weight in it.",
    wide: true,
    glow: true,
    children: [body],
    actions: [leadVerb(pair)],
  });
}

function plot(f, s, amount, growing) {
  const fid = f.id;
  const pending = s?.pending ?? 0n;
  const crops = h("div.pl-farm-soil", { "aria-hidden": "true" });
  const harvest = h("b.stat-value.pl-farm-harvest", fmt(pending, 3));
  if (s) {
    drawCrops(crops, pending);
    growing.set(fid, { el: harvest, crops, last: pending });
  } else if (f.totalStaked > 0n) {
    // others farm here: their crops, dimmed
    crops.classList.add("others");
    drawCrops(crops, 2n * E18);
  } else clear(crops, Array.from({ length: 12 }, () => h("span.pl-farm-crop.s0", "🟫")));
  const card = h(`article.pl-farm-plot${f.active ? "" : ".closed"}${s ? ".mine" : ""}`);
  return clear(
    card,
    h(
      "div.row.between",
      h("h4.display", fieldName(fid)),
      h("div.row", f.active ? null : h("span.chip.red", { "data-tip": "Closed to new planting and gauge votes" }, "Closed"), h(`span.chip${f.shareFromGauge ? ".ice" : ""}`, { "data-tip": f.shareFromGauge ? "Its share follows last epoch's Town Hall vote" : "Its share follows the owner's allocation points (no gauge vote met quorum last epoch)" }, f.shareFromGauge ? "🗳️ Town Hall share" : "📐 Allocation share")),
    ),
    crops,
    meter({ label: "Share of the stream", value: Number(f.shareBps), max: 10000, kind: "green", icon: "🌊", text: `${pct(f.shareBps)} · ${compact(f.rewardPerSecond * 86400n)} SEND/day`, tip: "This field's share of the stream right now, and what it emits per day" }),
    h(
      "div.pl-farm-stats",
      stat({ label: "Planted", value: compact(f.totalStaked), unit: "LP", tip: `${f.stakerCount} farmer${f.stakerCount === 1n ? "" : "s"}; boosted weight ${compact(f.totalEffective)}` }),
      stat({ label: "Yours", value: s ? compact(s.staked) : "—", unit: s ? "LP" : "", kind: s ? "ice" : "", tip: s ? `Weight ${compact(s.effective)} at ${x(s.boostBps)}${s.liveBoostBps !== s.boostBps ? `; your locks give ${x(s.liveBoostBps)} now: refresh the boost` : ""}` : "You have nothing planted here" }),
      h("div.stat.stat-green", { "data-tip": "farmPending: your SEND waiting here, re-read from the chain every few seconds" }, h("div.stat-body", h("small.stat-label", "Harvest"), harvest)),
    ),
    s && s.liveBoostBps > s.boostBps ? h("p.pl-farm-tip", `🚜 Your locks now give ${x(s.liveBoostBps)}; this field still counts ${x(s.boostBps)}. Refresh the boost.`) : null,
    h(
      "div.station-actions",
      verb("Plant", `farmStake(${fid}, amount): moves that many LP shares from your vault into ${fieldName(fid)}`, async () => {
        const a = readWei(amount, "LP to plant");
        const [held, cfg] = await Promise.all([lpOf(), view("FarmViewFacet", "farmConfig")]);
        if (a < cfg.minStake) throw refuse(`A field takes at least ${compact(cfg.minStake)} LP at once.`);
        if (held < a) throw refuse(`You hold ${compact(held)} LP shares in your vault, and planting this takes ${compact(a)}. Fetch LP at the seed barn first.`);
        return sendAs("FarmFacet", "farmStake", [fid, a], { label: `Plant LP in ${fieldName(fid)}` });
      }, {
        icon: "🌱", kind: "ghost", fn: "FarmFacet.farmStake", xp: 40, quest: "farm", sound: "plant", done: "Planted",
        after: () => (burst(crops, { kind: "sparks", count: 30 }), floatText(crops, "🌱 Planted", { kind: "heal" })),
      }),
      s
        ? verb("Harvest", `farmClaim(${fid}): pays your SEND from this field and re-reads your boost`, () => sendAs("FarmFacet", "farmClaim", [fid], { label: `Harvest ${fieldName(fid)}` }), {
            icon: "🧺", kind: "gold", fn: "FarmFacet.farmClaim", xp: 25, quest: "claim", sound: "harvest", done: "Harvested",
            fly: { icon: "🌾", to: "#hud-send", count: 10 },
            float: (r) => {
              const e = r?.logs?.find((l) => l.name === "FarmRewardPaid")?.args;
              return e ? `+${fmt(e.amount, 3)} SEND` : "+ SEND";
            },
            after: () => shake(crops, 5, 260),
          })
        : null,
      s ? verb("Refresh boost", `farmRefreshBoost(${fid}, you): re-reads your veSEND boost into this field`, () => sendAs("FarmFacet", "farmRefreshBoost", [fid, me()], { label: `Refresh boost in ${fieldName(fid)}` }), { icon: "🔁", kind: "ghost", fn: "FarmFacet.farmRefreshBoost", xp: 10, sound: "boost", done: "Boost refreshed", fx: "magic" }) : null,
    ),
    s
      ? h(
          "details.pl-farm-more",
          h("summary", { "data-tip": "Pull some LP up, take it all out, or abandon the field" }, "Pull up"),
          h(
            "div.station-actions",
            verb("Pull some up", `farmWithdraw(${fid}, amount): the LP amount above back to your vault; the harvest stays claimable`, () => sendAs("FarmFacet", "farmWithdraw", [fid, readWei(amount, "LP to pull up")], { label: `Pull LP from ${fieldName(fid)}` }), { icon: "🪣", kind: "ghost", fn: "FarmFacet.farmWithdraw", xp: 15, done: "LP pulled up" }),
            verb("Exit the field", `farmExit(${fid}): all your LP back, and the harvest paid`, () => sendAs("FarmFacet", "farmExit", [fid], { label: `Exit ${fieldName(fid)}` }), { icon: "🚜", kind: "ghost", fn: "FarmFacet.farmExit", xp: 20, sound: "cashout", done: "Left the field with the harvest", fly: { icon: "🌾", to: "#hud-send", count: 8 } }),
            verb("Abandon", `farmEmergencyWithdraw(${fid}): all your LP back at once; the harvest is forfeited`, () => sendAs("FarmFacet", "farmEmergencyWithdraw", [fid], { label: `Abandon ${fieldName(fid)}` }), { icon: "🆘", kind: "danger", fn: "FarmFacet.farmEmergencyWithdraw", xp: 10, done: "Field abandoned", after: (r, b) => (burst(b, { kind: "smoke", count: 16 }), floatText(b, "Harvest forfeited", { kind: "loss" })) }),
          ),
        )
      : null,
  );
}

// --- the seed barn: LP from the market ---------------------------------------------------------------
function barn(amount, send) {
  const quote = h("p.pl-farm-quote");
  let typed = false;
  send.addEventListener("input", (e) => e.isTrusted && (typed = true));
  const drawQuote = async () => {
    try {
      const s = readWei(send, "SEND");
      const [{ eth, fresh }, lp, held, cfg] = await Promise.all([ethFor(s), lpFor(s), lpOf(), view("FarmViewFacet", "farmConfig")]);
      const gap = cfg.minStake > held ? cfg.minStake - held : 0n;
      const toPlant = gap ? await sendForLp(gap) : 0n;
      const pairsWith = toPlant ? (await ethFor(toPlant)).eth : 0n;
      clear(
        quote,
        `💧 ${fmt(s)} SEND pairs with ${fmt(eth, 6)} ETH${fresh ? " (the pool is new: this first deposit sets the price)" : " at the pool's price"}, for about ${compact(lp)} LP shares. `,
        gap ? `Planting takes ${compact(cfg.minStake)} LP at once: ${held ? `you hold ${compact(held)}, so ` : ""}about ${fmt(toPlant)} SEND with ${fmt(pairsWith, 6)} ETH more.` : `You hold ${compact(held)} LP: enough to plant.`,
      );
    } catch {
      clear(quote);
    }
  };
  send.addEventListener("input", drawQuote);
  drawQuote();
  // on the testnet an LP share costs much more SEND than here (its ETH is a thousandth): start the field at what planting needs
  if (NET.testnet)
    (async () => {
      const [held, cfg, w, v] = await Promise.all([lpOf(), view("FarmViewFacet", "farmConfig"), walletSend(me()), view("LedgerFacet", "balanceOf", [me(), SEND])]);
      const need = cfg.minStake > held ? await sendForLp(cfg.minStake - held) : 0n;
      // what planting needs, or as much of it as you hold (LP shares add up in your vault until there are enough)
      const step = 100_000n * E18;
      const mine = (((w * 98n) / 100n + v) / step) * step; // a wallet's SEND loses 1% on the way in: leave room
      const pick = need && mine >= step && mine < need ? mine : need;
      if (pick && !typed) {
        send.value = fmt(pick).replace(/,/g, "");
        drawQuote();
      }
    })().catch(() => {});
  const pool = live(async () => {
    const [p, lp] = await Promise.all([poolInfo(), lpOf()]);
    drawQuote();
    if (!p) return h("p.dim", "The Riverside Market has no SEND/ETH pool yet. Your first fetch opens it.");
    const r = reservesOf(p);
    return rewards([
      { icon: "🪙", text: `${compact(r.send)} SEND in the pool` },
      { icon: "Ξ", text: `${fmtE(r.eth, 3)} ETH in the pool`, kind: "ice" },
      { icon: "💧", text: `You hold ${compact(lp)} LP`, kind: lp ? "green" : "" },
    ]);
  });
  return station({
    icon: "🛖",
    title: "The seed barn",
    desc: "Seed for the fields is SEND/ETH LP from the Riverside Market. Pour in SEND and ETH, get LP shares back.",
    children: [pool, h("label.field", "SEND to pair", send), presets(send, [["5M", "5000000"], ["10M", "10000000"], ["50M", "50000000"]]), quote],
    actions: [
      verb("Fetch LP", "AmmFacet.ammAddLiquidityEth: deposits that SEND (topped up from your wallet if the vault is short) and the matching ETH from your wallet into the SEND/ETH pool; the LP shares land in your vault, and 1% spare ETH stays there too", () => fetchLp(readWei(send, "SEND to pair")), {
        icon: "💧", kind: "gold", xp: 30, quest: "lp", sound: "pour", done: "LP shares fetched", fx: "gems",
        after: async (r) => {
          const lp = await lpOf();
          amount.value = String(Math.floor(num(lp)));
          amount.dispatchEvent(new Event("input"));
        },
      }),
      verb("Visit the market", "Walks to the Riverside Market, where the pool lives", async () => true, { icon: "🛶", kind: "ghost", after: () => (go("loc/amm")) }),
    ],
  });
}

// --- over the fence: the neighbours ------------------------------------------------------------------
function fence() {
  let target = 1n;
  const list = live(async () => {
    const fs = await view("FarmViewFacet", "farmList");
    target = fs.length ? fs[0].id : 1n;
    const rows = [];
    for (const f of fs) {
      for (const a of await view("FarmViewFacet", "farmStakersOf", [f.id])) {
        if (isMe(a)) continue;
        const s = await view("FarmViewFacet", "farmStakeOf", [f.id, a]);
        const stale = s.liveBoostBps < s.boostBps;
        rows.push(
          h(
            "div.pl-farm-neighbour",
            h("span", `${whoName(a)} in ${fieldName(f.id)}: ${compact(s.staked)} LP at ${x(s.boostBps)}`, stale ? h("b.pl-farm-stale", ` (stale: ${x(s.liveBoostBps)} now)`) : null),
            verb("Check boost", `farmRefreshBoost(${f.id}, ${whoName(a)}): brings their boost down if their locks no longer back it (anyone may; it never raises someone else's)`, () => sendAs("FarmFacet", "farmRefreshBoost", [f.id, a], { label: `Check ${whoName(a)}'s boost` }), { icon: "🔍", kind: "ghost", fn: "FarmFacet.farmRefreshBoost", xp: 10, done: "Boost checked" }),
          ),
        );
      }
    }
    return rows.length ? h("div.stack", rows) : h("p.dim", "No neighbors farming yet.");
  });
  return station({
    icon: "🏡",
    title: "Over the fence",
    desc: "Farmer Send farms here too. Keep an eye on the neighbors: a boost whose lock has gone is stale, and anyone may bring it down.",
    children: [say(FARMER, "Mind if I plant next to you? Twenty million SEND of LP says yes."), list],
    actions: [
      verb(`${CAST[FARMER].name()} plants`, `${CAST[FARMER].name()} fetches LP with 20,000,000 SEND and matching ETH from his own wallet (AmmFacet.ammAddLiquidityEth), then plants all of it in the first field (farmStake)`, async () => {
        const from = C.accounts[FARMER];
        if (!(await view("FarmViewFacet", "farmList")).length) throw refuse("There is no field to plant in yet.");
        const [held, cfg] = await Promise.all([lpOf(from), view("FarmViewFacet", "farmConfig")]);
        if (held < cfg.minStake) {
          const more = await lpFor(20_000_000n * E18);
          if (held + more < cfg.minStake) throw refuse(`${CAST[FARMER].name()}'s 20,000,000 SEND would fetch about ${compact(more)} LP, and a field takes ${compact(cfg.minStake)} at once. On the testnet an LP share holds a thousandth of the ETH it does on the practice chain, so it takes far more SEND: about ${fmt(await sendForLp(cfg.minStake - held))}, more than his pocket money.`);
          await fetchLp(20_000_000n * E18, from);
        }
        return sendAs("FarmFacet", "farmStake", [target, await lpOf(from)], { from, label: `${cname(FARMER)} plants LP in ${fieldName(target)}` });
      }, { icon: "🧑‍🌾", fn: "FarmFacet.farmStake", xp: 15, sound: "plant", done: "Farmer Send planted", fx: "sparks" }),
    ],
  });
}

// --- the almanac: the stream, the period, records ------------------------------------------------------
function almanac() {
  const body = live(async () => {
    const [cfg, n, perPeriod, t, lp] = await Promise.all([view("FarmViewFacet", "farmConfig"), view("FarmViewFacet", "farmCount"), view("FarmViewFacet", "farmRewardForDuration"), now(), lpId()]);
    const ids = await view("FarmViewFacet", "farmIdsOfLp", [lp]);
    const rows = [];
    for (let i = 0n; i < n && i < 8n; i++) {
      const a = await view("FarmViewFacet", "farmAt", [i]);
      const [info, share] = await Promise.all([view("FarmViewFacet", "farmInfo", [a.id]), view("FarmViewFacet", "farmShareAt", [a.id, BigInt(t)])]);
      rows.push(h("li", h("span", fieldName(info.id)), h("b", pct(share.shareBps)), h("small.dim", ` ${share.fromGauge ? "by vote" : `${info.allocPoints} pts`} · paid ${compact(info.paid)}${info.forfeited ? ` · forfeited ${compact(info.forfeited)}` : ""}`)));
    }
    const running = Number(cfg.periodFinish) > t;
    return h(
      "div.stack",
      h(
        "div.row",
        running ? countdown(Number(cfg.periodFinish), { prefix: "Harvest period ends in", ready: "Period over", tip: "farmConfig.periodFinish: the stream stops then unless the owner funds another period", onReady: () => floatText(body, "The harvest period is over", { kind: "info" }) }) : h("span.chip.gold", { "data-tip": "farmNotifyReward starts a period" }, "No harvest period running"),
        h("span.chip", { "data-tip": "farmConfig.rewardsDuration" }, `Periods last ${durLabel(Number(cfg.rewardsDuration))}`),
      ),
      h(
        "div.pl-farm-stats",
        stat({ label: "Stream", value: compact(cfg.rewardRate * 86400n), unit: "SEND/day", icon: "🌊", tip: "farmConfig.rewardRate × 1 day, shared by all fields" }),
        stat({ label: "A period", value: compact(perPeriod), unit: "SEND", icon: "📅", tip: "farmRewardForDuration" }),
        stat({ label: "Reserve", value: compact(cfg.rewardReserve), unit: "SEND", icon: "🏚️", tip: `SEND set aside for rewards. Funded ${fmt(cfg.totalFunded)}, reclaimed ${fmt(cfg.totalReclaimed)}` }),
      ),
      rows.length ? h("ul.pl-farm-almanac", rows) : null,
      h("small.dim", `${ids.length} of ${n} fields grow on the SEND/ETH LP (farmIdsOfLp); at most ${cfg.maxFarms}. Planting takes at least ${compact(cfg.minStake)} LP; boosts reach ${x(cfg.boostCeilingBps)}.`),
    );
  });
  return station({
    icon: "📖",
    title: "The almanac",
    desc: "The stream and the seasons, as the chain records them. Keepers may bring the books up to date; nothing they do changes anyone's harvest.",
    children: [body],
    actions: [
      verb("Update all fields", "farmUpdateAll(): brings every field's accounting up to now (anyone may)", () => sendAs("FarmFacet", "farmUpdateAll", [], { label: "Update every field" }), { icon: "⚙️", kind: "ghost", fn: "FarmFacet.farmUpdateAll", xp: 10, done: "Fields updated" }),
      verb("Catch up", "farmCatchUp(first field, 256): walks a long-idle field's backlog in steps (anyone may)", async () => sendAs("FarmFacet", "farmCatchUp", [[...(await view("FarmViewFacet", "farmList"))][0]?.id ?? 1n, 256n], { label: "Field catch-up" }), { icon: "🧮", kind: "ghost", fn: "FarmFacet.farmCatchUp", xp: 10, done: "Caught up" }),
      timeVerb(DAY, "+1 day"),
      timeVerb(7 * DAY, "+7 days"),
    ],
  });
}

// --- the barn office: the owner's levers ---------------------------------------------------------------
function office() {
  const fund = amountInput("5000000", "SEND for the period", "SEND to stream over one period (at least 10,000; at most 10 SEND per second)");
  const alloc = amountInput("100", "Allocation points", "A field's share when no gauge vote applies");
  const days = h("select", { "aria-label": "Period length", "data-tip": "farmSetRewardsDuration: 1 to 90 days, changed only between periods" }, [1, 3, 7, 14, 30].map((d) => h("option", { value: String(d), selected: d === 7 }, `${d} day${d > 1 ? "s" : ""}`)));
  const minLp = amountInput("1000", "Smallest stake (LP)", "farmSetMinStake: the least LP one planting takes, 1 to 1,000 (the testnet uses 1)");
  let fid = 1n;
  const fieldSel = h("select", { "aria-label": "Field", "data-tip": "Which field the levers act on" });
  fieldSel.addEventListener("change", () => (fid = BigInt(fieldSel.value || "1")));
  const status = live(async () => {
    const [cfg, list, t] = await Promise.all([view("FarmViewFacet", "farmConfig"), view("FarmViewFacet", "farmList"), now()]);
    if (document.activeElement !== fieldSel) {
      const keep = String(fid);
      clear(fieldSel, list.length ? [...list].map((f) => h("option", { value: String(f.id), selected: String(f.id) === keep }, fieldName(f.id))) : h("option", { value: "1" }, "No fields yet"));
      fid = BigInt(fieldSel.value || "1");
    }
    const nextFund = Number(cfg.lastNotifyTime) + Number(cfg.notifyCooldown);
    return h(
      "div.row",
      h("span.chip", { "data-tip": "farmConfig.totalAllocPoints" }, `${cfg.totalAllocPoints} points across ${cfg.farmCount} fields`),
      nextFund > t ? countdown(nextFund, { prefix: "Next funding in", ready: "Funding open", tip: "A 24-hour cooldown between periods (farmConfig.notifyCooldown)" }) : h("span.chip.green", { "data-tip": "No funding cooldown running" }, "Funding open"),
    );
  });
  return station({
    icon: "🗝️",
    title: "The barn office",
    wide: true,
    desc: "The levers of the farm. Only the diamond's owner may pull them; anyone else is refused by the contract.",
    children: [status, h("div.pl-farm-four", h("label.field", "Field", fieldSel), h("label.field", "Allocation points", alloc), h("label.field", "SEND for the period", fund), h("label.field", "Period length", days)), h("label.field", "Smallest stake (LP)", minLp)],
    actions: [
      verb("Fund a harvest period", "farmNotifyReward(amount, duration): moves SEND from your vault into the reserve and streams it over the set period length (24 h cooldown between fundings). Only the owner may.", async () => {
        const a = readWei(fund, "SEND for the period");
        await ensureSend(a);
        const cfg = await view("FarmViewFacet", "farmConfig");
        return sendAs("FarmAdminFacet", "farmNotifyReward", [a, cfg.rewardsDuration || BigInt(Number(days.value) * DAY)], { label: "Fund a harvest period" });
      }, { icon: "💰", kind: "gold", fn: "FarmAdminFacet.farmNotifyReward", xp: 20, sound: "pour", done: "Harvest period funded", fx: "coins" }),
      verb("Break new ground", "farmAdd(lpId, points): registers the SEND/ETH LP as another field (and Town Hall gauge). Only the owner may.", async () => sendAs("FarmAdminFacet", "farmAdd", [await lpId(), readWei(alloc, "Allocation points") / E18], { label: "Break new ground at The Fields" }), { icon: "⛏️", kind: "ghost", fn: "FarmAdminFacet.farmAdd", xp: 20, sound: "hammer", done: "A new field is broken" }),
      verb("Set allocation", "farmSetAllocation(field, points): its share when no gauge vote applies. Only the owner may.", () => sendAs("FarmAdminFacet", "farmSetAllocation", [fid, readWei(alloc, "Allocation points") / E18]), { icon: "📐", kind: "ghost", fn: "FarmAdminFacet.farmSetAllocation", xp: 10, done: "Allocation set" }),
      verb("Close field", "farmSetActive(field, false): no new planting or gauge votes there. Only the owner may.", () => sendAs("FarmAdminFacet", "farmSetActive", [fid, false]), { icon: "🚧", kind: "ghost", fn: "FarmAdminFacet.farmSetActive", xp: 10, done: "Field closed" }),
      verb("Open field", "farmSetActive(field, true). Only the owner may.", () => sendAs("FarmAdminFacet", "farmSetActive", [fid, true]), { icon: "🚪", kind: "ghost", fn: "FarmAdminFacet.farmSetActive", xp: 10, done: "Field opened" }),
      verb("Set period length", "farmSetRewardsDuration(days): only between periods. Only the owner may.", () => sendAs("FarmAdminFacet", "farmSetRewardsDuration", [BigInt(Number(days.value) * DAY)]), { icon: "📅", kind: "ghost", fn: "FarmAdminFacet.farmSetRewardsDuration", xp: 10, done: "Period length set" }),
      verb("Reclaim", "farmReclaim(): sends the treasury the SEND in the reserve that nobody is owed and the running period will not stream. Only the owner may.", () => sendAs("FarmAdminFacet", "farmReclaim", []), { icon: "🧹", kind: "ghost", fn: "FarmAdminFacet.farmReclaim", xp: 10, done: "Reclaimed" }),
      verb("Set the smallest stake", "farmSetMinStake(lp): the least LP one planting takes, at most the contract's 1,000 (0 restores it). Stakes already planted stay. Only the owner may.", () => sendAs("FarmAdminFacet", "farmSetMinStake", [readWei(minLp, "Smallest stake")]), { icon: "🌱", kind: "ghost", fn: "FarmAdminFacet.farmSetMinStake", xp: 10, done: "Smallest stake set" }),
    ],
  });
}
