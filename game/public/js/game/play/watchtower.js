// The Watchtower: the world's own status view and its defences. Rugger (the
// villain) hangs around it.
//   The lookout         the Send diamond at a glance: who holds its crown, what it serves, what's paused, the chain
//   The alarm bell      Rug Raids: Rugger tries a hostile move, the contracts refuse it
//   The lever room      AdminFacet's pause switch for every building (adminSetPaused / adminIsPaused)
//   The treasury gate   where module fees and penalties go (adminSetTreasury / adminTreasury)
// Pause keys are the bytes32 names the facets check: "ledger", "kingdoms.<id>", "farms.<id>", "frontier.<id>".
// The levers and the treasury are the Send diamond owner's (on the testnet, its
// keeper, not the player): anyone may try, and the diamond refuses anyone else.
// For the owner, a pause or a new treasurer on the shared world asks first.
import { C, NET, ZeroAddress, call, chainTime, ethAmount, fmtAmount, iface, nameOf, short } from "../../chain.js";
import { explorerLink } from "../../net.js";
import { CAST, G, act, castOf, fnId, me, moduleKey, quietly, raidMoves, sendAs, view } from "../../game.js";
import { mustConfirm, ownsWorld } from "../../screens/forge.js";
import { P, master, mastered } from "../../state.js";
import { SFX } from "../../sfx.js";
import { clear, h, toast } from "../../ui.js";
import { isOwner, live as kitLive, refuse } from "../../screens/kit.js";
import { flyTo, floatText, shake } from "../../engine/juice.js";
import { LOCATIONS, placeOf as placeIdOf } from "../../engine/locations.js";
import { byArea } from "../../meta/area.js";
import { castPicker, grid, rewards, say, stage, stat, station, useCss, verb } from "../../engine/ui-game.js";
import { sameText as same, sleep } from "../../helpers.js";

/** A station readout that redraws itself: its reads never count as the player's (game.js quietly). */
const live = (draw, tag) => kitLive(quietly(draw), tag);

const RUGGER = 2;
/** bytes32("text"), as the facets name their modules. */
const bytes32 = (text) => "0x" + [...new TextEncoder().encode(text)].map((b) => b.toString(16).padStart(2, "0")).join("").padEnd(64, "0");
/** The pause key a module's facets check (LibGuard.enforceNotPaused); the Card Museum has none. */
const keyOf = moduleKey;
// a module's building: its own id, or (Send Town) the place that names it as its module
const placeOf = (id) => LOCATIONS[id] ?? Object.values(LOCATIONS).find((l) => l.mod === id);
const levers = () => (C.world?.modules ?? []).filter((m) => P.world.modules[m.id] && keyOf(m)).map((m) => ({ m, key: keyOf(m), loc: placeOf(m.id) }));
const PLAYBOOK = [
  ["cut his own facet", "✂️ Hostile cut"],
  ["make himself the heir", "📜 Self-nomination"],
  ["grab the crown", "👑 Crown grab"],
  ["renounce the crown", "💀 Renounce the crown"],
  ["pull your SEND", "🧲 Pull your SEND"],
  ["redirect the treasury", "💰 Treasury redirect"],
  ["pause the ledger", "⏸ Pause the ledger"],
];
const shortMove = (text) => PLAYBOOK.find(([k]) => text.includes(k))?.[1] ?? text;

let lastPaused = [];

export default {
  hostWho: RUGGER,
  host: () => (P.stats.raids ? `Heh. ${P.stats.raids} raid${P.stats.raids === 1 ? "" : "s"} and the Send diamond still says no. One of these days, Sender. One of these days.` : "Nice tower. Shame if somebody… tried a few things. Go on, ring the bell. I dare you."),
  intro: [
    { who: RUGGER, text: "Rugger. Pleased to meet you. I'm the reason this tower exists." },
    { who: RUGGER, text: "I'll try to sneak my own code into the Send diamond, grab its crown, pull your SEND, pause its buildings. Every try is a real transaction." },
    { act: "grin", text: `And every one of them gets refused${NET.testnet ? ": on the testnet the refusal is found before anything is sent, so my raids cost nobody a thing" : " on chain"}. Up here you can also see how the whole world stands: its crown, its buildings, its levers and its treasury.` },
  ],

  /** The badge: any building paused (every lever, read in one batch), or Rugger at the gates. */
  async ready() {
    if (!G.diamond || !P.world.modules.ledger) return null;
    const keys = levers().map((l) => l.key);
    const flags = await pausedFlags(keys, { quiet: true }).catch(() => []);
    const n = flags.filter(Boolean).length;
    if (n) return { count: n, text: `${n} building${n === 1 ? " is" : "s are"} paused: unpause at the Watchtower` };
    return null; // only real states raise a badge: a building left paused
  },

  play(root) {
    useCss("css/play/watchtower.css");
    if (!P.world.modules.ledger) {
      root.append(grid(lookout(), alarm()));
      return;
    }
    const g = grid(lookout(), alarm(), leverRoom(), treasury());
    g.classList.add("pl-watchtower-grid");
    root.append(g);
    return () => {
      if (lastPaused.length) toast(`⚠️ ${lastPaused.length} building${lastPaused.length === 1 ? " is" : "s are"} still paused: ${lastPaused.join(", ")}. Unpause ${lastPaused.length === 1 ? "it" : "them"} at the Watchtower.`, { kind: "gold", ms: 5200 });
    };
  },
};

// --- the lookout: the Send world at a glance ------------------------------------------------------------
function lookout() {
  const body = live(async () => {
    const keys = levers().map((l) => l.key);
    const [owner, pending, treasurer, time, flags, held] = await Promise.all([
      call(G.diamond, "OwnershipFacet", "owner"),
      call(G.diamond, "OwnershipFacet", "pendingOwner"),
      P.world.modules.ledger ? call(G.diamond, "AdminFacet", "adminTreasury").catch(() => null) : null,
      chainTime(),
      P.world.modules.ledger ? pausedFlags(keys, { quiet: true }).catch(() => null) : [],
      P.world.modules.ledger ? call(G.diamond, "LedgerFacet", "ledgerSendToken").catch(() => null) : null,
    ]);
    const fns = G.facets.reduce((n, f) => n + f.selectors.length, 0);
    const mods = Object.keys(P.world.modules).length;
    const paused = flags ? keys.filter((_, i) => flags[i]) : null;
    const pausedNames = paused ? paused.map((k) => levers().find((l) => l.key === k)?.loc?.name ?? k) : [];
    const mine = same(owner, me());
    const link = explorerLink("address", G.diamond);
    const crown = owner === ZeroAddress ? "nobody: sealed forever" : mine ? "you" : nameOf(owner);
    return h(
      "div.stack",
      h(
        "div.pl-watchtower-stats",
        stat({ label: "Functions", value: fns.toLocaleString("en-US"), icon: "✨", kind: "ice", tip: "Every selector the Send diamond's loupe lists (facets())" }),
        stat({ label: "Facets", value: G.facets.length, icon: "🗄️", tip: "The facet contracts behind it (facetAddresses())" }),
        stat({ label: "Buildings", value: mods, icon: "🏛️", tip: "World modules in the diamond, from the world's manifest" }),
        stat({ label: "Paused", value: paused ? paused.length : "—", icon: paused?.length ? "⏸" : "▶", kind: paused?.length ? "red" : "green", tip: paused?.length ? `adminIsPaused is true for: ${pausedNames.join(", ")}` : "adminIsPaused is false for every building's key" }),
      ),
      rewards([
        { icon: "💎", text: `The Send diamond ${short(G.diamond)}`, kind: "ice" },
        { icon: "👑", text: `owner(): ${crown}`, kind: mine ? "green" : "" },
        !same(pending, ZeroAddress) ? { icon: "📜", text: `pendingOwner(): ${nameOf(pending)}`, kind: "ice" } : null,
        treasurer ? { icon: "💰", text: `adminTreasury(): ${same(treasurer, owner) ? "the owner" : nameOf(treasurer)}` } : null,
        held ? { icon: "🪙", text: `the vault holds ${fmtAmount(held[1] ?? 0n, 18, 0)} $SEND` } : null,
        { icon: "🧱", text: `${NET.name} · block #${time.block.toLocaleString("en-US")} · ${new Date(time.time * 1000).toLocaleTimeString("en-US")}` },
      ]),
      link ? h("a.btn.btn-ghost.btn-sm", { href: link, target: "_blank", rel: "noopener", "data-tip": "The Send diamond on the testnet's block explorer: every transaction anyone sends it" }, "🔭 See it on the explorer ↗") : null,
      say(RUGGER, mine ? "You hold the crown? Then every lever up here is yours. Careful: everyone plays this world." : `${crown} holds the crown. Not you, and not me. Yet.`),
    );
  });
  const look = verb("Look out over Sendy Universe", "Reads Sendy Universe's status yourself: who wears the crown and who is heir (owner, pendingOwner), where the fees go (adminTreasury) and every building's pause switch (adminIsPaused). Free reads, nothing is sent.", async () => {
    const [owner, pending, treasurer] = await Promise.all([view("OwnershipFacet", "owner"), view("OwnershipFacet", "pendingOwner"), P.world.modules.ledger ? view("AdminFacet", "adminTreasury") : null]);
    const flags = P.world.modules.ledger ? await pausedFlags(levers().map((l) => l.key)) : [];
    body.redraw();
    return { owner, pending, treasurer, paused: flags.filter(Boolean).length };
  }, { icon: "🔭", kind: "ghost", fn: ["OwnershipFacet.owner", "OwnershipFacet.pendingOwner", "AdminFacet.adminTreasury", "AdminFacet.adminIsPaused"], done: "Sendy Universe, at a glance", sound: "magic", float: (r) => `${r.paused} paused`, floatKind: "info" });
  return station({
    icon: "🔭",
    title: "The lookout",
    desc: "The whole Send world from the top of the tower: who wears the Send diamond's crown, how many functions and buildings it serves, what's paused, where fees go, and the chain's own clock. All read live from the diamond.",
    wide: true,
    children: [body],
    actions: [look],
  });
}

// --- the alarm bell: Rug Raids ----------------------------------------------------------------------
function alarm() {
  const field = stage({ height: 220, cls: "pl-watchtower-field" });
  const tower = h("div.pl-watchtower-tower", { "aria-hidden": "true" }, h("span.pl-watchtower-keep", "🗼"), h("span.pl-watchtower-shield", "🛡️"));
  const rugger = h("div.pl-watchtower-rugger", { "aria-hidden": "true" }, CAST[RUGGER].emoji);
  const banner = h("div.pl-watchtower-banner", { "aria-live": "polite" }, "All quiet on the walls.");
  field.append(tower, rugger, banner);
  let choice = -1; // -1: Rugger chooses
  const moves = raidMoves();
  const pick = h("div.presets", { role: "radiogroup", "aria-label": "Rugger's move" });
  const drawPick = () => clear(pick, [[-1, "🎲 Rugger's choice", "Rugger picks one of his moves at random"], ...moves.map((m, i) => [i, shortMove(m.text), m.text])].map(([i, label, tip]) => h("button.chip.btnlike", { type: "button", role: "radio", "aria-checked": String(i === choice), "aria-pressed": String(i === choice), "data-tip": tip, onclick: () => ((choice = i), SFX.play("select"), drawPick()) }, label)));
  drawPick();
  const log = live(() => {
    const raids = P.feed.filter((f) => String(f.label ?? "").startsWith("🦹")).slice(0, 4);
    const firstLine = (t) => String(t ?? "reverted").split(/(?<=\.)\s/)[0];
    return h(
      "div.stack",
      h("div.pl-watchtower-stats", stat({ label: "Raids fended off", value: P.stats.raids.toLocaleString("en-US"), icon: "🛡️", kind: "green", tip: "Every raid the contracts refused" }), stat({ label: "Rugger's moves", value: moves.length, icon: "🦹", kind: "red", tip: "Hostile transactions Rugger knows" })),
      raids.length
        ? h("ol.pl-watchtower-log", raids.map((f) => h(`li${f.ok === false ? "" : ".is-through"}`, h("span", { "aria-hidden": "true" }, f.ok === false ? "✋" : "⚠️"), h("div", h("b", f.label.replace(/^🦹\s*/, "")), h("small", { "data-tip": f.error ?? "" }, f.ok === false ? `refused: ${firstLine(f.error)}` : "went through!")), h("small.mute.mono", f.block ? `#${f.block}` : ""))))
        : h("p.dim", "No raids yet. Ring the bell."),
    );
  });
  const bell = verb("Ring the alarm", `Rugger tries one dirty trick for real, and the Send diamond turns him away: a hostile diamondCut, transferOwnership, acceptOwnership, renounceOwnership, transferFrom, adminSetTreasury or adminSetPaused${NET.testnet ? ", each checked and refused before anything is sent (free)" : ", mined and reverted"}.`, async () => {
    const [owner, pending] = await Promise.all([view("OwnershipFacet", "owner"), view("OwnershipFacet", "pendingOwner")]);
    if (same(owner, C.accounts[RUGGER]) || same(pending, C.accounts[RUGGER])) throw refuse("Rugger holds (or is heir to) the Send diamond's crown! Only its keeper can set that right, at Crown Hall's Owner's desk.");
    const m = choice >= 0 ? moves[choice] : moves[(Math.random() * moves.length) | 0];
    clear(banner, `🚨 ${m.text}…`);
    field.classList.remove("is-blocked");
    field.classList.add("is-charging");
    SFX.play("launch");
    await sleep(520);
    try {
      await m.run();
    } catch (e) {
      P.stats.raids++;
      field.classList.remove("is-charging");
      field.classList.add("is-blocked");
      clear(banner, `🛡️ Refused: ${e.decoded?.name ?? "reverted"}`);
      shake(field, 8, 360);
      field.fx.burst(30, 50, { kind: "sparks", count: 26 });
      field.fx.text(55, 35, `✋ ${e.decoded?.name ?? "Reverted"}`, { kind: "loss", big: true });
      setTimeout(() => field.classList.remove("is-blocked"), 1400);
      throw e;
    }
    field.classList.remove("is-charging");
    clear(banner, "⚠️ That one went through!");
    return true;
  }, { icon: "🔔", big: true, kind: "danger", step: "raid", expectRevert: true, revertText: "Raid blocked", xp: 35, quest: "raid", feature: "raid", done: "Rug raid" });
  return station({
    icon: "🔔",
    title: "The alarm bell",
    desc: `Rugger tries one dirty trick, for real, from his own account. The Send diamond checks who's asking and turns him away. Pick his trick, or let him choose. (${NET.testnet ? "Each is checked first and refused before it is ever broadcast, so it costs nothing." : "Each is a mined transaction that reverts."})`,
    wide: true,
    glow: !mastered("raid"),
    children: [h("div.pl-watchtower-alarm", field, log), pick],
    actions: [bell],
  });
}

// --- the lever room: pause switches ---------------------------------------------------------------
/**
 * adminIsPaused for many keys in ONE JSON-RPC batch (one round trip instead of
 * thirty: the chain answers each eth_call, the page just asks them together).
 */
async function pausedFlags(keys, { quiet = false } = {}) {
  const ai = iface("AdminFacet");
  const body = keys.map((k, i) => ({ jsonrpc: "2.0", id: i + 1, method: "eth_call", params: [{ from: me(), to: G.diamond, data: ai.encodeFunctionData("adminIsPaused", [bytes32(k)]) }, "pending"] }));
  try {
    const res = await (await fetch(NET.rpcPath, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })).json();
    if (!Array.isArray(res)) throw new Error("no batch");
    const byId = new Map(res.map((r) => [r.id, r]));
    const flags = keys.map((_, i) => {
      const r = byId.get(i + 1);
      if (!r || r.error) throw new Error(r?.error?.message ?? "missing answer");
      return ai.decodeFunctionResult("adminIsPaused", r.result)[0];
    });
    if (!quiet && G.acting > 0 && !G.quiet) master(fnId("AdminFacet", "adminIsPaused"), null, 2); // only inside the player's own action, like view()
    return flags;
  } catch {
    return Promise.all(keys.map((k) => (quiet ? call(G.diamond, "AdminFacet", "adminIsPaused", [bytes32(k)]) : view("AdminFacet", "adminIsPaused", [bytes32(k)]))));
  }
}

function leverRoom() {
  const list = levers();
  const state = new Map(); // key -> paused, as last read from the chain
  const els = new Map();
  const sum = h("div.pl-watchtower-sum");
  const nameOfKey = (k) => {
    const l = list.find((x) => x.key === k);
    return l?.loc?.name ?? l?.m.title ?? k;
  };
  const paint = (k) => {
    const b = els.get(k);
    const paused = state.get(k);
    if (!b || paused === undefined) return;
    b.classList.toggle("is-paused", paused);
    b.setAttribute("aria-pressed", String(paused));
    b.querySelector("small").textContent = paused ? "PAUSED" : "running";
    b.dataset.tip = `${nameOfKey(k)} is ${paused ? "PAUSED" : "running"}. adminSetPaused(bytes32("${k}"), ${!paused}): ${paused ? "unpause it" : "pause it: it refuses new deposits, trades and mints; exits stay open"}. Only the diamond's owner may.`;
  };
  const paintSum = () => {
    const paused = list.filter((l) => state.get(l.key));
    lastPaused = paused.map((l) => nameOfKey(l.key));
    clear(sum, rewards([{ icon: "🟢", text: `${list.length - paused.length} running`, kind: "green" }, paused.length ? { icon: "🔴", text: `${paused.length} paused: ${lastPaused.join(", ")}` } : { icon: "✨", text: "nothing paused", kind: "ice" }]));
    sum.closest(".station")?.classList.toggle("station-glow", paused.length > 0);
  };
  let run = 0;
  const refresh = async (o) => {
    const mine = ++run;
    const flags = await pausedFlags(list.map((l) => l.key)).catch(() => null);
    if (!flags || mine !== run) return;
    list.forEach((l, i) => state.set(l.key, flags[i]));
    list.forEach((l) => paint(l.key));
    paintSum();
  };
  const pull = (l, b) =>
    act(`${nameOfKey(l.key)}: lever pulled`, async () => {
      const now = await view("AdminFacet", "adminIsPaused", [bytes32(l.key)]);
      if (!now && ownsWorld() && NET.testnet) await mustConfirm({ title: `Pause ${nameOfKey(l.key)} for everyone?`, lines: [`adminSetPaused(bytes32("${l.key}"), true) on the Send diamond: ${nameOfKey(l.key)} stops taking new deposits, trades and mints for every player until you pull the lever back.`, "Withdrawals and exits stay open."], ok: "Pause it" });
      await sendAs("AdminFacet", "adminSetPaused", [bytes32(l.key), !now], { label: `${now ? "Unpause" : "Pause"} ${nameOfKey(l.key)}` });
      run++; // a read already in flight is older than this
      state.set(l.key, await view("AdminFacet", "adminIsPaused", [bytes32(l.key)]));
      paint(l.key);
      paintSum();
      b.classList.remove("is-flipped");
      void b.offsetWidth;
      b.classList.add("is-flipped");
      floatText(b, state.get(l.key) ? "⏸ PAUSED" : "▶ RUNNING", { kind: state.get(l.key) ? "loss" : "gain" });
      return true;
    }, { near: b, xp: 5, sound: "toggle" });
  const groups = byArea(list, (l) => placeIdOf(l.m.id) ?? l.m.id).filter(([, ls]) => ls.length);
  const board = h(
    "div.stack",
    sum,
    groups.map(([r, ls]) =>
      h(
        "div.pl-watchtower-region",
        h("div.pl-watchtower-region-h", r),
        h(
          "div.pl-watchtower-levers",
          ls.map((l) => {
            const b = h(
              "button.pl-watchtower-lever",
              { type: "button", "data-fn": "AdminFacet.adminSetPaused", "data-key": l.key, "aria-pressed": "false", "data-tip": `${nameOfKey(l.key)}: adminSetPaused(bytes32("${l.key}"), on/off). Only the Send diamond's owner may.` },
              h("span.pl-watchtower-lever-art", { "aria-hidden": "true" }, h("i")),
              h("span.pl-watchtower-lever-name", h("span", { "aria-hidden": "true" }, l.loc?.emoji ?? "🏛️"), " ", nameOfKey(l.key)),
              h("small", "…"),
            );
            b.addEventListener("click", () => pull(l, b));
            els.set(l.key, b);
            return b;
          }),
        ),
      ),
    ),
  );
  refresh();
  G.refreshers.add(refresh);

  const unpauseAll = verb("Unpause everything", "Turns every paused building back on: reads adminIsPaused for each and calls adminSetPaused(key, false) where needed. Only the owner may.", async () => {
    const flags = await pausedFlags(list.map((l) => l.key));
    const paused = list.filter((_, i) => flags[i]);
    if (!paused.length) throw refuse("Nothing is paused: every building is running.");
    for (const l of paused) await sendAs("AdminFacet", "adminSetPaused", [bytes32(l.key), false], { label: `Unpause ${nameOfKey(l.key)}` });
    return paused.length;
  }, { icon: "▶️", kind: "primary", fn: ["AdminFacet.adminSetPaused", "AdminFacet.adminIsPaused"], xp: 10, sound: "unlock", done: "Every building is running", float: (n) => `▶ ${n} unpaused`, floatKind: "gain" });
  const drill = verb("Pause drill on the Ledger", "Pauses the Ledger, shows a small ETH deposit bouncing off it, then turns it back on. Three transactions: adminSetPaused(\"ledger\", true), ledgerDepositEth (ModulePaused), adminSetPaused(\"ledger\", false). Never left paused.", async () => {
    const k = bytes32("ledger");
    let paused = false;
    try {
      await sendAs("AdminFacet", "adminSetPaused", [k, true], { label: "Drill: pause the Ledger" });
      paused = true;
      state.set("ledger", true);
      paint("ledger");
      let bounced = null;
      try {
        await sendAs("LedgerFacet", "ledgerDepositEth", [], { value: ethAmount(0.001), onChain: true, label: "Drill: deposit ETH while the Ledger is paused" });
      } catch (e) {
        bounced = e.decoded?.text ?? e.message;
        const lv = els.get("ledger");
        if (lv) floatText(lv, "✋ ModulePaused", { kind: "loss", big: true });
      }
      return bounced;
    } finally {
      if (paused) await sendAs("AdminFacet", "adminSetPaused", [k, false], { label: "Drill: unpause the Ledger" });
    }
  }, { icon: "🧯", kind: "gold", fn: "AdminFacet.adminSetPaused", xp: 25, sound: "shield", done: "Drill complete: the Ledger is running again", after: (bounced, b) => floatText(b, bounced ? "deposit bounced, then unpaused" : "the deposit went through?!", { kind: bounced ? "info" : "loss", big: true }) });
  const sneak = verb("Rugger sneaks in", "Rugger yanks a lever. Only the owner may pull them, so it won't budge (adminSetPaused from his account: NotContractOwner).", async () => {
    const l = list[(Math.random() * list.length) | 0];
    try {
      return await sendAs("AdminFacet", "adminSetPaused", [bytes32(l.key), true], { from: C.accounts[RUGGER], onChain: true, label: `🦹 Raid: pause ${nameOfKey(l.key)}` });
    } catch (e) {
      P.stats.raids++;
      const lever = els.get(l.key);
      if (lever) {
        lever.classList.remove("is-rattled");
        void lever.offsetWidth;
        lever.classList.add("is-rattled");
        floatText(lever, "🦹 ✋", { kind: "loss", big: true });
      }
      throw e;
    }
  }, { icon: "🦹", kind: "danger", expectRevert: true, revertText: "The lever won't budge", xp: 20, quest: "raid", feature: "raid", done: "Rugger sneaks in" });
  return station({
    icon: "🎚️",
    title: "The lever room",
    desc: "One lever per building. Pull one down and that building stops taking new deposits, trades and mints, while withdrawals and exits stay open. Red means paused; never leave one down. (AdminFacet.adminSetPaused(module, paused).)",
    wide: true,
    tags: [isOwner() ? { text: "👑 Your levers", kind: "green" } : { text: "👑 owner only", kind: "red", tip: "Only the Send diamond's owner may pull the levers: adminSetPaused refuses anyone else. Anyone may read them." }],
    children: [board, say(RUGGER, "Ooh, levers. Just let me try one. Just one…")],
    // the drill pauses the shared Ledger for a moment and costs three signatures: practice chain only
    actions: [unpauseAll, NET.testnet || NET.visitor ? null : drill, sneak],
  });
}

// --- the treasury gate --------------------------------------------------------------------------------
function treasury() {
  let pickI = 4;
  const portrait = h("div.pl-watchtower-vault");
  const body = live(async () => {
    const [t, owner] = await Promise.all([view("AdminFacet", "adminTreasury"), view("OwnershipFacet", "owner")]);
    const i = castOf(t);
    clear(portrait, h("span.pl-watchtower-vault-face", { "aria-hidden": "true" }, i >= 0 ? CAST[i].emoji : "🏛️"), h("b", i >= 0 ? CAST[i].name() : nameOf(t)), h("small.mono", short(t)));
    return h("div.stack", portrait, h("p.dim", same(t, owner) ? "adminTreasury() is the owner: with no treasury set, fees go to whoever wears the crown." : `adminTreasury() is ${nameOf(t)}: module fees and penalties are paid there.`));
  });
  const picker = castPicker({ value: pickI, skip: [RUGGER], onPick: (i) => (pickI = i), label: "Treasurer" });
  return station({
    icon: "💰",
    title: "The treasury gate",
    desc: "Where every building's fees and penalties go. The owner picks a treasurer, or sends them back to the crown. (adminTreasury and adminSetTreasury; address(0) means the owner.)",
    children: [body, h("small.mute", "Name a treasurer"), picker],
    actions: [
      verb("Appoint the treasurer", "Fees from every building go to them from now on. Only the Send diamond's owner may (adminSetTreasury(address)).", async () => {
        if (ownsWorld() && NET.testnet) await mustConfirm({ title: `Send every fee to ${CAST[pickI].name()}?`, lines: [`adminSetTreasury(${nameOf(C.accounts[pickI])}) on the Send diamond: every building's fees and penalties go to them from now on, for every player's moves.`], ok: "Appoint them" });
        return sendAs("AdminFacet", "adminSetTreasury", [C.accounts[pickI]], { label: `Appoint ${CAST[pickI].name()} treasurer` });
      }, {
        icon: "🗝️", kind: "gold", fn: "AdminFacet.adminSetTreasury", xp: 15, sound: "coins", done: "A new treasurer holds the keys",
        after: (r, b) => flyTo(b, portrait, { icon: "🪙", count: 8 }),
      }),
      verb("Back to the owner", "Fees go to whoever wears the crown again (adminSetTreasury(address(0)))", () => sendAs("AdminFacet", "adminSetTreasury", [ZeroAddress], { label: "Treasury back to the owner" }), { icon: "↩️", kind: "ghost", fn: ["AdminFacet.adminSetTreasury", "AdminFacet.adminTreasury"], xp: 5, sound: "coins", done: "The treasury follows the crown again", after: (r, b) => flyTo(b, portrait, { icon: "🪙", count: 6 }) }),
      verb("Rugger redirects it", "Rugger tries to send every fee to himself. Only the owner may, so the diamond refuses (adminSetTreasury from his account)", async () => {
        try {
          return await sendAs("AdminFacet", "adminSetTreasury", [C.accounts[RUGGER]], { from: C.accounts[RUGGER], onChain: true, label: "🦹 Raid: adminSetTreasury" });
        } catch (e) {
          P.stats.raids++;
          shake(portrait, 6, 320);
          floatText(portrait, "🦹 ✋", { kind: "loss", big: true });
          throw e;
        }
      }, { icon: "🦹", kind: "danger", expectRevert: true, revertText: "The gate holds", xp: 15, quest: "raid", feature: "raid", done: "Rugger redirects the treasury" }),
    ],
  });
}
