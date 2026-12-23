// The Launch Escrow: a notary's office on the Frontier. A launch's team files
// its own ETH or SEND here behind promises the chain can check ("we keep at
// least this share of SEND"), and collects it tranche by tranche while the
// promises hold. Break one, and after a three-day cure window the file is
// stamped BREACHED: what is left goes to the launch's backers, split as the
// named refunder posts. Paper Hands clerks the counter; Rugger files too.
//   The front desk       file your own launch: escrow, window, tranches, refunder, promise
//   The filing cabinet   every file, stamped: release, flag, confirm, cure, refund, sweep
//   Rugger's launch      Rugger files, then rugs: watch the office catch him
//   The report desk      one launch at a glance, and the office's trust model
//   Owner's desk         openings, the release fee, strays (owner only)
import { C, NET, ethAmount, fmtAmount, formatUnits, parseUnits, timeTravel } from "../../chain.js";
import { CAST, me, sendAs, view, walletSend } from "../../game.js";
import { P } from "../../state.js";
import { clear, h } from "../../ui.js";
import { eventOf, fmtEth, fmtSend, isOwner, live, pct, refuse, span } from "../../screens/kit.js";
import { E18, ensureEth, ensureSend, ethShortfall, hasModule, now, tryView } from "../../screens/farms/common.js";
import { burst, flash, floatText, reveal, shake } from "../../engine/juice.js";
import { castPicker, countdown, grid, meter, presets, rewards, say, stat, station, useCss, verb } from "../../engine/ui-game.js";
import { concat, keccak256 } from "/vendor/ethers.min.js";

const ETH = 1n;
const SEND = 2n;
const DAY = 86400;
const RUGGER = 2;
const PAPER = 3;
const DAVE = 4;
const PEPE = 7;
const MERLINA = 6;
const STATUS = ["", "Active", "Breached", "Refunding", "Closed"];
const STAMP = ["", "🟢 IN FORCE", "🔴 BREACHED", "🟠 REFUNDING", "⚫ CLOSED"];
/** The launch's backers the office splits a seized escrow between, by weight. */
const BACKERS = [[PEPE, 5n], [PAPER, 3n], [MERLINA, 2n]];
const st = { chat: null, window: null, tranches: 3, refunder: DAVE, promise: "send", file: null, slip: 0n };
/** n game ETH as text for an amount box (0.001 ETH each on the testnet, whose ETH comes from a faucet). */
const ethText = (n) => formatUnits(ethAmount(n), 18).replace(/\.0$/, "");
/** Rugger's launch: 2 ETH on the practice chain; on the testnet SEND (the cast keeps its test ETH for gas). */
const RUG = () => (NET.testnet ? { asset: SEND, principal: 500_000n * E18, deposit: 3_000_000n * E18 } : { asset: ETH, principal: 2n * E18, deposit: 30_000_000n * E18 });
/** On the testnet a wait is real: a countdown chip, where the practice chain offers the time machine. */
const waitChip = (ts, t, prefix, ready, tip) => (NET.testnet && Number(ts) > t ? countdown(Number(ts), { prefix, ready, tip }) : null);
const nm = (i) => `${CAST[i].emoji} ${CAST[i].name()}`;
const castIndex = (a) => C.accounts.findIndex((x) => x.toLowerCase() === String(a).toLowerCase());
const nameOfAddr = (a) => (CAST[castIndex(a)] ? nm(castIndex(a)) : `${String(a).slice(0, 8)}…`); // the practice chain has more accounts than the cast
const isMe = (a) => String(a).toLowerCase() === me().toLowerCase();
const chat = (who, text) => st.chat && clear(st.chat, say(who, text));
const clock = (ts, t, o) => (Number(ts) > t ? countdown(Number(ts), o) : h("span.countdown.chip.is-ready", o.tip ? { "data-tip": o.tip } : {}, o.ready));
const fold = (title, sub, tip, ...stations) => h("details.pl-rugEscrow-fold", h("summary", { "data-tip": tip }, title, h("small", sub)), grid(...stations));
const assetName = (id) => (BigInt(id) === ETH ? "ETH" : BigInt(id) === SEND ? "SEND" : "LP shares");
const fmtAsset = (wei, id) => (BigInt(id) === ETH ? fmtEth(wei, 4) : BigInt(id) === SEND ? fmtSend(wei, 0) : `${fmtAmount(wei, 18, 2)} LP`);
const wei = (input, what) => {
  try {
    const v = parseUnits(String(input.value || "0").trim(), 18);
    if (v <= 0n) throw 0;
    return v;
  } catch {
    throw refuse(`${what}: "${input.value}" is not an amount above 0`);
  }
};

// --- merkle trees of refund leaves (sorted-pair keccak, as the escrow verifies) ----------------------------
const pairHash = (a, b) => (BigInt(a) < BigInt(b) ? keccak256(concat([a, b])) : keccak256(concat([b, a])));
function tree(leaves) {
  const layers = [leaves];
  let level = leaves;
  while (level.length > 1) {
    const next = [];
    for (let i = 0; i < level.length; i += 2) next.push(i + 1 < level.length ? pairHash(level[i], level[i + 1]) : level[i]);
    layers.push(next);
    level = next;
  }
  return {
    root: level[0],
    proof(i) {
      const out = [];
      for (const layer of layers.slice(0, -1)) {
        if ((i ^ 1) < layer.length) out.push(layer[i ^ 1]);
        i >>= 1;
      }
      return out;
    },
  };
}
/** The office's split for file `id` (the backers above), rebuilt from the escrow's own leaves. */
async function split(id) {
  const leaves = await Promise.all(BACKERS.map(([i, w], k) => view("RugEscrowViewFacet", "rugEscrowLeaf", [id, BigInt(k), C.accounts[i], w])));
  return { leaves, t: tree(leaves), total: BACKERS.reduce((a, [, w]) => a + w, 0n) };
}

/** The ledger id a promise watches: SEND, or the SEND/ETH pool's LP shares. */
async function lpId() {
  if (!hasModule("amm")) return null;
  const pool = (await tryView("AmmFacet", "ammPoolOf", [ETH, SEND], 0n)) ?? 0n;
  return pool ? tryView("AmmFacet", "ammLpTokenId", [pool]) : null;
}
/** `who`'s share of ledger id `id`, in bps of its supply. */
async function shareOf(who, id) {
  const [held, supply] = await Promise.all([view("LedgerFacet", "balanceOf", [who, id]), view("LedgerFacet", "totalSupply", [id])]);
  return { held, supply, bps: supply ? (held * 10000n) / supply : 0n };
}
/** Sends as the file's refunder: the player, or the cast member it names. */
function asRefunder(e, fn, args, label) {
  if (isMe(e.refunder)) return sendAs("RugEscrowFacet", fn, args, { label });
  const i = castIndex(e.refunder);
  if (!CAST[i]) throw refuse(NET.testnet ? "This file's refunder is another player's wallet: only they can sign for it." : "This file's refunder isn't anyone in Sendy Universe.");
  return sendAs("RugEscrowFacet", fn, args, { from: e.refunder, label: `${nm(i)}: ${label}` });
}

export default {
  hostWho: PAPER,
  host: () => "Next! Every launch says it won't rug. Here they put their money where their mouth is: file it, promise it, and if the promise breaks, the backers get paid. I've been burned before.",
  intro: [
    { who: PAPER, text: "Welcome to the Launch Escrow. A team files its own ETH or SEND here, and publishes promises the chain can check: “we keep at least this share of SEND, until the window ends.”" },
    { who: PAPER, text: "The money comes back to the team in tranches as the window runs. The named refunder can unlock one early when a milestone is met, but never the last." },
    { who: PAPER, text: "Break a promise and anyone may flag it. From three days later, anyone who finds it still broken stamps the file BREACHED, and what's left goes to the backers, split as the refunder posts." },
    { who: PAPER, text: "Mending takes longer than breaking: mend it, start a cure, and keep it mended a whole day past those three days. A balance borrowed for one moment proves nothing here." },
  ],

  async ready() {
    const n = Number(await view("RugEscrowViewFacet", "rugEscrowCount"));
    for (let id = n; id >= 1 && id > n - 6; id--) {
      const e = await view("RugEscrowViewFacet", "rugEscrowGet", [BigInt(id)]);
      if (isMe(e.creator) && e.releasable > 0n && Number(e.pendingFlags) === 0) return { count: 1, text: `“${e.name}”: ${fmtAsset(e.releasable, e.asset)} has unlocked: release it` };
    }
    return null;
  },

  play(root) {
    useCss("css/play/rugEscrow.css");
    st.chat = h("div.pl-rugEscrow-chat", { "aria-live": "polite" });
    // the testnet runs on real time: a new file's window starts at the contract's shortest (7 days)
    st.window ??= NET.testnet ? 7 * DAY : 30 * DAY;
    root.append(grid(frontDesk(), cabinet(), ruggersLaunch(), keepingYourWord(), reportDesk(), fold("👑 Owner's desk", "openings, the release fee, strays", "Settings only the diamond's owner can change; anyone else is refused", ownersDesk())));
  },
};

// --- the front desk: file your own launch ------------------------------------------------------------
function frontDesk() {
  const name = h("input", { type: "text", maxlength: 48, value: "Moon Rocket", "aria-label": "Launch name", "data-tip": "Your launch's name on the file (1 to 48 bytes)" });
  const asset = h("select", { "aria-label": "What to escrow", "data-tip": "Escrow ETH or SEND from your ledger" }, h("option", { value: "1" }, "ETH"), h("option", { value: "2" }, "SEND"));
  const amount = h("input", { type: "number", min: 0, step: "any", value: NET.testnet ? ethText(1) : "1", "aria-label": "Amount to escrow", "data-tip": "How much to escrow, in whole tokens" });
  asset.addEventListener("change", () => (amount.value = asset.value === "1" ? (NET.testnet ? ethText(1) : "1") : NET.testnet ? "1000000" : "10000000"));
  const chips = h("div.stack");
  const drawChips = () =>
    clear(
      chips,
      h("div.row", { role: "group", "aria-label": "Promise window" }, h("small.dim", "Window"), [[7 * DAY, "7 days"], [30 * DAY, "30 days"], [90 * DAY, "90 days"]].map(([s, l]) => h("button.chip.btnlike", { type: "button", "aria-pressed": String(st.window === s), "data-tip": `Promises bind for ${l}; the last tranche unlocks after that`, onclick: () => ((st.window = s), drawChips()) }, l))),
      h("div.row", { role: "group", "aria-label": "Tranches" }, h("small.dim", "Tranches"), [1, 3, 6, 12].map((n) => h("button.chip.btnlike", { type: "button", "aria-pressed": String(st.tranches === n), "data-tip": n === 1 ? "All of it once the window is over" : `${n} equal steps over the window`, onclick: () => ((st.tranches = n), drawChips()) }, String(n)))),
    );
  drawChips();
  const refunder = castPicker({ value: st.refunder, skip: [P.player ?? 0], onPick: (i) => (st.refunder = i), label: "Refunder (posts the backers' split)" });
  const promise = live(async () => {
    const lp = await lpId();
    const [s, l] = await Promise.all([shareOf(me(), SEND), lp ? shareOf(me(), lp) : null]);
    if (!l || !l.held) st.promise = "send";
    const pick = st.promise === "lp" ? l : s;
    const min = (pick.bps * 8n) / 10n;
    return h(
      "div.stack",
      h("div.row", { role: "group", "aria-label": "What you promise to keep" },
        h("button.chip.btnlike", { type: "button", "aria-pressed": String(st.promise === "send"), "data-tip": "Promise to keep a share of all SEND in the ledger", onclick: () => ((st.promise = "send"), promise.redraw()) }, "🪙 my SEND"),
        l && l.held ? h("button.chip.btnlike", { type: "button", "aria-pressed": String(st.promise === "lp"), "data-tip": "Promise to keep a share of the SEND/ETH pool's LP shares (pulling liquidity breaks it)", onclick: () => ((st.promise = "lp"), promise.redraw()) }, "💧 my LP shares") : null),
      h("p.pl-rugEscrow-pledge", { "data-tip": "Your share now, of the supply now; the office measures against the smaller of the supply now and at filing" }, `You hold ${(Number(pick.bps) / 100).toFixed(2)}% of all ${st.promise === "lp" ? "LP shares" : "ledger SEND"}. You'll promise to keep at least ${(Number(min) / 100).toFixed(2)}% (80% of it) until the window ends.`),
    );
  });
  const file = verb("Lock it in", "rugEscrowOpen: escrows the amount from your ledger (topped up from your wallet) and publishes your promise; it must hold once the escrow is in", async () => {
    const a = BigInt(asset.value);
    const x = wei(amount, "Escrow");
    const id = st.promise === "lp" ? await lpId() : SEND;
    if (a === SEND) await ensureSend(x);
    const value = a === ETH ? await ethShortfall(x) : 0n;
    const s = await shareOf(me(), id);
    const held = a === SEND && id === SEND ? s.held - (x > s.held ? s.held : x) : s.held;
    const bps = s.supply ? (held * 10000n) / s.supply : 0n;
    const minBps = (bps * 8n) / 10n;
    if (minBps < 1n) throw refuse(`You hold too little ${id === SEND ? "SEND" : "LP"} to promise anything: bring more into the ledger first.`);
    const terms = { name: name.value.trim(), asset: a, principal: x, window: BigInt(st.window), tranches: BigInt(st.tranches), refunder: C.accounts[st.refunder] };
    return sendAs("RugEscrowFacet", "rugEscrowOpen", [terms, [{ id, minBps, holders: [me()] }]], { value, label: `File “${terms.name}”` });
  }, {
    icon: "🖋️", big: true, fn: "RugEscrowFacet.rugEscrowOpen", xp: 40, sound: "stamp", done: "Filed and stamped",
    after: async (r, b) => {
      const e = eventOf(r, "RugEscrowOpened");
      burst(b, { kind: "stars", count: 30 });
      if (e) await reveal({ title: `File #${e.escrowId}: ${e.name}`, subtitle: `${fmtAsset(e.principal, e.asset)} in escrow`, icon: "🧾", rarity: "rare", note: `${e.tranches} tranche${e.tranches === 1n ? "" : "s"}; promises bind until ${new Date(Number(e.windowEnd) * 1000).toLocaleDateString("en-US")}` });
      chat(PAPER, "Stamped. Keep your promise and it all comes home. Break it and… well, I've seen it happen.");
    },
  });
  // the big verb: file it, or first bring enough SEND into the ledger to have something to promise
  const bar = live(async () => {
    const c = await view("RugEscrowViewFacet", "rugEscrowConfig");
    if (!c.openingsEnabled)
      return h("div.station-actions", isOwner()
        ? verb("Reopen the office", "rugEscrowSetOpenings(true): you hold the crown and closed the office to new files; open it again so launches may file", () => sendAs("RugEscrowFacet", "rugEscrowSetOpenings", [true], { label: "Open the escrow office" }), { icon: "🚪", big: true, kind: "gold", fn: "RugEscrowFacet.rugEscrowSetOpenings", step: "fr-rugEscrow", xp: 10, done: "The office is open" })
        : verb("The office is closed", "rugEscrowConfig.openingsEnabled is off: the owner closed the office to new files (only the owner opens it again)", async () => (await view("RugEscrowViewFacet", "rugEscrowConfig"), true), { icon: "🚪", big: true, kind: "ghost", step: "fr-rugEscrow", done: "Still closed" }));
    const s = await shareOf(me(), SEND);
    if (st.promise === "send" && s.supply && (s.held * 10000n) / s.supply < 20n) {
      if (NET.testnet) {
        // a holding of 0.3% of the ledger's SEND leaves room to promise 80% of it; the faucet's SEND in your wallet makes it up
        const need = (s.supply * 30n) / 10000n - s.held;
        const wallet = await walletSend(me());
        return h("div.station-actions", verb("Put SEND in first", `Your SEND share is too small to promise anything yet: a promise needs a holding of about 0.3% of the ledger's ${fmtSend(s.supply, 0)}. Deposits ${fmtSend(need, 0)} from your wallet into the ledger (ledgerDepositSend).`, async () => {
          if (wallet < need) throw refuse(`That takes ${fmtSend(need, 0)} and your wallet holds ${fmtSend(wallet, 0)}: get more test $SEND from the faucet (the 🌐 pill), or escrow and promise in LP shares.`);
          return (await ensureSend(s.held + need), true);
        }, { icon: "🪙", big: true, kind: "gold", step: "fr-rugEscrow", xp: 5, sound: "coin", done: "SEND in the ledger", fly: { icon: "🪙", to: "#hud-send", count: 8 } }));
      }
      return h("div.station-actions", verb("Put SEND in first", "Your SEND share is too small to promise anything yet. Deposits 20,000,000 SEND from your wallet into the ledger (ledgerDepositSend), so you have a holding to keep.", async () => (await ensureSend(s.held + 20_000_000n * E18), true), { icon: "🪙", big: true, kind: "gold", step: "fr-rugEscrow", xp: 5, sound: "coin", done: "SEND in the ledger", fly: { icon: "🪙", to: "#hud-send", count: 8 } }));
    }
    return h("div.station-actions", file);
  });
  return station({
    icon: "🧾",
    title: "The front desk",
    desc: "File your launch: escrow your own ETH or SEND, pick the window and tranches, name a refunder, and promise to keep a share of what you hold. The clerk measures it the moment the escrow is in.",
    wide: true,
    glow: true,
    children: [h("div.pl-rugEscrow-form", h("label.field", "Launch name", name), h("label.field", "Escrow", asset), h("label.field", "Amount", amount)), presets(amount, NET.testnet ? [[ethText(1), ethText(1)], [ethText(5), ethText(5)], ["1M", "1000000"]] : [["1", "1"], ["5", "5"], ["10M", "10000000"]]), chips, refunder, promise, st.chat, bar],
  });
}

// --- the filing cabinet: every file, and what can be done with it --------------------------------------
function cabinet() {
  const body = live(async () => {
    const n = Number(await view("RugEscrowViewFacet", "rugEscrowCount"));
    if (!n) return h("p.dim", "The cabinet is empty. File a launch at the front desk, or watch Rugger file his.");
    const t = await now();
    const ids = [];
    for (let id = n; id >= 1 && ids.length < 8; id--) ids.push(BigInt(id));
    const files = await Promise.all(ids.map(async (id) => ({ id, e: await view("RugEscrowViewFacet", "rugEscrowGet", [id]), cs: [...(await view("RugEscrowViewFacet", "rugEscrowCovenants", [id]))] })));
    return h("div.pl-rugEscrow-files", await Promise.all(files.map((f) => fileCard(f, t))));
  });
  return station({ icon: "🗄️", title: "The filing cabinet", desc: "Every launch on file, newest first, stamped with where it stands. Anyone may release what has unlocked, flag a broken promise, or confirm one after the cure window.", wide: true, children: [body] });
}

async function fileCard({ id, e, cs }, t) {
  const s = Number(e.status);
  const tr = Number(e.tranches);
  const vestedPct = e.principal ? Number((e.vested * 10000n) / e.principal) / 100 : 0;
  const acts = [];
  if (s === 1) {
    if (e.releasable > 0n && Number(e.pendingFlags) === 0)
      acts.push(verb("Release", `rugEscrowRelease: pays the team every unlocked tranche (${fmtAsset(e.releasable, e.asset)}), less the release fee fixed at filing. Anyone may press it.`, () => sendAs("RugEscrowFacet", "rugEscrowRelease", [id], { label: `Release “${e.name}”` }), { icon: "📬", kind: "gold", fn: "RugEscrowFacet.rugEscrowRelease", xp: 15, sound: "cashout", done: "Released to the team", fx: "coins" }));
    cs.forEach((c) => {
      const n = Number(c.index) + 1;
      const flagged = Number(c.flaggedAt) > 0;
      const curing = Number(c.curedAt) > 0;
      const ripe = curing && t >= Number(c.cureMatureAt);
      if (c.breachedNow && !flagged && t <= Number(e.windowEnd))
        acts.push(verb(`Flag promise ${n}`, "rugEscrowFlag: records that this promise is broken right now. Anyone may; it holds every release until it is confirmed or cured.", () => sendAs("RugEscrowFacet", "rugEscrowFlag", [id, c.index], { label: `Flag “${e.name}”` }), { icon: "🚩", kind: "danger", fn: "RugEscrowFacet.rugEscrowFlag", xp: 25, sound: "crash", done: "Flagged", after: (r, b) => {
          shake(b.closest(".pl-rugEscrow-file") ?? b, 6, 340);
          chat(PAPER, "Flagged! To clear it they must mend it, start a cure, and keep it mended a whole day past the three-day cure window. Find it broken after those three days and anyone can confirm the breach.");
        } }));
      if (flagged && !c.breachedNow && !curing)
        acts.push(verb(`Start the cure of promise ${n}`, "rugEscrowCure: the promise is kept right now, so its cure starts. The flag clears only if a confirm still finds it kept a whole day after the cure window; anyone who finds it broken before then confirms the breach instead. A cure starts once: calling again cannot move its clock.", () => sendAs("RugEscrowFacet", "rugEscrowCure", [id, c.index], { label: `Start the cure of “${e.name}”` }), { icon: "🩹", kind: "gold", fn: "RugEscrowFacet.rugEscrowCure", xp: 15, sound: "magic", done: "Cure started", after: (r) => {
          const ev = eventOf(r, "RugEscrowCureStarted");
          chat(PAPER, ev ? `Cure started. It ripens ${new Date(Number(ev.matureAt) * 1000).toLocaleString("en-US")}, if the promise is still kept then, and nobody finds it broken before.` : "Cure started.");
        } }));
      if (flagged && t >= Number(c.confirmFrom) && (c.breachedNow || ripe))
        acts.push(verb(`Confirm promise ${n}`, "rugEscrowConfirm: re-reads the flagged promise. Broken: the file is BREACHED and the rest is held for the backers. Kept, with a cure kept for a whole day: the flag clears.", () => sendAs("RugEscrowFacet", "rugEscrowConfirm", [id, c.index], { label: `Confirm “${e.name}”` }), { icon: "⚖️", kind: "danger", fn: "RugEscrowFacet.rugEscrowConfirm", xp: 30, sound: "stamp", done: "Re-read", after: (r, b) => {
          if (eventOf(r, "RugEscrowBreached")) {
            flash("rgba(255,64,64,.3)", 420);
            burst(b, { kind: "smoke", count: 30 });
            chat(PAPER, "BREACHED. Stamped in red. The refunder has 14 days to post who gets what.");
          } else chat(PAPER, "Kept for a whole day: flag cured. The team earned that one.");
        } }));
      const next = !flagged ? 0 : c.breachedNow ? Number(c.confirmFrom) : curing ? Number(c.cureMatureAt) : 0;
      if (next > t) {
        acts.push(verb(c.breachedNow ? "Past the cure window" : "Keep it a day", `Time machine: ${span(next - t)} forward, to when ${c.breachedNow ? "a confirm can breach it" : "the cure ripens"} (no transaction)`, async () => (await timeTravel(next - t + 1), true), { icon: "⏩", kind: "ghost", quest: "time", sound: "time", done: c.breachedNow ? "Three days later" : "A day kept", local: true }));
        acts.push(waitChip(next, t, c.breachedNow ? `Promise ${n}: a confirm can breach it in` : `Promise ${n}: the cure ripens in`, c.breachedNow ? "A confirm can breach it" : "The cure is ripe", c.breachedNow ? "rugEscrowCovenant.confirmFrom: three days after the flag; come back then and confirm" : "rugEscrowCovenant.cureMatureAt: keep the promise until then, then confirm to clear the flag"));
      }
    });
    if (Number(e.milestones) + 1 < tr && Number(e.pendingFlags) === 0)
      acts.push(verb("Approve a milestone", `rugEscrowApproveMilestone: the refunder (${nameOfAddr(e.refunder)}) unlocks one more tranche now. Only the refunder may; the last tranche always waits for the window.`, () => asRefunder(e, "rugEscrowApproveMilestone", [id], "approve a milestone"), { icon: "🏁", kind: "ghost", fn: "RugEscrowFacet.rugEscrowApproveMilestone", xp: 15, done: "Milestone approved" }));
    if (Number(e.nextUnlockAt) > t)
      acts.push(verb("Next unlock", `Time machine: ${span(Number(e.nextUnlockAt) - t)} forward, to when the next tranche unlocks (no transaction)`, async () => (await timeTravel(Number(e.nextUnlockAt) - t + 1), true), { icon: "⏩", kind: "ghost", quest: "time", sound: "time", done: "Time passed", local: true }));
  } else if (s === 2) {
    if (t <= Number(e.deadline))
      acts.push(verb("Post the backers' split", `rugEscrowPostRefundRoot: the refunder (${nameOfAddr(e.refunder)}) posts who gets what: ${BACKERS.map(([i, w]) => `${CAST[i].name()} ${w}`).join(", ")} parts. Only the refunder may.`, async () => {
        const sp = await split(id);
        return asRefunder(e, "rugEscrowPostRefundRoot", [id, sp.t.root, sp.total], "post the refund split");
      }, { icon: "📜", kind: "gold", fn: "RugEscrowFacet.rugEscrowPostRefundRoot", xp: 20, sound: "stamp", done: "Split posted" }));
    if (t > Number(e.deadline))
      acts.push(verb("Return it on silence", "rugEscrowReclaimOnSilence: the refunder never posted the split within 14 days, so the seized escrow returns to the team. Anyone may press it.", () => sendAs("RugEscrowFacet", "rugEscrowReclaimOnSilence", [id], { label: `Reclaim “${e.name}” on silence` }), { icon: "🤐", kind: "ghost", fn: "RugEscrowFacet.rugEscrowReclaimOnSilence", xp: 10, done: "Returned to the team" }));
    else {
      acts.push(verb("Let the refunder stay silent", `Time machine: ${span(Number(e.deadline) - t + 1)} forward, past the refunder's 14 days (no transaction)`, async () => (await timeTravel(Number(e.deadline) - t + 1), true), { icon: "⏩", kind: "ghost", quest: "time", sound: "time", done: "Two weeks of silence", local: true }));
      acts.push(waitChip(Number(e.deadline) + 1, t, "If the refunder stays silent, it returns to the team in", "Silence: it may return to the team", "rugEscrowGet.deadline: the refunder has 14 days to post the backers' split"));
    }
  } else if (s === 3) {
    const sp = await split(id);
    const ours = sp.t.root.toLowerCase() === String(e.refundRoot).toLowerCase();
    if (ours && t <= Number(e.deadline)) {
      for (let k = 0; k < BACKERS.length; k++) {
        const [i, w] = BACKERS[k];
        if (await view("RugEscrowViewFacet", "rugEscrowIsClaimed", [id, BigInt(k)])) continue;
        acts.push(verb(`Refund ${CAST[i].name()}`, `rugEscrowClaimRefund: pays ${CAST[i].name()} their ${w} of ${sp.total} parts of what was seized. Anyone may submit it; the refund always goes to the backer.`, () => sendAs("RugEscrowFacet", "rugEscrowClaimRefund", [id, BigInt(k), C.accounts[i], w, sp.t.proof(k)], { label: `Refund ${CAST[i].name()} from “${e.name}”` }), { icon: "💌", kind: "gold", fn: "RugEscrowFacet.rugEscrowClaimRefund", xp: 20, sound: "cashout", done: `${CAST[i].name()} refunded`, after: (r, b) => {
          const ev = eventOf(r, "RugEscrowRefundClaimed");
          if (ev) floatText(b, `+${fmtAsset(ev.amount, e.asset)}`, { kind: "gain" });
          chat(i, "Made whole! Well, mostly.");
        } }));
      }
    } else if (!ours) acts.push(h("small.dim", "This split was posted outside the office; claim it from the Workbench."));
    if (t > Number(e.deadline))
      acts.push(verb("Sweep the leftovers", "rugEscrowSweepRemainder: after the 60-day claim window, what backers left unclaimed returns to the team. Anyone may press it.", () => sendAs("RugEscrowFacet", "rugEscrowSweepRemainder", [id], { label: `Sweep “${e.name}”` }), { icon: "🧹", kind: "ghost", fn: "RugEscrowFacet.rugEscrowSweepRemainder", xp: 10, done: "Leftovers swept" }));
    else {
      acts.push(verb("Close the claim window", `Time machine: ${span(Number(e.deadline) - t + 1)} forward, past the 60-day claim window (no transaction)`, async () => (await timeTravel(Number(e.deadline) - t + 1), true), { icon: "⏩", kind: "ghost", quest: "time", sound: "time", done: "The claim window closed", local: true }));
      acts.push(waitChip(Number(e.deadline) + 1, t, "Backers may claim; the leftovers can be swept in", "The claim window is closed", "rugEscrowGet.deadline: 60 days for the backers to claim"));
    }
  }
  return h(
    `article.pl-rugEscrow-file.is-${STATUS[s]?.toLowerCase() ?? "none"}`,
    h("div.pl-rugEscrow-filehead", h("b", `#${id} ${e.name}`), h("span.pl-rugEscrow-stamp", { "data-tip": `rugEscrowGet.status: ${STATUS[s]}` }, STAMP[s])),
    h("small.dim", `${nameOfAddr(e.creator)} · ${fmtAsset(e.principal, e.asset)} · refunder ${nameOfAddr(e.refunder)}`),
    s === 1 ? meter({ label: `Unlocked (${tr} tranche${tr === 1 ? "" : "s"}${Number(e.milestones) ? `, ${e.milestones} by milestone` : ""})`, value: vestedPct, max: 100, kind: "gold", text: `${vestedPct.toFixed(0)}%`, tip: "rugEscrowGet.vested over the principal" }) : null,
    s === 1 && Number(e.nextUnlockAt) > t ? h("div.row", clock(e.nextUnlockAt, t, { prefix: "Next unlock in", ready: "🔓 Unlocked", tip: "When the next tranche vests (chain time)" })) : null,
    h("ul.pl-rugEscrow-promises", cs.map((c) => h(`li${c.breachedNow ? ".is-broken" : ""}`, h("span", c.breachedNow ? "💔" : "🤝"), h("span", `keep ≥ ${pct(c.minBps)} of ${assetName(c.id)}: holds ${pct(c.currentBps)}`), s === 1 && Number(c.flaggedAt) ? h("span.chip.red", { "data-tip": "Flagged: from three days on, a confirm that finds it broken breaches; a cure kept a whole day after that clears it" }, "🚩 flagged") : null, s === 1 && Number(c.curedAt) ? h("span.chip.gold", { "data-tip": "rugEscrowCovenant.cureMatureAt: the cure clears the flag only if the promise is still kept then" }, Number(c.cureMatureAt) > t ? `🩹 cure ripens in ${span(Number(c.cureMatureAt) - t)}` : "🩹 cure ripe") : null))),
    rewards([
      e.released ? { icon: "📬", text: `released ${fmtAsset(e.released, e.asset)}` } : null,
      e.seized ? { icon: "🔒", text: `seized ${fmtAsset(e.seized, e.asset)}`, kind: "red" } : null,
      e.refunded ? { icon: "💌", text: `refunded ${fmtAsset(e.refunded, e.asset)}`, kind: "green" } : null,
      s === 2 || s === 3 ? { icon: "⏳", text: `${s === 2 ? "split due" : "claims close"} ${Number(e.deadline) > t ? `in ${span(Number(e.deadline) - t)}` : "now"}` } : null,
    ]),
    acts.length ? h("div.station-actions", acts) : null,
  );
}

// --- Rugger's launch: he files, then rugs -----------------------------------------------------------------
function ruggersLaunch() {
  const from = () => C.accounts[RUGGER];
  const body = live(async () => {
    const ids = [...(await view("RugEscrowViewFacet", "rugEscrowsOf", [from()]))];
    const last = ids.length ? await view("RugEscrowViewFacet", "rugEscrowGet", [ids[ids.length - 1]]) : null;
    const s = await shareOf(from(), SEND);
    return h(
      "div.stack",
      rewards([
        { icon: "🦹", text: `Rugger holds ${fmtSend(s.held, 0)} in the ledger (${pct(s.bps)} of all SEND)` },
        last ? { icon: "🧾", text: `his latest file: #${ids[ids.length - 1]} “${last.name}”, ${STATUS[Number(last.status)]}`, kind: Number(last.status) === 2 || Number(last.status) === 3 ? "red" : "" } : { icon: "🧾", text: "no files yet" },
      ]),
    );
  });
  return station({
    icon: "🦹",
    title: "Rugger's launch",
    desc: NET.testnet
      ? "Rugger files a launch too: SEND in escrow, a promise to keep his SEND. Then he does what Rugger does, and tries to talk his way out by bringing his SEND back for one moment. Flag it, wait out the three-day cure window (real days on the testnet), confirm, and the backers get his escrow."
      : "Rugger files a launch too: 2 ETH in escrow, a promise to keep his SEND. Then he does what Rugger does, and tries to talk his way out by bringing his SEND back for one moment. Flag it, wait out the cure window, confirm, and the backers get his ETH.",
    children: [body],
    actions: [
      verb("Rugger files “Moon Coin”", `${CAST[RUGGER].name()} brings ${fmtSend(RUG().deposit, 0)} into the ledger, escrows ${fmtAsset(RUG().principal, RUG().asset)} for ${NET.testnet ? 7 : 30} days in 3 tranches with ${CAST[DAVE].name()} as refunder, and promises to keep 80% of his SEND share (rugEscrowOpen, from his own account)`, async () => {
        const g = RUG();
        await ensureSend(g.deposit, from());
        if (g.asset === ETH) await ensureEth(g.principal, from());
        // the promise is measured once the escrow is in, so a SEND escrow is counted out of his holding first
        const s = await shareOf(from(), SEND);
        const held = g.asset === SEND ? s.held - g.principal : s.held;
        const bps = s.supply ? (held * 10000n) / s.supply : 0n;
        const terms = { name: "Rugger's Moon Coin", asset: g.asset, principal: g.principal, window: BigInt((NET.testnet ? 7 : 30) * DAY), tranches: 3n, refunder: C.accounts[DAVE] };
        return sendAs("RugEscrowFacet", "rugEscrowOpen", [terms, [{ id: SEND, minBps: (bps * 8n) / 10n || 1n, holders: [from()] }]], { from: from(), label: `${nm(RUGGER)} files a launch` });
      }, { icon: "🧾", kind: "ghost", xp: 10, sound: "stamp", done: "Rugger filed", after: () => chat(RUGGER, "Totally legit launch. Promise.") }),
      verb("Rugger rugs", `${CAST[RUGGER].name()} takes all his SEND out of the ledger to his wallet (ledgerWithdrawSend), breaking his promise`, async () => {
        const held = await view("LedgerFacet", "balanceOf", [from(), SEND]);
        if (!held) throw refuse("Rugger has no SEND in the ledger to run off with.");
        return sendAs("LedgerFacet", "ledgerWithdrawSend", [held], { from: from(), label: `${nm(RUGGER)} runs off with his SEND` });
      }, { icon: "🏃", kind: "danger", xp: 10, sound: "crash", done: "Rugger ran", after: (r, b) => {
        shake(b, 8, 380);
        chat(PAPER, "He rugged! Quick, flag it in the cabinet!");
      } }),
      verb("Pepe flags it", `${CAST[PEPE].name()} flags Rugger's latest file from his own account (rugEscrowFlag on its first promise)`, async () => {
        const ids = [...(await view("RugEscrowViewFacet", "rugEscrowsOf", [from()]))];
        if (!ids.length) throw refuse("Rugger has no file to flag.");
        const last = await view("RugEscrowViewFacet", "rugEscrowGet", [ids[ids.length - 1]]);
        if (Number(last.status) !== 1) throw refuse(`Rugger's latest file is ${STATUS[Number(last.status)]}, not in force: there is nothing left to flag until he files again.`);
        return sendAs("RugEscrowFacet", "rugEscrowFlag", [ids[ids.length - 1], 0n], { from: C.accounts[PEPE], label: `${nm(PEPE)} flags Rugger's launch` });
      }, { icon: "🐸", kind: "ghost", xp: 5, sound: "crash", done: "Pepe flagged it" }),
      verb("Rugger fakes a cure", `${CAST[RUGGER].name()} brings his SEND back into the ledger for one moment, asks the office to confirm his flagged promise as mended (rugEscrowConfirm), and takes it straight out again. The office refuses: a holding seen once proves nothing; a cure has to be started and kept a whole day.`, async () => {
        const ids = [...(await view("RugEscrowViewFacet", "rugEscrowsOf", [from()]))];
        if (!ids.length) throw refuse("Rugger has no file to fake a cure on.");
        const id = ids[ids.length - 1];
        const [e, c] = await Promise.all([view("RugEscrowViewFacet", "rugEscrowGet", [id]), view("RugEscrowViewFacet", "rugEscrowCovenant", [id, 0n])]);
        if (Number(e.status) !== 1) throw refuse(`Rugger's latest file is ${STATUS[Number(e.status)]}, not in force: too late to talk his way out of it.`);
        if (!Number(c.flaggedAt)) throw refuse("Rugger's promise isn't flagged: there is nothing to talk his way out of.");
        // enough to look kept against either measure (the supply now or at filing), plus 1%
        const m = BigInt(c.minBps);
        const need = ((m * c.snapshotSupply) / (10000n - m) * 101n) / 100n;
        const before = await view("LedgerFacet", "balanceOf", [from(), SEND]);
        await ensureSend(before + need, from());
        const brought = (await view("LedgerFacet", "balanceOf", [from(), SEND])) - before;
        try {
          return await sendAs("RugEscrowFacet", "rugEscrowConfirm", [id, 0n], { from: from(), label: `${nm(RUGGER)} claims his promise is mended` });
        } finally {
          if (brought > 0n) await sendAs("LedgerFacet", "ledgerWithdrawSend", [brought], { from: from(), label: `${nm(RUGGER)} takes his SEND out again` });
        }
      }, { icon: "🎭", kind: "danger", xp: 10, expectRevert: true, revertText: "A one-moment holding proves nothing", after: () => chat(RUGGER, "A whole day? Nobody keeps their word for a whole day!") }),
    ],
  });
}

// --- keeping your word: slip under your own promise, and mend it -----------------------------------------
/** The player's newest file still in force, with a SEND promise. */
async function myFile() {
  const ids = [...(await view("RugEscrowViewFacet", "rugEscrowsOf", [me()]))].reverse();
  for (const id of ids) {
    const e = await view("RugEscrowViewFacet", "rugEscrowGet", [id]);
    if (Number(e.status) !== 1) continue;
    const c = await view("RugEscrowViewFacet", "rugEscrowCovenant", [id, 0n]);
    if (BigInt(c.id) === SEND) return { id, e, c };
  }
  return null;
}
function keepingYourWord() {
  const body = live(async () => {
    const f = await myFile();
    if (!f) return h("p.dim", "You have no file in force with a SEND promise. File one at the front desk.");
    return h("p.pl-rugEscrow-pledge", `File #${f.id} “${f.e.name}”: you promised ${pct(f.c.minBps)} of SEND and hold ${pct(f.c.currentBps)}${f.c.breachedNow ? ", under the line" : ""}.${st.slip ? ` ${CAST[DAVE].name()} holds ${fmtSend(st.slip, 0)} of yours.` : ""}`);
  });
  return station({
    icon: "🤞",
    title: "Keeping your word",
    desc: "Honest teams slip too. Sell a little too much SEND and your promise breaks; win it back, start the cure in the cabinet, and keep it a whole day past the cure window, and the flag clears.",
    children: [body],
    actions: [
      verb("Slip under the line", `Sells ${CAST[DAVE].name()} just enough of your ledger SEND (a ledger transfer) to drop your newest file's promise below its line`, async () => {
        const f = await myFile();
        if (!f) throw refuse("File a launch with a SEND promise first.");
        const line = (BigInt(f.c.minBps) * f.c.supply) / 10000n;
        if (f.c.held <= line) throw refuse("You're already under the line.");
        const amount = f.c.held - line + f.c.supply / 1000n;
        const r = await sendAs("LedgerFacet", "transfer", [C.accounts[DAVE], SEND, amount], { label: "Sell Dave some SEND" });
        st.slip = (st.slip ?? 0n) + amount;
        return r;
      }, { icon: "📉", kind: "danger", xp: 5, sound: "crash", done: "Under the line", after: () => chat(PAPER, "Oops. That's a broken promise. Somebody will flag it.") }),
      verb("Dave sells it back", `${CAST[DAVE].name()} sells you back the SEND you sold him (a ledger transfer from his account), mending your promise`, async () => {
        if (!st.slip) throw refuse("Dave holds none of your SEND.");
        const r = await sendAs("LedgerFacet", "transfer", [me(), SEND, st.slip], { from: C.accounts[DAVE], label: `${nm(DAVE)} sells your SEND back` });
        st.slip = 0n;
        return r;
      }, { icon: "🤝", kind: "ghost", xp: 5, sound: "coin", done: "Back over the line", after: () => chat(PAPER, "Mended. Now start the cure in the cabinet and keep it that way.") }),
    ],
  });
}

// --- the report desk -------------------------------------------------------------------------------------
function reportDesk() {
  const pick = h("input", { type: "number", min: 1, step: 1, value: "1", "aria-label": "File number", "data-tip": "Which file to report on" });
  const out = h("div.stack", { "aria-live": "polite" });
  const show = async () => {
    const id = BigInt(Math.max(1, Math.floor(Number(pick.value) || 1)));
    const [r, first] = await Promise.all([view("RugEscrowViewFacet", "rugEscrowLaunchReport", [id]), view("RugEscrowViewFacet", "rugEscrowCovenant", [id, 0n])]);
    clear(
      out,
      h("p.pl-rugEscrow-pledge", `#${r.id} “${r.name}” by ${nameOfAddr(r.creator)}: ${STATUS[Number(r.status)]}${r.insured ? ", insured right now" : ""}.`),
      h(
        "div.pl-rugEscrow-stats",
        stat({ label: "Still held", value: fmtAsset(r.stillHeld, r.asset), icon: "🔒", tip: "rugEscrowLaunchReport.stillHeld" }),
        stat({ label: "To the team", value: fmtAsset(r.releasedToTeam, r.asset), icon: "📬", tip: "Released, net of the fee" }),
        stat({ label: "To backers", value: fmtAsset(r.refundedToBackers, r.asset), icon: "💌", kind: "green", tip: "Refunds claimed" }),
        stat({ label: "Tranches", value: `${r.tranchesVested}/${r.tranches}`, icon: "🧱", tip: "Vested now, of all (milestones included)" }),
        stat({ label: "Promises broken", value: `${r.breachedNow}/${r.covenants}`, icon: "💔", kind: r.breachedNow ? "red" : "", tip: "Broken this second; flagged ones wait for confirmation" }),
        stat({ label: "Tightest promise", value: BigInt(r.tightestHeadroomBps) > 10n ** 30n ? "—" : `${Number(r.tightestHeadroomBps) >= 0 ? "+" : ""}${(Number(r.tightestHeadroomBps) / 100).toFixed(2)}%`, icon: "📏", tip: "How far the closest promise is above (or below) its line" }),
      ),
      h("small.dim", `Promise 1 watches ${assetName(first.id)}: ${fmtAmount(first.held, 18, 0)} held by ${first.holders.length} named wallet${first.holders.length === 1 ? "" : "s"}, measured against ${fmtAmount(first.supply, 18, 0)} (the smaller of the supply now and at filing).`),
    );
    return true;
  };
  const trust = live(async () => {
    const [c, mine, he, hs] = await Promise.all([view("RugEscrowViewFacet", "rugEscrowConfig"), view("RugEscrowViewFacet", "rugEscrowsOf", [me()]), view("RugEscrowViewFacet", "rugEscrowHeld", [ETH]), view("RugEscrowViewFacet", "rugEscrowHeld", [SEND])]);
    return h("div.stack", h("blockquote.pl-rugEscrow-trust", { "data-tip": "rugEscrowConfig.trustModel: what the office can and cannot prove" }, c.trustModel), h("small.dim", `You filed ${mine.length} launch${mine.length === 1 ? "" : "es"}. The office holds ${fmtEth(he)} and ${fmtSend(hs, 0)} in all (rugEscrowHeld).`));
  });
  return station({
    icon: "📋",
    title: "The report desk",
    desc: "One launch at a glance: what its escrow still locks, what it paid, and how its promises stand this second.",
    children: [trust, h("label.field", "File #", pick), out],
    actions: [verb("Print the report", "rugEscrowLaunchReport and rugEscrowCovenant: the file's escrow and promises, measured now", show, { icon: "🖨️", kind: "ghost", fn: ["RugEscrowViewFacet.rugEscrowLaunchReport", "RugEscrowViewFacet.rugEscrowCovenant"], xp: 5, done: "Report printed" })],
  });
}

// --- owner's desk -------------------------------------------------------------------------------------------
function ownersDesk() {
  const owner = "Only the diamond's owner may; anyone else is refused.";
  const fee = h("input", { type: "number", min: 0, max: 10, step: "any", value: "0", "aria-label": "Release fee %", "data-tip": "Fee on releases to teams, for files opened from now on: 0% to 10%" });
  const cfg = live(async () => {
    const c = await view("RugEscrowViewFacet", "rugEscrowConfig");
    return h("p.dim", `Openings ${c.openingsEnabled ? "open" : "closed"} · release fee ${pct(c.cleanFeeBps)} (at most ${pct(c.maxCleanFeeBps)}) · windows ${span(Number(c.minWindow))} to ${span(Number(c.maxWindow))} · cure window ${span(Number(c.cureWindow))}, a cure kept ${span(Number(c.cureHold))} after it, split within ${span(Number(c.rootWindow))}, claims for ${span(Number(c.claimWindow))}.`);
  });
  return station({
    icon: "👑",
    title: "The head notary's desk",
    desc: "The owner never touches a file's money. They can only close the office to new files and set the fee future files snapshot.",
    children: [cfg, h("label.field", "Release fee %", fee), presets(fee, [["0%", "0"], ["1%", "1"], ["10%", "10"]])],
    actions: [
      verb("Open or close the office", `rugEscrowSetOpenings: flips whether new launches may file. Live files carry on either way. ${owner}`, async () => {
        const c = await view("RugEscrowViewFacet", "rugEscrowConfig");
        return sendAs("RugEscrowFacet", "rugEscrowSetOpenings", [!c.openingsEnabled], { label: `${c.openingsEnabled ? "Close" : "Open"} the escrow office` });
      }, { icon: "🚪", kind: "gold", fn: "RugEscrowFacet.rugEscrowSetOpenings", xp: 10, done: "The office's door changed" }),
      verb("Set the release fee", `rugEscrowSetCleanFee: the fee on releases to teams, for files opened from now on (never on refunds). ${owner}`, () => {
        const v = Number(fee.value);
        if (!Number.isFinite(v) || v < 0) throw refuse("Type a percentage.");
        return sendAs("RugEscrowFacet", "rugEscrowSetCleanFee", [BigInt(Math.round(v * 100))], { label: "Set the release fee" });
      }, { icon: "💰", kind: "gold", fn: "RugEscrowFacet.rugEscrowSetCleanFee", xp: 10, done: "Fee set" }),
      verb("Sweep strays", `rugEscrowSweepStranded: sends ETH that reached the office's escrow outside any file to you (refused when there is none). ${owner}`, () => sendAs("RugEscrowFacet", "rugEscrowSweepStranded", [ETH, me()], { label: "Sweep the office's strays" }), { icon: "🧹", kind: "ghost", fn: "RugEscrowFacet.rugEscrowSweepStranded", xp: 5, done: "Strays swept" }),
      verb("Count the files", "rugEscrowCount: how many launches were ever filed", async () => (await view("RugEscrowViewFacet", "rugEscrowCount"), true), { icon: "🔢", kind: "ghost", fn: "RugEscrowViewFacet.rugEscrowCount", xp: 2, done: "Counted" }),
    ],
  });
}
