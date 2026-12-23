// The Revenue Stream: protocol ETH that flows to veSEND second by second.
// Anyone pours ETH in at the sluice; once a day anyone may open a new period
// that spreads it over the rewards duration; every staking position that
// stepped into the river (was synced) earns its share each second, and its
// holder claims it whenever they like. A position is counted once however it
// moves: what it earned travels with it. Diamond Dave fishes here.
//   The river          the flow, your share of it and your catch counting up; claim
//   Your stretch of bank  each of your positions: its count, when it runs out, sync, claim
//   The sluice gate    the pot, the period, pour ETH in, open the sluice, catch up
//   The riverfolk      the cast step in, sync together, pay in, claim
//   Owner's desk       the length of the next periods
import { C, NET, ethAmount, formatUnits, timeTravel } from "../../chain.js";
import { CAST, me, sendAs, view } from "../../game.js";
import { clear, h } from "../../ui.js";
import { eventOf, isOwner, live, now, refuse } from "../../screens/kit.js";
import { burst, countUp, floatText, flyTo, pulse } from "../../engine/juice.js";
import { countdown, fmtLeft, grid, meter, presets, rewards, say, stat, station, useCss, verb } from "../../engine/ui-game.js";
import { DAY, compact, fmt, goVerb, num, ownerDesk, phoneTidy, rallyVerb, readWei, amountInput, cname, timeVerb, whoName } from "./staking.js";

const DAVE = 4;
const FARMER = 5;
const HOUR = 3600;
const E18 = 10n ** 18n;
const st = { chat: null, dur: 7 * DAY };
/** n game ETH as text for an amount box (0.001 ETH each on the testnet, whose ETH comes from a faucet). */
const ethText = (n) => formatUnits(ethAmount(n), 18).replace(/\.0$/, "");
/** What Farmer Send pays in: 2 ETH; on the testnet a fifth of a game ETH (he keeps his test ETH for gas). */
const FARMER_ETH = () => (NET.testnet ? ethAmount(0.2) : 2n * E18);
const chat = (who, text) => st.chat && clear(st.chat, say(who, text));
const eth = (w, d = 6) => `${(num(w) || 0).toLocaleString("en-US", { maximumFractionDigits: d })} ETH`;
const perDay = (rate) => num(rate * 86400n);
/** Seconds one ripple takes to cross: faster as more ETH flows (still water at 0). */
const speedOf = (ethADay) => (ethADay <= 0 ? 0 : Math.max(0.7, 7 / (1 + Math.log10(1 + ethADay * 10))));
const acct = (addr = me()) => view("StreamViewFacet", "streamAccountOf", [addr]);
/** Positions `addr` may claim for (held on the ledger, or handed to the shrine). */
const positionsOf = async (addr = me()) => [...(await view("StreamViewFacet", "streamPositionsOf", [addr]))];
/** Those of them with ETH waiting, that `addr` is the claimer of. */
async function claimable(addr = me()) {
  const ids = await positionsOf(addr);
  const vs = await Promise.all(ids.map((id) => view("StreamViewFacet", "streamPosition", [id])));
  return vs.filter((v) => v.earned > 0n && v.claimer.toLowerCase() === addr.toLowerCase()).map((v) => v.id);
}

export default {
  hostWho: DAVE,
  host: async () => {
    const a = await acct().catch(() => null);
    if (!a) return "The river runs with the protocol's ETH. Step in with veSEND and it flows to you, second by second.";
    if (a.earned > 0n) return `The river's been kind: ${eth(a.earned, 9)} has drifted your way. Scoop it up.`;
    if (a.livePower > 0n && !a.synced) return "You hold veSEND, but you haven't stepped into the river yet. Sync, and the current starts carrying ETH to you.";
    return a.livePower > 0n ? "You're in the current. Every second, a little ETH floats your way." : "No veSEND, no current. Lock SEND at the Temple and come back to fish.";
  },
  intro: [
    { who: DAVE, text: "The Revenue Stream. ETH poured in at the sluice flows down to everyone holding veSEND, a little every second." },
    { who: DAVE, text: "Your share is your veSEND over everyone's who stepped in. Step in by syncing: the river counts your power one second back, so a lock made this very moment counts for nothing yet." },
    { act: "point", text: "When a lock ends, its share leaves the river by itself; sync again to count what remains. Anyone may sync anyone, and a claim syncs you first. Nothing leaves the river but a holder's own catch." },
  ],

  async ready() {
    const a = await acct().catch(() => null);
    if (!a) return null;
    if (a.earned >= E18 / 1000n) return { count: 1, text: `${eth(a.earned, 4)} has flowed to you at the Revenue Stream: claim it` };
    if (a.livePower > 0n && !a.synced) return { count: 1, text: "Your veSEND isn't counted at the Revenue Stream: sync to start earning" };
    return null;
  },

  play(root) {
    useCss("css/play/staking.css"); // the owner's desk
    useCss("css/play/stream.css");
    st.chat = h("div.pl-stream-chat", { "aria-live": "polite" });
    const catchEl = { el: null, last: 0n };
    root.append(grid(river(catchEl), bank(), sluice(), riverfolk()), ownerDesk(weir()));
    phoneTidy(root);
    let busy = false;
    const iv = setInterval(async () => {
      if (busy || document.hidden || !catchEl.el?.isConnected) return;
      busy = true;
      try {
        const v = await view("StreamViewFacet", "streamEarned", [me()]);
        if (v !== catchEl.last) {
          countUp(catchEl.el, num(catchEl.last), num(v), { ms: 1800, format: (n) => n.toLocaleString("en-US", { minimumFractionDigits: 6, maximumFractionDigits: 6 }) });
          catchEl.last = v;
        }
      } catch {
        // read again next tick
      } finally {
        busy = false;
      }
    }, 2000);
    return () => clearInterval(iv);
  },
};

function claimVerb({ big = false } = {}) {
  return verb(big ? "Scoop up your catch" : "Claim", "streamClaim(your positions): syncs each of your positions with ETH waiting (what it earned under its old count is kept), then pays you all of it, in ledger ETH", async () => {
    const ids = await claimable();
    if (!ids.length) throw refuse("Nothing has flowed to your positions yet.");
    return sendAs("StreamFacet", "streamClaim", [ids], { label: "Claim from the Revenue Stream" });
  }, {
    icon: "🎣",
    big,
    kind: big ? "primary" : "gold",
    fn: "StreamFacet.streamClaim",
    xp: 30,
    quest: "claim",
    sound: "cashout",
    done: "Catch scooped up",
    after: (r, b) => {
      const e = eventOf(r, "StreamClaimed");
      burst(b, { kind: "coins", count: 24 });
      if (!e) return;
      const tally = document.querySelector(".pl-stream-tally b");
      if (tally) countUp(tally, 0, num(e.amount), { ms: 1400, format: (n) => n.toLocaleString("en-US", { minimumFractionDigits: 6, maximumFractionDigits: 6 }) });
      floatText(b, `+${eth(e.amount, 6)}`, { kind: "gain", big: true });
      chat(DAVE, `${eth(e.amount, 6)} out of the river and into your ledger. It keeps flowing while your locks run.`);
    },
  });
}
function syncVerb(addr = me(), { big = false, label } = {}) {
  const mine = addr.toLowerCase() === me().toLowerCase();
  return verb(label ?? (big ? "Step into the river" : mine ? "Sync my positions" : `Sync ${whoName(addr)}`), `streamSyncMany(${mine ? "your" : `${whoName(addr)}'s`} positions): keeps what each earned under its old count, then counts its veSEND weight (amount x boost while its lock runs; a position opened this very second counts from the next one) until its lock ends. Anyone may sync any position.`, async () => {
    const ids = await positionsOf(addr);
    if (!ids.length) throw refuse(mine ? "You hold no staking position to count." : `${whoName(addr)} holds no staking position.`);
    return ids.length === 1
      ? sendAs("StreamFacet", "streamSync", [ids[0]], { label: `Sync position #${ids[0]} at the Revenue Stream` })
      : sendAs("StreamFacet", "streamSyncMany", [ids.slice(0, 100)], { label: mine ? "Step into the Revenue Stream" : `Sync ${whoName(addr)} at the Revenue Stream` });
  }, {
    icon: "🌊",
    big,
    kind: big ? "primary" : "ghost",
    fn: ["StreamFacet.streamSync", "StreamFacet.streamSyncMany"],
    xp: 15,
    sound: "pour",
    done: "In the current",
    after: (r, b) => {
      const es = (r?.logs ?? []).filter((l) => l.name === "StreamSynced").map((l) => l.args);
      if (!es.length) return;
      const counted = es.reduce((n, e) => n + e.newWeight, 0n);
      floatText(b, counted > 0n ? `${compact(counted)} veSEND counted` : "Nothing to count yet", { kind: counted > 0n ? "gain" : "info" });
      if (mine) chat(DAVE, counted > 0n ? "Feel the current? From this second on, the river carries ETH to your positions." : "A position opened this very second counts from the next one. Sync again in a moment.");
    },
  });
}

// --- the river ------------------------------------------------------------------------------------------------
function river(catchEl) {
  const scene = live(async () => {
    const [s, a, t] = await Promise.all([view("StreamViewFacet", "streamStats"), acct(), now()]);
    const running = Number(s.periodFinish) > t && s.rewardRate > 0n;
    const flow = running ? perDay(s.rewardRate) : 0;
    const speed = speedOf(flow);
    const count = h("b", num(a.earned).toLocaleString("en-US", { minimumFractionDigits: 6, maximumFractionDigits: 6 }));
    catchEl.el = count;
    catchEl.last = a.earned;
    const share = s.totalCounted > 0n ? (100 * num(a.counted)) / num(s.totalCounted) : 0;
    return h(
      "div.pl-stream-scene",
      h(
        "div.pl-stream-riverwrap",
        h(
          `div.pl-stream-river${running ? ".is-flowing" : ".is-still"}`,
          { style: { "--speed": speed ? `${speed}s` : "0s" }, role: "img", "aria-label": running ? `The river flows at ${flow.toFixed(4)} ETH a day` : "Still water: no period is running" },
          h("i.pl-stream-water", { "aria-hidden": "true" }),
          h("i.pl-stream-ripples", { "aria-hidden": "true" }),
          h("span.pl-stream-boat", { "aria-hidden": "true", style: { "--share": String(Math.min(100, share)) } }, a.counted > 0n ? "🛶" : "🪵"),
        ),
        h("small.pl-stream-gauge", running ? `🌊 ${flow.toLocaleString("en-US", { maximumFractionDigits: 4 })} ETH a day` : "🪨 Still water"),
      ),
      h(
        "div.stack",
        h("div.pl-stream-tally", { "data-tip": "streamEarned: the ETH that has flowed to you and waits to be claimed (counted up live)" }, h("small.pl-stream-k", "Your catch"), count, h("small", "ETH")),
        h(
          "div.pl-stream-stats",
          stat({ label: "Flowing to you", value: a.flowPerSecond > 0n ? `${(num(a.flowPerSecond) * HOUR).toLocaleString("en-US", { maximumFractionDigits: 6 })}` : "0", unit: "ETH/h", icon: "💧", kind: "ice", tip: "streamAccountOf: the river's rate × your counted veSEND over everyone's, per hour" }),
          stat({ label: "Your share", value: `${share.toLocaleString("en-US", { maximumFractionDigits: 2 })}%`, icon: "🥧", kind: "gold", tip: "Your counted veSEND over all the veSEND counted in the river" }),
          stat({ label: "Period ends", value: running ? new Date(Number(s.periodFinish) * 1000).toLocaleDateString("en-US", { day: "numeric", month: "short" }) : "—", icon: "⏳", tip: running ? "When this period's ETH has all flowed" : "No period running: pour ETH in and open the sluice" }),
        ),
      ),
    );
  });
  const bar = live(async () => {
    const [s, a, t, cfg] = await Promise.all([view("StreamViewFacet", "streamStats"), acct(), now(), view("StreamViewFacet", "streamConfig")]);
    const running = Number(s.periodFinish) > t && s.rewardRate > 0n;
    const canNotify = s.unscheduled >= cfg.minNotifyAmount && (s.lastNotify === 0n || Number(s.nextNotifyAt) <= t);
    let main;
    if (a.earned > 0n) main = claimVerb({ big: true });
    else if (a.livePower > 0n && !a.synced) main = syncVerb(me(), { big: true });
    else if (a.livePower === 0n) main = goVerb("Lock SEND at the Temple →", "Walks to the Staking Temple: veSEND (a lock there, stakeLock) is what the river pays out to", "staking");
    else if (!running && canNotify) main = notifyVerb({ big: true });
    else if (!running) main = fundVerb(NET.testnet ? ethAmount(1) : E18, { big: true, label: `Pour ${eth(NET.testnet ? ethAmount(1) : E18, 4)} in at the sluice` });
    else if (NET.testnet) main = syncVerb(me(), { big: true, label: "Re-count my positions" }); // the river pays by the second: nothing to skip to
    else main = verb("Let an hour flow", "Time machine: moves your private chain's clock forward an hour (one empty block) while the river runs", () => timeTravel(HOUR), { icon: "⏩", big: true, kind: "primary", sound: "time", xp: 5, quest: "time", done: "An hour flows by", local: true });
    if (main?.dataset) main.dataset.step = [main.dataset.step, "fr-stream"].filter(Boolean).join(" "); // the story's "Go" lands on the main button
    const fresh = NET.testnet && !running && !canNotify ? h("div.stack", meter({ label: "Fresh at the sluice", value: num(s.unscheduled), max: num(cfg.minNotifyAmount), kind: "ice", icon: "🚰", text: `${eth(s.unscheduled, 4)} of ${eth(cfg.minNotifyAmount, 0)}`, tip: "streamConfig.minNotifyAmount: a new period needs 1 ETH fresh (a constant), so on the testnet everyone's pours add up to it" }), s.lastNotify > 0n && Number(s.nextNotifyAt) > t ? countdown(Number(s.nextNotifyAt), { prefix: "The sluice may open again in", ready: "The sluice may open", tip: "At most one new period a day" }) : null) : null;
    if (fresh) return h("div.stack", fresh, h("div.station-actions", main));
    return h("div.station-actions", main);
  });
  return station({
    icon: "🏞️",
    title: "The river",
    desc: "ETH poured in at the sluice flows down to every holder who stepped in with veSEND, a share every second. Your catch counts up as it arrives.",
    wide: true,
    glow: true,
    children: [scene, st.chat, bar],
  });
}

function notifyVerb({ big = false } = {}) {
  return verb(big ? "Open the sluice" : "Open a new period", "streamNotify: everything the river holds beyond what already flowed or was promised (the fresh ETH, at least 1 ETH) joins the rest of the running period and is spread evenly over a full rewards duration from now. At most once a day; anyone may.", async () => {
    // the contract's own refusals name raw wei: say it in ETH first
    const [s, cfg, t] = await Promise.all([view("StreamViewFacet", "streamStats"), view("StreamViewFacet", "streamConfig"), now()]);
    if (s.lastNotify > 0n && Number(s.nextNotifyAt) > t) throw refuse(`The sluice opens at most once a day: again in ${fmtLeft(Number(s.nextNotifyAt) - t)}.`);
    if (s.unscheduled < cfg.minNotifyAmount) throw refuse(`A new period needs ${eth(cfg.minNotifyAmount, 0)} fresh at the sluice, and ${eth(s.unscheduled, 4)} waits there so far: pour ETH in first.`);
    return sendAs("StreamFacet", "streamNotify", [], { label: "Open the sluice of the Revenue Stream" });
  }, {
    icon: "🚰",
    big,
    kind: big ? "primary" : "gold",
    fn: "StreamFacet.streamNotify",
    xp: 20,
    sound: "pour",
    done: "The sluice is open",
    after: (r, b) => {
      const e = eventOf(r, "StreamNotified");
      pulse(document.querySelector(".pl-stream-river") ?? b);
      if (e) floatText(b, `${perDay(e.rewardRate).toLocaleString("en-US", { maximumFractionDigits: 4 })} ETH a day`, { kind: "gain", big: true });
      chat(DAVE, "There she goes. The water's moving: everyone in the current gets their share each second.");
    },
  });
}
function fundVerb(amount, { big = false, label, input = null } = {}) {
  return verb(label ?? "Pour ETH in", "streamFund(amount): sends that much ETH from your wallet with the call; it waits at the sluice and flows from the next period on. Anyone may.", () => {
    const a = input ? readWei(input, "ETH to pour in") : amount;
    return sendAs("StreamFacet", "streamFund", [a], { value: a, label: "Pour ETH into the Revenue Stream" });
  }, { icon: "🫗", big, kind: big ? "primary" : "gold", fn: "StreamFacet.streamFund", xp: 15, sound: "pour", done: "ETH at the sluice", after: (r, b) => flyTo(b, document.querySelector(".pl-stream-river") ?? b, { icon: "💧", count: 8 }) });
}

// --- your stretch of bank -------------------------------------------------------------------------------------
function bank() {
  const body = live(async () => {
    const [a, synced, p, ids, t] = await Promise.all([acct(), view("StreamViewFacet", "streamIsSynced", [me()]), view("StreamViewFacet", "streamPowerOf", [me()]), positionsOf(), now()]);
    const vs = await Promise.all(ids.slice(0, 8).map((id) => view("StreamViewFacet", "streamPosition", [id])));
    return h(
      "div.stack",
      h(
        "div.pl-stream-stats",
        stat({ label: "Counted", value: compact(a.counted), unit: "veSEND", icon: "🛶", kind: "gold", tip: "streamAccountOf: the weight the river counts for your positions now" }),
        stat({ label: "Live", value: compact(p.power), unit: "veSEND", icon: "🗳️", kind: "ice", tip: "streamPowerOf: what syncing your positions would count now (amount x boost while each lock runs)" }),
      ),
      rewards([
        synced ? { icon: "✅", text: "Synced: every count is current", kind: "green" } : { icon: "⚠️", text: p.power > 0n ? "Not synced: sync to count your veSEND" : "Nothing to count", kind: p.power > 0n ? "red" : "" },
        { icon: "📜", text: `${a.positions} position${a.positions === 1n ? "" : "s"}` },
      ]),
      vs.length
        ? h(
            "div.pl-stream-folk",
            vs.map((v) =>
              h(
                `div.pl-stream-person${v.weight > 0n ? ".on" : ""}`,
                { "data-tip": `streamPosition #${v.id}: ${fmt(v.weight)} counted, ${fmt(v.liveWeight)} live, ${eth(v.earned, 6)} waiting${v.claimer.toLowerCase() !== v.owner.toLowerCase() ? " (resting in the Compounding Shrine)" : ""}` },
                h("span", { "aria-hidden": "true" }, v.claimer.toLowerCase() !== v.owner.toLowerCase() ? "🔆" : "🔒"),
                h("b", `#${v.id}`),
                h("small.mute", v.weight > 0n ? `${compact(v.weight)} counted · ${eth(v.earned, 5)}` : v.liveWeight > 0n ? "not counted yet" : "nothing to count"),
                v.synced
                  ? Number(v.until) > t
                    ? countdown(Number(v.until), { prefix: "ends", ready: "ended", tip: "Its lock ends then: its count leaves the river by itself" })
                    : h("span.chip", "—")
                  : verb(`Sync #${v.id}`, `streamSync(${v.id}): counts this position as it stands now. Anyone may sync any position.`, () => sendAs("StreamFacet", "streamSync", [v.id], { label: `Sync position #${v.id} at the Revenue Stream` }), { icon: "🌊", kind: "ghost", fn: "StreamFacet.streamSync", xp: 5, done: "Counted" }),
              ),
            ),
          )
        : h("p.dim", "You hold no staking position yet."),
    );
  });
  const bar = live(async () => {
    const a = await acct();
    return h("div.station-actions", syncVerb(me()), a.earned > 0n ? claimVerb() : null);
  });
  return station({
    icon: "🎣",
    title: "Your stretch of bank",
    desc: "The river counts each of your staking positions when it is synced, and pays it a share of the flow until its lock ends. What a position earned travels with it: sync after a top-up or an extension to count it in full.",
    children: [body, bar],
  });
}

// --- the sluice gate ------------------------------------------------------------------------------------------
function sluice() {
  const amount = amountInput(NET.testnet ? ethText(1) : "1", "ETH to pour in", "ETH to pour in at the sluice, sent from your wallet with the call");
  const body = live(async () => {
    const [s, cfg, rpt, t] = await Promise.all([view("StreamViewFacet", "streamStats"), view("StreamViewFacet", "streamConfig"), view("StreamViewFacet", "streamRewardPerToken"), now()]);
    const running = Number(s.periodFinish) > t && s.rewardRate > 0n;
    return h(
      "div.stack",
      h(
        "div.pl-stream-gate",
        h("div.pl-stream-tank", { role: "img", "aria-label": `Waiting at the sluice: ${eth(s.unscheduled, 4)}`, "data-tip": "ETH beyond what already flowed or was promised: the next period spreads it" }, h("i", { style: { height: `${Math.min(100, 6 + (num(s.unscheduled) / num(cfg.minNotifyAmount)) * 60)}%` } }), h("b", eth(s.unscheduled, 3))),
        h(
          "div.stack",
          rewards([
            { icon: "🌊", text: running ? `${perDay(s.rewardRate).toLocaleString("en-US", { maximumFractionDigits: 4 })} ETH a day` : "still water", kind: running ? "green" : "" },
            { icon: "🪣", text: `${eth(s.pot, 4)} still to flow`, kind: "ice" },
            { icon: "🧺", text: `${eth(s.reserved, 4)} flowed, unclaimed` },
          ]),
          h("div.row", running ? countdown(Number(s.periodFinish), { prefix: "Period ends in", ready: "Period over", tip: "When this period's ETH has all flowed" }) : null, s.lastNotify > 0n && Number(s.nextNotifyAt) > t ? countdown(Number(s.nextNotifyAt), { prefix: "Sluice opens again in", ready: "The sluice may open", tip: "A new period starts at most once a day" }) : s.unscheduled >= cfg.minNotifyAmount ? h("span.chip.is-ready", { "data-tip": "Anyone may open a new period with at least 1 ETH fresh" }, "🚰 The sluice may open") : h("span.chip", { "data-tip": "streamConfig.minNotifyAmount: a new period needs that much fresh ETH at the sluice (a constant)" }, `🚰 Opens with ${eth(cfg.minNotifyAmount, 0)} fresh (${eth(s.unscheduled, 4)} so far)`)),
        ),
      ),
      h("small.mute", { "data-tip": "streamStats / streamConfig / streamRewardPerToken" }, `Periods last ${Math.round(Number(s.rewardsDuration) / DAY)} days; a new one needs at least ${eth(cfg.minNotifyAmount, 2)} fresh and a day since the last. ${compact(s.totalCounted)} veSEND is counted in the river (${eth(s.totalRecycled, 4)} came back from closed positions); ${eth(s.totalFunded, 4)} poured in, ${eth(s.totalStreamed, 4)} flowed and ${eth(s.totalClaimed, 4)} claimed so far. Per veSEND so far: ${num(rpt).toPrecision(4)} ETH.`),
    );
  });
  const bar = live(async () => h("div.station-actions", fundVerb(0n, { input: amount }), notifyVerb(), verb("Catch the river up", "streamCatchUp(128): walks up to 128 lock ends of a long backlog, so the next sync or claim fits in a block. Anyone may; nothing depends on it.", () => sendAs("StreamFacet", "streamCatchUp", [128n], { label: "Catch the Revenue Stream up" }), { icon: "🧮", kind: "ghost", fn: "StreamFacet.streamCatchUp", xp: 5, done: "River caught up" }), timeVerb(DAY, "Wait a day", undefined, { local: true })));
  return station({
    icon: "🚰",
    title: "The sluice gate",
    desc: "Revenue waits here until someone opens the sluice: then it flows evenly over the period. Opening it at most once a day, with at least 1 ETH fresh, keeps anyone from re-stretching a running period cheaply.",
    children: [body, h("label.field", "ETH to pour in", amount), presets(amount, [1, 2, 10].map((n) => (NET.testnet ? [ethText(n), ethText(n)] : [String(n), String(n)]))), bar],
  });
}

// --- the riverfolk: the cast ----------------------------------------------------------------------------------
function riverfolk() {
  const list = live(async () => {
    const rows = await Promise.all(CAST.map(async (c, i) => [i, await acct(C.accounts[i]), await view("StreamViewFacet", "streamIsSynced", [C.accounts[i]])]));
    return h(
      "div.pl-stream-folk",
      rows.map(([i, a, ok]) => h(`div.pl-stream-person${a.counted > 0n ? ".on" : ""}`, { "data-tip": `streamAccountOf / streamIsSynced: ${fmt(a.counted)} veSEND counted over ${a.positions} position(s), ${fmt(a.livePower)} live, ${eth(a.earned, 6)} waiting` }, h("span", { "aria-hidden": "true" }, CAST[i].emoji), h("b", CAST[i].name()), h("small.mute", a.counted > 0n ? `${compact(a.counted)} counted · ${eth(a.earned, 5)}` : a.livePower > 0n ? "on the bank" : "no veSEND"), ok ? null : h("span.chip", { "data-tip": "A count differs from its position's live veSEND" }, "⚠️"))),
    );
  });
  const bar = live(async () => {
    const dave = await acct(C.accounts[DAVE]);
    return h(
      "div.station-actions",
      rallyVerb("Their veSEND counts at the river from the next second on, once they are synced."),
      verb("Sync everyone", "streamSyncMany: re-counts every staking position the cast holds in one call (up to 100 at once). Anyone may sync any position.", async () => {
        const all = (await Promise.all(CAST.map((_, i) => positionsOf(C.accounts[i])))).flat();
        if (!all.length) throw refuse("Nobody holds a staking position yet: rally the cast first.");
        return sendAs("StreamFacet", "streamSyncMany", [all.slice(0, 100)], { label: "Sync the whole cast at the Revenue Stream" });
      }, { icon: "🌊", kind: "ghost", fn: "StreamFacet.streamSyncMany", xp: 15, sound: "pour", done: "Everyone is in the current", after: () => chat(DAVE, "In you all go. Everyone counted, everyone paid by the second.") }),
      verb("Farmer pays revenue in", `Farmer Send calls streamFund with ${eth(FARMER_ETH(), 4)} from his own wallet: the stand's takings for the veSEND holders`, () => sendAs("StreamFacet", "streamFund", [FARMER_ETH()], { from: C.accounts[FARMER], value: FARMER_ETH(), label: `${cname(FARMER)} pays revenue into the stream` }), { icon: "🧑‍🌾", kind: "ghost", fn: "StreamFacet.streamFund", xp: 10, sound: "pour", done: "The Farmer paid in", after: () => chat(FARMER, `A good week at the stand. ${eth(FARMER_ETH(), 4)} for the river.`) }),
      dave.earned > 0n ? verb("Dave claims", "Diamond Dave calls streamClaim for his positions with ETH waiting", async () => sendAs("StreamFacet", "streamClaim", [await claimable(C.accounts[DAVE])], { from: C.accounts[DAVE], label: `${cname(DAVE)} claims from the stream` }), { icon: "💎", kind: "ghost", fn: "StreamFacet.streamClaim", xp: 10, sound: "cashout", done: "Dave scooped his catch", after: () => chat(DAVE, "Straight back into a four-year lock, naturally.") }) : null,
    );
  });
  return station({
    icon: "👥",
    title: "The riverfolk",
    desc: "The cast fish the same river. Every synced position shares the flow; a position nobody synced earns nothing until someone does.",
    children: [list, bar],
  });
}

// --- the weir keeper (owner) ------------------------------------------------------------------------------------
function weir() {
  const row = h("div.row");
  const DURS = [1, 7, 30, 90];
  const draw = () => clear(row, DURS.map((d) => h("button.chip.btnlike", { type: "button", "aria-pressed": String(st.dur === d * DAY), "data-tip": `Next periods last ${d} day${d > 1 ? "s" : ""}`, onclick: () => ((st.dur = d * DAY), draw()) }, `${d} day${d > 1 ? "s" : ""}`)));
  draw();
  const info = live(async () => {
    const [s, cfg] = await Promise.all([view("StreamViewFacet", "streamStats"), view("StreamViewFacet", "streamConfig")]);
    return h("small.mute", { "data-tip": "streamConfig" }, `Periods last ${Math.round(Number(s.rewardsDuration) / DAY)} days now (${Math.round(Number(cfg.minDuration) / DAY)} to ${Math.round(Number(cfg.maxDuration) / DAY)} allowed; it changes only between periods). Syncs and claims take at most ${cfg.maxBatch} positions at once. Escrow: ${whoName(cfg.escrow)}. There is no owner exit: only holders' claims take ETH out.`);
  });
  return station({
    icon: "🪵",
    title: "The weir keeper",
    desc: "The diamond's owner sets how long the next periods run. Nothing else: the river's ETH belongs to the holders.",
    tags: [{ text: "👑 Owner only", kind: "gold", tip: "Anyone else is refused (NotContractOwner)" }],
    children: [info, row],
    actions: [verb("Set the period length", "streamSetDuration(seconds): 1 to 90 days, only while no period runs. Only the diamond's owner may.", async () => {
      const [s, t] = await Promise.all([view("StreamViewFacet", "streamStats"), now()]);
      if (isOwner() && Number(s.periodFinish) > t) throw refuse(`The length changes only between periods: this one runs ${fmtLeft(Number(s.periodFinish) - t)} more.`);
      return sendAs("StreamFacet", "streamSetDuration", [BigInt(st.dur)], { label: "Set the stream's period length" });
    }, { icon: "📏", kind: "ghost", fn: "StreamFacet.streamSetDuration", xp: 10, done: "Period length set" })],
  });
}
