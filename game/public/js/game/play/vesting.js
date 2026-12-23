// The Vesting Orchard: SEND planted for someone that ripens over time. Every
// schedule is a tree: nothing can be picked before its cliff, then the fruit
// ripens steadily until the end. Whoever planted it can never dig it back up.
// Farmer Send keeps the orchard.
//   The nursery          pick who it is for, how much, a cliff and a length, and plant: vestingCreate
//   Your trees           every schedule paying you, ripening, with its cliff countdown: pick, harvest, hand on
//   Trees you planted    the schedules you made for others (anyone may shake a tree; the fruit falls to its owner)
//   The orchard hands    the cast plants and harvests too, and Rugger learns there is no taking a tree back
//   👑 Owner's desk      limits on length and trees per person, the planting fee, strays
import { C, NET, TOKEN, fmtAmount, parseUnits, timeTravel } from "../../chain.js";
import { CAST, me, sendAs, view } from "../../game.js";
import { P } from "../../state.js";
import { clear, h } from "../../ui.js";
import { eventOf, fmtEth, fmtSend, live, refuse } from "../../screens/kit.js";
import { ensureEth, ensureSend, isMe, now, num, who } from "../../screens/farms/common.js";
import { burst, floatText, flyTo, reveal, shake } from "../../engine/juice.js";
import { castPicker, countdown, fmtLeft, grid, meter, presets, rewards, say, stat, station, useCss, verb } from "../../engine/ui-game.js";

const FARMER = 5;
const DAVE = 4;
const PAPER = 3;
const RUGGER = 2;
const SENDY = 1;
const DAY = 86400;
const YEAR = 365 * DAY;
const E18 = 10n ** 18n;
const LENGTHS = [[DAY, "1 day"], [7 * DAY, "7 days"], [30 * DAY, "30 days"], [90 * DAY, "90 days"], [YEAR, "1 year"], [4 * YEAR, "4 years"]];
const CLIFFS = [[0, "No cliff"], [DAY, "1 day"], [3 * DAY, "3 days"], [7 * DAY, "7 days"], [30 * DAY, "30 days"]];
const STARTS = [[0, "Now"], [-7 * DAY, "7 days ago"], [2 * DAY, "In 2 days"]];
const st = { to: null, dur: null, cliff: null, start: 0, give: SENDY, chat: null };
/** SEND the cast puts into a tree: their testnet wallets hold 20,000,000, so the testnet gets a tenth or less. */
const castSend = (local, testnet) => (NET.testnet ? testnet : local) * E18;
const meIdx = () => P.player ?? 0;
const nm = (i) => `${CAST[i].emoji} ${CAST[i].name()}`;
const chat = (i, text) => st.chat && clear(st.chat, say(i, text));
const lenText = (s) => (s >= YEAR ? `${(s / YEAR).toLocaleString("en-US", { maximumFractionDigits: 1 })} yr` : s >= DAY ? `${Math.round(s / DAY)} d` : fmtLeft(s));
/** countdown() for a time still ahead; a plain chip once it has passed (a redraw never re-rings it). */
const clock = (ts, t, o) => (Number(ts) > t ? countdown(Number(ts), o) : h("span.countdown.chip.is-ready", o.tip ? { "data-tip": o.tip } : {}, o.ready));
const fold = (title, sub, tip, ...stations) => h("details.pl-vesting-fold", h("summary", { "data-tip": tip }, title, h("small", sub)), grid(...stations));
/** 4.29M style, for meters. */
const compact = (wei) => {
  const n = num(wei);
  return n.toLocaleString("en-US", { notation: n >= 1e5 ? "compact" : "standard", maximumFractionDigits: n >= 1e5 ? 2 : 0 });
};
const frac = (a, b) => (BigInt(b) > 0n ? Number((BigInt(a) * 10000n) / BigInt(b)) / 10000 : 0);
const wei = (input, what) => {
  try {
    const v = parseUnits(String(input.value || "0").trim(), 18);
    if (v <= 0n) throw 0;
    return v;
  } catch {
    throw refuse(`${what}: "${input.value}" is not an amount above 0`);
  }
};
const chips = (list, cur, pick, tip) =>
  h(
    "div.row.pl-vesting-chips",
    list.map(([v, label]) => h("button.chip.btnlike", { type: "button", "aria-pressed": String(v === cur), "data-tip": tip(label), onclick: () => pick(v) }, label)),
  );

/** The tree for a schedule: a seed before its start, a sprout before the cliff, then a tree that fills out and bears fruit. */
function treeArt(v, t) {
  const vested = frac(v.vested, v.amount);
  const picked = frac(v.released, v.amount);
  const ripe = frac(v.releasable, v.amount);
  const stage = v.finished ? "🪵" : t < Number(v.start) ? "🌰" : !v.cliffReached ? "🌱" : vested < 0.5 ? "🌿" : "🌳";
  const fruit = v.finished ? 0 : Math.min(8, Math.ceil(ripe * 8));
  return h(
    `div.pl-vesting-tree${v.finished ? ".is-done" : ""}${fruit ? ".is-ripe" : ""}`,
    { style: { "--grow": String(0.45 + 0.55 * Math.max(vested, v.cliffReached ? 0.15 : 0)) }, role: "img", "aria-label": `${Math.round(vested * 100)}% vested, ${Math.round(picked * 100)}% picked` },
    h("span.pl-vesting-trunk", { "aria-hidden": "true" }, stage),
    h("span.pl-vesting-fruit", { "aria-hidden": "true" }, Array.from({ length: fruit }, (_, k) => h("i", { style: { "--k": String(k) } }, "🍎"))),
    h("span.pl-vesting-basket", { "aria-hidden": "true" }, picked > 0 ? "🧺" : ""),
  );
}

export default {
  hostWho: FARMER,
  host: () => "Every tree here is a promise of SEND. Plant one for a friend, a teammate or yourself: it ripens on its own, and nobody, not even whoever planted it, can dig it back up.",
  intro: [
    { who: FARMER, text: "Welcome to the Vesting Orchard. Plant SEND for someone and it grows into a tree that ripens over time." },
    { who: FARMER, text: "A tree can have a cliff: nothing can be picked before it. From the cliff on, the fruit that grew since planting is ripe at once, and the rest ripens steadily until the end." },
    { who: FARMER, text: "Anyone may shake a tree, but the fruit only ever falls to its owner. And once planted, a tree stays planted: there is no taking it back." },
  ],

  async ready() {
    const trees = await view("VestingViewFacet", "vestingScheduleDetailsOf", [me()]);
    const ripe = trees.filter((v) => v.releasable > 0n);
    if (!ripe.length) return null;
    const total = ripe.reduce((a, v) => a + v.releasable, 0n);
    return { count: ripe.length, text: `${ripe.length} tree${ripe.length === 1 ? " is" : "s are"} ripe in the Vesting Orchard: pick ${fmtSend(total, 0)}` };
  },

  play(root) {
    useCss("css/play/vesting.css");
    st.chat = h("div.pl-vesting-chat", { "aria-live": "polite" });
    if (st.to === null) st.to = meIdx();
    // the testnet runs on real time: a new tree starts at the contract's shortest length (1 day) with no cliff, so it ripens by the minute
    if (st.dur === null) [st.dur, st.cliff] = NET.testnet ? [DAY, 0] : [7 * DAY, DAY];
    root.append(grid(nursery(), yourTrees(), planted(), hands(), fold("👑 Owner's desk", "tree limits, planting fee, strays", "Settings only the diamond's owner can change; anyone else is refused", desk())));
  },
};

// --- the nursery: plant a tree -----------------------------------------------------------------
function nursery() {
  const amount = h("input", { type: "number", min: 0, step: "any", value: NET.testnet ? "1000000" : "10000000", "aria-label": "SEND to plant", "data-tip": "How much of your ledger SEND goes into the tree (at least 100,000)" });
  const picker = castPicker({ value: st.to, onPick: (i) => ((st.to = i), preview.redraw()), label: "Who the tree is for" });
  const opts = h("div.stack");
  const drawOpts = () =>
    clear(
      opts,
      h("small.mute", "All of it unlocks over"),
      chips(LENGTHS, st.dur, (v) => ((st.dur = v), (st.cliff = Math.min(st.cliff, v)), drawOpts(), preview.redraw()), (l) => `The tree is fully ripe ${l} after it starts`),
      h("div.stack", { "data-more": "" }, h("small.mute", "Cliff (nothing before it)"),
        chips(CLIFFS.filter(([v]) => v <= st.dur), st.cliff, (v) => ((st.cliff = v), drawOpts(), preview.redraw()), (l) => (l === "No cliff" ? "Fruit can be picked as soon as it ripens" : `Nothing can be picked for the first ${l}`))),
      h("div.stack", { "data-more": "" }, h("small.mute", "Starts"),
        chips(STARTS, st.start, (v) => ((st.start = v), drawOpts(), preview.redraw()), (l) => (l === "Now" ? "The tree starts growing now" : l.endsWith("ago") ? "Back-dated (at most 30 days): part of it is ripe at once" : "The tree starts growing later (at most a year ahead)"))),
    );
  drawOpts();
  const preview = live(async () => {
    const [cfg, t] = await Promise.all([view("VestingViewFacet", "vestingConfig"), now()]);
    let a = 0n;
    try {
      a = wei(amount, "SEND");
    } catch {}
    // what grew from the start until the cliff (or until now, for a back-dated tree) is ripe at once
    const ripeAtCliff = a ? (a * BigInt(Math.min(st.dur, Math.max(st.cliff, -st.start)))) / BigInt(st.dur) : 0n;
    return h(
      "div.pl-vesting-preview",
      stat({ label: "For", value: nm(st.to), icon: "🎁", tip: "The beneficiary: every fruit falls to them (vestingCreate's beneficiary)" }),
      stat({ label: st.cliff ? "Ripe at the cliff" : "Ripe at once", value: a ? fmtAmount(ripeAtCliff, 18, 0) : "—", unit: "SEND", icon: "🍎", kind: "gold", tip: "What grew from the start to the cliff falls ripe all at once when the cliff passes" }),
      stat({ label: "Cliff", value: st.cliff ? lenText(st.cliff) : "none", icon: "⛰️", kind: "ice", tip: "Nothing can be picked before the cliff" }),
      stat({ label: "Fully ripe after", value: lenText(st.dur), icon: "🌳", kind: "green", tip: `Everything is ripe at the end. Lengths run ${lenText(Number(cfg.minDuration))} to ${lenText(Number(cfg.maxDuration))} (vestingConfig)` }),
      cfg.createFee ? stat({ label: "Planting fee", value: fmtEth(cfg.createFee, 4), icon: "🧾", kind: "red", tip: "The owner's flat fee per tree, paid from your ledger ETH to the treasury" }) : null,
    );
  });
  const plant = verb(
    "Give the SEND",
    "vestingCreate: moves that much of your ledger SEND into the orchard's escrow as a new schedule for the one picked (topped up from your wallet if short). It ripens on its own; nobody can take it back.",
    async () => {
      const a = wei(amount, "SEND to plant");
      const cfg = await view("VestingViewFacet", "vestingConfig");
      if (a < cfg.minAmount) throw refuse(`A tree needs at least ${fmtSend(cfg.minAmount, 0)}.`);
      if (st.cliff > st.dur) throw refuse("The cliff can't be longer than the tree's whole length.");
      await ensureSend(a);
      if (cfg.createFee) await ensureEth(cfg.createFee);
      const t = await now();
      return sendAs("VestingFacet", "vestingCreate", [C.accounts[st.to], a, BigInt(t + st.start), BigInt(st.cliff), BigInt(st.dur)], { label: `Plant a tree for ${CAST[st.to].name()}` });
    },
    {
      icon: "🌱", big: true, fn: "VestingFacet.vestingCreate", xp: 40, sound: "powerup", done: "A tree is planted",
      after: (r, b) => {
        const e = eventOf(r, "VestingCreated");
        const bed = document.querySelector(".pl-vesting-bed");
        flyTo(b, bed ?? b, { icon: "🪙", count: 8 });
        burst(bed ?? b, { kind: "sparks", count: 26 });
        if (e) floatText(b, `Tree #${e.id} for ${who(e.beneficiary)}`, { kind: "gain" });
        chat(FARMER, isMe(e?.beneficiary ?? "") ? "Planted for yourself? Smart. Patience is the best fertiliser." : "A fine gift. They can watch it ripen from the day it's planted.");
      },
    },
  );
  return station({
    icon: "🌱",
    title: "The nursery",
    desc: "Pick who the tree is for, how much SEND goes in, how long it takes to ripen and whether it has a cliff. Then plant it: the SEND waits in the orchard until it ripens.",
    wide: true,
    glow: true,
    children: [
      h("div.pl-vesting-bed", { "aria-hidden": "true" }, h("span", "🌱"), h("span", "🌿"), h("span", "🌳"), h("span", "🍎")),
      h("div.pl-vesting-plan", h("div.stack", h("small.mute", "For"), picker, h("label.field", "SEND to give", amount), presets(amount, [["100,000", "100000"], ["1M", "1000000"], ["10M", "10000000"], ["50M", "50000000"]])), opts),
      preview,
      st.chat,
      h("div.station-actions", plant),
    ],
  });
}

// --- your trees: ripen, pick, hand on -----------------------------------------------------------
function yourTrees() {
  const handTo = castPicker({ value: st.give, skip: [meIdx()], onPick: (i) => (st.give = i), label: "Hand trees to" });
  const body = live(async () => {
    const [trees, ids, t] = await Promise.all([view("VestingViewFacet", "vestingScheduleDetailsOf", [me()]), view("VestingViewFacet", "vestingSchedulesOf", [me()]), now()]);
    if (!trees.length) return h("div.pl-vesting-none", h("span", { "aria-hidden": "true" }, "🌾"), h("p", "No trees are growing for you yet. Plant one for yourself in the nursery, or ask a hand to plant one for you."));
    const soon = await Promise.all(trees.map((v) => view("VestingViewFacet", "vestingVestedAt", [v.id, BigInt(t + 7 * DAY)])));
    const cards = trees.map((v, k) => {
      const len = Number(v.end) - Number(v.start);
      return h(
        `div.pl-vesting-card${v.releasable > 0n ? ".is-ripe" : ""}`,
        h("div.pl-vesting-cardhead", h("b", `🌳 Tree #${v.id}`), h("span.chip", { "data-tip": "vestingScheduleDetailsOf: who planted it and how long it ripens" }, `from ${who(v.creator)} · ${lenText(len)}`)),
        h("div.pl-vesting-plot", treeArt(v, t), h("div.stack",
          meter({ label: "Ripe", value: frac(v.vested, v.amount) * 100, max: 100, kind: "gold", icon: "🍎", text: `${compact(v.vested)} / ${compact(v.amount)}`, tip: "Vested so far (vestingScheduleDetailsOf.vested), out of everything planted" }),
          meter({ label: "Picked", value: frac(v.released, v.amount) * 100, max: 100, kind: "green", icon: "🧺", text: compact(v.released), tip: "Already paid to you (released)" }),
          h("div.row",
            v.cliffReached ? null : clock(v.cliff, t, { prefix: "Cliff in", ready: "⛰️ Cliff passed", tip: "Nothing can be picked before the cliff", onReady: () => chat(FARMER, `Tree #${v.id} has passed its cliff. The fruit that grew is ripe: pick it!`) }),
            clock(v.end, t, { prefix: "Fully ripe in", ready: "🌳 Fully ripe", tip: "From here on everything left can be picked" }),
          ),
        )),
        NET.testnet && v.releasable === 0n && !v.finished
          ? h("small.mute", { "data-tip": "The testnet runs on real time: every wait here is a real one" }, v.cliffReached ? "Fruit ripens by the second: come back in a little while to pick it." : `Nothing can be picked before the cliff, ${fmtLeft(Math.max(1, Number(v.cliff) - t))} from now. Come back then; meanwhile you can hand the tree on or plant another.`)
          : null,
        rewards([
          v.releasable > 0n ? { icon: "🍎", text: `${fmtSend(v.releasable, 0)} ripe now`, kind: "green" } : { icon: "⏳", text: v.cliffReached ? "nothing new is ripe yet" : "waiting for the cliff" },
          { icon: "🔮", text: `by next week ${fmtSend(soon[k], 0)} in all`, kind: "ice" },
        ]),
        h(
          "div.station-actions",
          v.releasable > 0n
            ? verb("Pick the ripe fruit", "vestingRelease: pays you everything this tree has ripened and you have not picked yet", () => sendAs("VestingFacet", "vestingRelease", [v.id], { label: `Pick tree #${v.id}` }), {
                icon: "🍎", kind: "gold", fn: "VestingFacet.vestingRelease", xp: 25, sound: "cashout", done: "Fruit picked", fly: { icon: "🍎", to: "#hud-send", count: 8 },
                win: (r) => Boolean(eventOf(r, "VestingReleased")?.finished),
                after: (r, b) => {
                  const e = eventOf(r, "VestingReleased");
                  if (e) floatText(b, `+${fmtSend(e.amount, 0)}`, { kind: "gain", big: true });
                  if (e?.finished) reveal({ title: `Tree #${v.id} is picked clean`, subtitle: "Every coin it held is yours", icon: "🧺", rarity: "epic", note: `${fmtSend(v.amount, 0)} in all` });
                },
              })
            : !v.cliffReached
              ? verb("Wait for the cliff →", `Time machine: moves your private chain's clock to this tree's cliff (${fmtLeft(Math.max(1, Number(v.cliff) - t))} ahead), so its first fruit ripens`, () => timeTravel(Math.max(1, Number(v.cliff) - t)), { icon: "⏩", kind: "ghost", xp: 5, quest: "time", sound: "time", done: "The cliff has passed", local: true })
              : null,
          verb(`Hand it to ${CAST[st.give].name()}`, "vestingTransfer: hands this tree to the one picked above. Every later fruit falls to them; nothing ripens faster or slower.", () => sendAs("VestingFacet", "vestingTransfer", [v.id, C.accounts[st.give]], { label: `Hand tree #${v.id} to ${CAST[st.give].name()}` }), {
            icon: "🤝", kind: "ghost", fn: "VestingFacet.vestingTransfer", xp: 10, done: "Tree handed on",
            after: () => chat(FARMER, `Tree #${v.id} has a new owner now. It ripens for them on the very same clock.`),
          }),
        ),
      );
    });
    return h("div.stack", h("small.mute", { "data-tip": "vestingSchedulesOf: the trees still paying you (picked-clean trees drop off)" }, `${ids.length} tree${ids.length === 1 ? "" : "s"} growing for you.`), h("div.pl-vesting-cards", cards));
  });
  return station({
    icon: "🌳",
    title: "Your trees",
    desc: NET.testnet ? "Every schedule paying you, as a tree. It bears nothing before its cliff; after that, pick the fruit whenever it ripens, or hand the whole tree to someone else. The testnet runs on real time, so trees ripen by the second while you are away." : "Every schedule paying you, as a tree. It bears nothing before its cliff; after that, pick the fruit whenever it ripens, or hand the whole tree to someone else.",
    wide: true,
    children: [h("div.stack", h("small.mute", "Hand trees to"), handTo), body],
    actions: [
      verb("Harvest the whole orchard", "vestingReleaseAll: picks every ripe fruit on every tree growing for you, in one go", () => sendAs("VestingFacet", "vestingReleaseAll", [me()], { label: "Harvest every ripe tree" }), {
        icon: "🧺", kind: "gold", fn: "VestingFacet.vestingReleaseAll", xp: 25, sound: "cashout", done: "Orchard harvested", fly: { icon: "🍎", to: "#hud-send", count: 12 },
        after: (r, b) => {
          const total = (r?.logs ?? []).filter((l) => l.name === "VestingReleased").reduce((a, l) => a + l.args.amount, 0n);
          if (total) floatText(b, `+${fmtSend(total, 0)}`, { kind: "gain", big: true });
        },
      }),
      verb("Wait a day", "Time machine: moves your private chain's clock forward a day, so the trees ripen", () => timeTravel(DAY), { icon: "⏩", kind: "ghost", xp: 5, quest: "time", sound: "time", done: "A day passes", local: true }),
      verb("Wait a week", "Time machine: moves your private chain's clock forward 7 days", () => timeTravel(7 * DAY), { icon: "⏩", kind: "ghost", xp: 5, quest: "time", sound: "time", done: "A week passes", local: true }),
    ],
  });
}

// --- trees you planted for others --------------------------------------------------------------
function planted() {
  const body = live(async () => {
    const [res, t] = await Promise.all([view("VestingViewFacet", "vestingCreatedBy", [me(), 0n, 0n]), now()]);
    const total = Number(res.total);
    if (!total) return h("p.dim", "You haven't planted anything yet.");
    const from = BigInt(Math.max(0, total - 8));
    const page = (await view("VestingViewFacet", "vestingCreatedBy", [me(), from, 8n])).page;
    const all = await Promise.all([...page].reverse().map((id) => view("VestingViewFacet", "vestingSchedule", [id])));
    const rows = all.filter((v) => !isMe(v.beneficiary)); // the ones for yourself grow under "Your trees"
    return h(
      "div.pl-vesting-rows",
      h("small.mute", { "data-tip": "vestingCreatedBy: the schedules you made, newest last on chain" }, `You planted ${total} tree${total === 1 ? "" : "s"}${total > 8 ? " (the latest 8 here)" : ""}${all.length - rows.length ? `, ${all.length - rows.length} of them for yourself` : ""}.`),
      rows.length ? null : h("p.dim", "None of these grow for anyone else yet. Pick someone in the nursery."),
      rows.map((v) =>
        h(
          `div.pl-vesting-row${v.finished ? ".is-done" : ""}`,
          h("span.pl-vesting-mini", { "aria-hidden": "true" }, v.finished ? "🪵" : v.cliffReached ? "🌳" : "🌱"),
          h("b", `#${v.id} for ${who(v.beneficiary)}`),
          meter({ label: "Ripe", value: frac(v.vested, v.amount) * 100, max: 100, kind: "gold", text: `${Math.round(frac(v.vested, v.amount) * 100)}%`, tip: "vestingSchedule: how much of it has ripened" }),
          v.finished ? h("span.chip", { "data-tip": "Everything in it has been paid out" }, "picked clean") : clock(v.end, t, { prefix: "ripe in", ready: "fully ripe", tip: "When everything in it is ripe" }),
          v.releasable > 0n
            ? verb("Shake it for them", "vestingRelease: anyone may send it, and the fruit only ever falls to the tree's owner, never to you", () => sendAs("VestingFacet", "vestingRelease", [v.id], { label: `Shake tree #${v.id}` }), { icon: "🌬️", kind: "ghost", fn: "VestingFacet.vestingRelease", xp: 10, sound: "coin", done: "The fruit fell to its owner", after: () => chat(FARMER, `There: ${who(v.beneficiary)} got the fruit. You can shake it, but you can never keep it.`) })
            : null,
        ),
      ),
    );
  });
  return station({
    icon: "🪴",
    title: "Trees you planted",
    desc: "The schedules you made for others. You can watch them ripen and shake them so the fruit falls, but the fruit is never yours again.",
    children: [body],
  });
}

// --- the orchard hands: the cast plants and picks -------------------------------------------------
function hands() {
  const body = live(async () => {
    const rows = await Promise.all(
      [FARMER, DAVE, PAPER, RUGGER].map(async (i) => {
        const trees = await view("VestingViewFacet", "vestingScheduleDetailsOf", [C.accounts[i]]);
        const ripe = trees.reduce((a, v) => a + v.releasable, 0n);
        return h("div.pl-vesting-hand", h("span", { "aria-hidden": "true" }, CAST[i].emoji), h("b", CAST[i].name()), h("small.mute", trees.length ? `${trees.length} tree${trees.length === 1 ? "" : "s"} · ${fmtSend(ripe, 0)} ripe` : "no trees"));
      }),
    );
    return h("div.pl-vesting-hands", rows);
  });
  const castPlant = (i, to, amt, cliff, dur, label) => async () => {
    const from = C.accounts[i];
    await ensureSend(amt, from);
    const cfg = await view("VestingViewFacet", "vestingConfig");
    if (cfg.createFee) await ensureEth(cfg.createFee, from);
    return sendAs("VestingFacet", "vestingCreate", [to, amt, BigInt(await now()), BigInt(cliff), BigInt(dur)], { from, label: `${nm(i)} ${label}` });
  };
  const bar = live(async () => {
    const [paper, ruggers] = await Promise.all([view("VestingViewFacet", "vestingScheduleDetailsOf", [C.accounts[PAPER]]), view("VestingViewFacet", "vestingCreatedBy", [C.accounts[RUGGER], 0n, 50n])]);
    const paperRipe = paper.some((v) => v.releasable > 0n);
    // Rugger's latest tree that still grows for someone else: the one he will try to dig up
    let mark = null;
    for (const id of [...ruggers.page].reverse()) {
      const v = await view("VestingViewFacet", "vestingSchedule", [id]);
      if (!v.finished && v.beneficiary.toLowerCase() !== C.accounts[RUGGER].toLowerCase()) {
        mark = v;
        break;
      }
    }
    return h(
      "div.station-actions.pl-vesting-castbar",
      NET.testnet
        ? verb("Farmer plants for you", `Farmer Send calls vestingCreate from his own account: ${fmtSend(castSend(5_000_000n, 500_000n), 0)} for you, no cliff, ripe over a day (the shortest tree), so the fruit ripens by the minute`, castPlant(FARMER, me(), castSend(5_000_000n, 500_000n), 0, DAY, "plants a tree for you"), {
            icon: "🧑‍🌾", kind: "ghost", fn: "VestingFacet.vestingCreate", xp: 10, sound: "powerup", done: "Farmer planted a tree for you",
            after: () => chat(FARMER, "There. No cliff: it ripens a little every minute, and it's all yours by this time tomorrow."),
          })
        : verb("Farmer plants for you", "Farmer Send calls vestingCreate from his own account: 5,000,000 SEND for you, a 1-day cliff, ripe in 7 days", castPlant(FARMER, me(), 5_000_000n * E18, DAY, 7 * DAY, "plants a tree for you"), {
            icon: "🧑‍🌾", kind: "ghost", fn: "VestingFacet.vestingCreate", xp: 10, sound: "powerup", done: "Farmer planted a tree for you",
            after: () => chat(FARMER, "There. A day before the first fruit, a week until it's all yours. Look after it."),
          }),
      verb("Dave plants for Paper", `Diamond Dave calls vestingCreate: ${fmtSend(castSend(20_000_000n, 1_000_000n), 0)} for Paper Hands, a 7-day cliff, ripe over a year. Paper Hands can't sell what isn't ripe.`, castPlant(DAVE, C.accounts[PAPER], castSend(20_000_000n, 1_000_000n), 7 * DAY, YEAR, "plants a tree for Paper Hands"), {
        icon: "💎", kind: "ghost", fn: "VestingFacet.vestingCreate", xp: 10, sound: "powerup", done: "Dave planted for Paper Hands",
        after: () => chat(DAVE, "A year, Paper Hands. A little every day. You'll thank me."),
      }),
      paperRipe
        ? verb("Paper Hands harvests", "Paper Hands calls vestingReleaseAll on his own trees: every ripe fruit at once", () => sendAs("VestingFacet", "vestingReleaseAll", [C.accounts[PAPER]], { from: C.accounts[PAPER], label: `${nm(PAPER)} harvests his trees` }), {
            icon: "🧻", kind: "ghost", fn: "VestingFacet.vestingReleaseAll", xp: 10, sound: "coin", done: "Paper Hands harvested",
            after: () => chat(PAPER, "Mine! All of it! ...well, all of what's ripe."),
          })
        : null,
      mark
        ? verb("Rugger tries to dig it up", `Rugger planted tree #${mark.id} for ${who(mark.beneficiary)} and now wants it back: he calls vestingTransfer on it. Only a tree's owner can hand it on, and there is no revoke, so the orchard refuses.`, () => sendAs("VestingFacet", "vestingTransfer", [mark.id, C.accounts[RUGGER]], { from: C.accounts[RUGGER], label: `${nm(RUGGER)} tries to take tree #${mark.id} back` }), {
            icon: "🦹", kind: "danger", fn: "VestingFacet.vestingTransfer", xp: 15, expectRevert: true, revertText: "The orchard keeps its promise", done: "Rugger was refused",
            after: (r, b) => {
              shake(b.closest(".station") ?? b, 6, 300);
              chat(FARMER, "Ha! Once it's planted, it's theirs. No revoke, no clawback, not even for the one who planted it.");
            },
          })
        : verb("Rugger plants for Sendy", `Rugger calls vestingCreate from his own account: ${fmtSend(castSend(1_000_000n, 200_000n), 0)} for Sendy, ripe in 30 days. Generous... or is he?`, castPlant(RUGGER, C.accounts[SENDY], castSend(1_000_000n, 200_000n), 0, 30 * DAY, "plants a tree for Sendy"), {
            icon: "🦹", kind: "ghost", fn: "VestingFacet.vestingCreate", xp: 10, done: "Rugger planted a tree",
            after: () => chat(RUGGER, "A gift for the apprentice. I can always take it back later. ...Right?"),
          }),
    );
  });
  return station({
    icon: "👥",
    title: "The orchard hands",
    desc: "The cast plants and harvests from their own accounts. Watch what happens when someone tries to take a tree back.",
    children: [body, bar],
  });
}

// --- the owner's desk ----------------------------------------------------------------------------
function desk() {
  const maxDays = h("input", { type: "number", min: 1, max: 3650, step: 1, value: "1460", "aria-label": "Longest tree in days", "data-tip": "The longest a new tree may take to ripen, in days (1 to 3,650)" });
  const maxTrees = h("input", { type: "number", min: 1, max: 100, step: 1, value: "20", "aria-label": "Trees per person", "data-tip": "How many growing trees one person may have (1 to 100)" });
  const fee = h("input", { type: "number", min: 0, max: 0.02, step: "any", value: "0", "aria-label": "Planting fee in ETH", "data-tip": "The flat fee per new tree, in ETH (0 to 0.02), paid to the treasury" });
  const info = live(async () => {
    const [cfg, totals, count] = await Promise.all([view("VestingViewFacet", "vestingConfig"), view("VestingViewFacet", "vestingTotals"), view("VestingViewFacet", "vestingCount")]);
    return h(
      "div.stack",
      h("div.pl-vesting-preview",
        stat({ label: "Trees planted", value: String(count), icon: "🌳", tip: "vestingCount: schedule ids issued so far" }),
        stat({ label: "Growing in escrow", value: fmtAmount(totals.held, 18, 0), unit: "SEND", icon: "🪙", kind: "gold", tip: "vestingTotals.held: planted minus picked, what the escrow owes" }),
        stat({ label: "Picked so far", value: fmtAmount(totals.released, 18, 0), unit: "SEND", icon: "🧺", kind: "green", tip: "vestingTotals.released" }),
      ),
      h("small.mute", { "data-tip": "vestingConfig" }, `Trees ripen over ${lenText(Number(cfg.minDuration))} to ${lenText(Number(cfg.maxDuration))} (never more than ${lenText(Number(cfg.maxDurationCap))}), start at most ${lenText(Number(cfg.maxStartDelay))} ahead or ${lenText(Number(cfg.maxBackdate))} back, hold at least ${fmtSend(cfg.minAmount, 0)}, ${cfg.maxPerBeneficiary} growing per person (cap ${cfg.maxPerBeneficiaryCap}). Fee ${fmtEth(cfg.createFee, 4)} (cap ${fmtEth(cfg.maxCreateFee, 2)}). Escrow ${who(cfg.escrow)}.`),
    );
  });
  return station({
    icon: "📜",
    title: "The orchard charter",
    desc: "The diamond's owner sets how long a tree may take, how many one person may have growing, and the planting fee. No one, the owner included, can touch a tree that is planted.",
    tags: [{ text: "👑 Owner only", kind: "gold", tip: "Anyone else is refused (NotContractOwner)" }],
    children: [info, h("div.pl-vesting-form", h("label.field", "Longest tree (days)", maxDays), h("label.field", "Trees per person", maxTrees), h("label.field", "Planting fee (ETH)", fee))],
    actions: [
      verb("Set the limits", "vestingSetLimits: the longest new tree (1 day to 10 years) and how many may grow for one person (1 to 100). Trees already planted never change. Only the diamond's owner may.", () => sendAs("VestingFacet", "vestingSetLimits", [BigInt(Math.round(Number(maxDays.value) * DAY)), BigInt(Math.round(Number(maxTrees.value)))], { label: "Set the orchard's limits" }), { icon: "📏", kind: "ghost", fn: "VestingFacet.vestingSetLimits", xp: 10, done: "Limits set" }),
      verb("Set the planting fee", "vestingSetCreateFee: a flat fee in ledger ETH each new tree pays the treasury (at most 0.02 ETH). Only the diamond's owner may.", () => sendAs("VestingFacet", "vestingSetCreateFee", [parseUnits(String(fee.value || "0"), 18)], { label: "Set the planting fee" }), { icon: "🧾", kind: "ghost", fn: "VestingFacet.vestingSetCreateFee", xp: 10, done: "Fee set" }),
      verb("Drop 10,000 SEND in", "A plain ledger transfer (LedgerFacet.transfer) of 10,000 SEND straight into the orchard's escrow: no tree counts it, so the sweep beside this can return it", async () => sendAs("LedgerFacet", "transfer", [(await view("VestingViewFacet", "vestingConfig")).escrow, TOKEN.SEND, 10_000n * E18], { label: "Drop SEND into the orchard escrow" }), { icon: "🍂", kind: "ghost", xp: 5, done: "SEND dropped in" }),
      verb("Sweep the strays", "vestingSweepStranded: returns SEND that reached the escrow outside any tree to you (never what trees hold). Only the diamond's owner may.", () => sendAs("VestingFacet", "vestingSweepStranded", [me()], { label: "Sweep stray SEND" }), { icon: "🧹", kind: "ghost", fn: "VestingFacet.vestingSweepStranded", xp: 10, sound: "coin", done: "Strays swept" }),
    ],
  });
}
