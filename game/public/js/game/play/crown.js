// Crown Hall: whoever holds a diamond's crown can cut it. Sendy is the heir.
// The Send diamond's crown belongs to its keeper (on the testnet, the
// deployer), so the two-step crown is played on the player's own pocket
// diamond, which every player can forge in one transaction.
//   The throne          your pocket diamond's owner() and pendingOwner(): lend the crown to Sendy, bring it home
//   The realm's crown   who wears the Send diamond's crown, and (👑 owner only) its keeper's desk
//   The royal lineage   every OwnershipTransferStarted / OwnershipTransferred a diamond ever emitted
//   The legend vault    your pocket diamonds: forge a legendary one (ImmutableSend) whose core can never
//                       be removed, and seal one forever (renounceOwnership)
// Pocket moves go through game.js pocketSend, which never targets the Send diamond.
import { C, FacetCutAction, NET, ZeroAddress, call, decodeLog, iface, loupe, nameOf, rpc, short } from "../../chain.js";
import { CAST, G, castOf, forgePocket, me, pocket, pocketSend, pockets, quietly, sendAs, view } from "../../game.js";
import { P, master, mastered, save } from "../../state.js";
import { SFX } from "../../sfx.js";
import { clear, h } from "../../ui.js";
import { live as kitLive, refuse } from "../../screens/kit.js";
import { mustConfirm, ownsWorld } from "../../screens/forge.js";
import { flash, floatText, pulse, reveal, shake } from "../../engine/juice.js";
import { Story } from "../../engine/story.js";
import { castPicker, grid, rewards, say, station, useCss, verb } from "../../engine/ui-game.js";
import { sameText as same } from "../../helpers.js";

/** A station readout that redraws itself: its reads never count as the player's (game.js quietly). */
const live = (draw, tag) => kitLive(quietly(draw), tag);

const SENDY = 1;
const RUGGER = 2;
const DEAD = "0x000000000000000000000000000000000000dEaD";
/** Who forged the pocket diamond: its crown's home. */
const HOME = () => pocket()?.by ?? me();
const face = (addr) => {
  const i = castOf(addr);
  if (same(addr, ZeroAddress)) return { emoji: "∅", name: "nobody", i: -1 };
  if (same(addr, DEAD)) return { emoji: "💀", name: "a mistyped address", i: -1 };
  if (same(addr, me())) return { emoji: CAST[0].emoji, name: "you", i: 0 };
  return i >= 0 ? { emoji: CAST[i].emoji, name: CAST[i].name(), i } : { emoji: "❔", name: nameOf(addr), i: -1 };
};
const selOf = (contract, fn) => iface(contract).getFunction(fn).selector;
/** A pocket diamond's owner and heir (plain reads: they never count in the Codex). */
const crownOf = async (addr) => Promise.all([call(addr, "OwnershipFacet", "owner"), call(addr, "OwnershipFacet", "pendingOwner")]);

/** A small cut gem for a pocket diamond: one face per function its loupe lists (gold = compiled into the diamond). */
function pocketGem(facets, sealed) {
  const NS = "http://www.w3.org/2000/svg";
  const s = (tag, attrs = {}) => {
    const el = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
    return el;
  };
  const faces = facets.flatMap((f) => f.selectors.map((sel) => ({ sel, group: f.group, label: f.label })));
  const svg = s("svg", { viewBox: "0 0 120 120", role: "img", "aria-label": `${faces.length} functions${sealed ? ", sealed" : ""}` });
  const n = Math.max(1, faces.length);
  const step = (Math.PI * 2) / n;
  faces.forEach((f, i) => {
    const a0 = -Math.PI / 2 + i * step, a1 = a0 + step, sh = step * 0.3;
    const pts = [[20, a0], [54, a0 + sh], [54, a1 + sh], [20, a1]].map(([r, a]) => `${(60 + r * Math.cos(a)).toFixed(1)},${(60 + r * Math.sin(a)).toFixed(1)}`).join(" ");
    const fill = sealed ? `hsl(0 0% ${38 + (i % 2) * 8}%)` : f.group === "immutable" ? "hsl(46 100% 66%)" : `hsl(${195 + (i % 3) * 6} 62% ${62 - (i % 2) * 8}%)`;
    const poly = s("polygon", { points: pts, fill, class: "pl-crown-face-poly" });
    const t = s("title");
    t.textContent = `${C.selectors.get(f.sel)?.signature ?? f.sel} · ${f.label}`;
    poly.append(t);
    svg.append(poly);
  });
  const oct = Array.from({ length: 8 }, (_, i) => {
    const a = -Math.PI / 2 + (i * Math.PI) / 4 + Math.PI / 8;
    return `${(60 + 20 * Math.cos(a)).toFixed(1)},${(60 + 20 * Math.sin(a)).toFixed(1)}`;
  }).join(" ");
  svg.append(s("polygon", { points: oct, class: "pl-crown-table" }));
  return svg;
}

export default {
  hostWho: SENDY,
  host: async () => {
    const pk = pocket();
    if (!pk) return "This is Crown Hall. The Send diamond's crown belongs to its keeper, so we play the crown on a diamond of your own. Forge your pocket diamond and lend me its crown?";
    const [owner, pending] = await crownOf(pk.addr);
    if (!same(owner, HOME())) return `I'm keeping your pocket diamond's crown warm${same(owner, C.accounts[SENDY]) ? "" : ` (well, ${face(owner).name} is)`}. Nobody else can cut it while it's away. Let's bring it home.`;
    if (!same(pending, ZeroAddress)) return `${face(pending).name} is nominated. Nothing has moved yet: the crown moves only when the heir accepts.`;
    return "The crown moves in two steps here: the owner nominates, the heir accepts. Lend me your pocket diamond's crown for a moment?";
  },
  intro: [
    { who: SENDY, text: "Whoever holds a diamond's crown can change it: cut it, and on the Send diamond, pause its buildings and choose its treasury. So a crown never moves by accident." },
    { who: SENDY, text: "Handing it over takes two steps: you name an heir, and nothing changes until the heir says yes. A typo just sits there, never saying yes. (transferOwnership, then acceptOwnership.)" },
    { who: SENDY, text: "The Send diamond's crown is its keeper's, so we practice on your own pocket diamond. In the vault below you can forge a legendary one with a core nobody can remove, and seal one forever." },
  ],

  /** Only real states raise a badge: your pocket crown waiting to come home. */
  async ready() {
    const pk = pocket();
    if (!pk) return null;
    const [owner, pending] = await crownOf(pk.addr).catch(() => [null, null]);
    if (!owner) return null;
    if (same(pending, HOME()) && !same(owner, HOME())) return { count: 1, text: "You're named heir to your pocket diamond: take the crown home" };
    if (!same(owner, HOME()) && castOf(owner) > 0) return { count: 1, text: `${face(owner).name} has your pocket diamond's crown: ask for it back` };
    return null;
  },

  play(root) {
    useCss("css/play/crown.css");
    const g = grid(throne(), realmCrown(), lineage(), vault());
    g.classList.add("pl-crown-grid");
    root.append(g);
  },
};

// --- the throne: your pocket diamond's two-step crown -----------------------------------------
function throne() {
  let heir = SENDY; // a cast index, or "dead" for the mistyped address
  const heirAddr = () => (heir === "dead" ? DEAD : C.accounts[heir]);
  const room = h("div.pl-crown-room");
  let lastOwner = null;
  const scene = live(async () => {
    const pk = pocket();
    if (!pk) return h("div.pl-crown-emptyvault", h("span", { "aria-hidden": "true" }, "💠"), h("p.dim", "No pocket diamond yet. Forge one below: a Send diamond you own, built from the world's core facets in one transaction. Then its crown is yours to lend."));
    const [owner, pending] = await crownOf(pk.addr);
    const o = face(owner);
    const p = face(pending);
    const moved = lastOwner && !same(lastOwner, owner);
    lastOwner = owner;
    const hasHeir = !same(pending, ZeroAddress);
    const home = same(owner, HOME());
    const steps = [
      ["crown-nominate", "Nominate Sendy", mastered("crown-nominate")],
      ["crown-accept", "Sendy accepts", mastered("crown-accept")],
      ["crown-back", "Bring it home", mastered("crown-back")],
    ];
    const line = !home && !hasHeir
      ? `${o.name} wears your pocket diamond's crown. You can't cut or nominate now. ${o.i > 0 ? `Ask ${o.name} to name you heir.` : ""}`
      : !home && hasHeir
        ? `${p.name} is nominated. ${same(pending, HOME()) ? "Take the crown home: acceptOwnership." : "Only they can accept."}`
        : hasHeir
          ? `${p.name} is nominated, but you still wear the crown. Only ${p.name} can accept it.${p.i < 0 ? " Nobody can sign for that address, so it never will: cancel it." : ""}`
          : "The crown is home. Nominate an heir: transferOwnership only nominates, so nothing moves until they accept.";
    const out = h(
      "div.stack",
      h("small.mute", { "data-tip": pk.addr }, `💠 Your pocket diamond ${short(pk.addr)}`),
      h(
        "div.pl-crown-court",
        h("div.pl-crown-seat", { "data-tip": `owner(): ${nameOf(owner)} (${short(owner)})` }, h("div.pl-crown-crown", { "aria-hidden": "true" }, "👑"), h("div.pl-crown-face", o.emoji), h("b", o.name), h("small", "owner()")),
        h(`div.pl-crown-path${hasHeir ? ".is-waiting" : ""}`, { "aria-hidden": "true" }, h("i"), h("i"), h("i")),
        h(`div.pl-crown-seat.is-heir${hasHeir ? "" : ".is-empty"}`, { "data-tip": `pendingOwner(): ${hasHeir ? `${nameOf(pending)} (${short(pending)})` : "address(0): nobody is nominated"}` }, h("div.pl-crown-face", hasHeir ? p.emoji : "🪑"), h("b", hasHeir ? p.name : "no heir"), h("small", "pendingOwner()")),
      ),
      h("ol.pl-crown-steps", steps.map(([id, t, done]) => h(`li${done ? ".is-done" : ""}`, { "data-tip": done ? "Done" : "Still to do" }, done ? "✓ " : "", t))),
      say(SENDY, line),
    );
    if (moved) {
      setTimeout(() => {
        const c = room.querySelector(".pl-crown-crown");
        if (c) {
          pulse(c, 1.5);
          floatText(c, `👑 ${o.name}`, { kind: "crit", big: true });
        }
      }, 50);
    }
    return out;
  });
  room.append(scene);

  const picker = castPicker({ value: heir, skip: [0, RUGGER], onPick: (i) => ((heir = i), dead.setAttribute("aria-pressed", "false")), label: "Heir" });
  const dead = h("button.chip.btnlike", { type: "button", "aria-pressed": "false", "data-tip": "Nominate 0x…dEaD, an address nobody holds the key to: a typo. It can never accept, and you keep the crown.", onclick: () => { heir = "dead"; dead.setAttribute("aria-pressed", "true"); picker.querySelectorAll(".cast-chip").forEach((c) => c.setAttribute("aria-checked", "false")); SFX.play("select"); } }, "💀 A mistyped address");
  const pk = () => pocket()?.addr ?? null;

  const forge = verb("Make my diamond", "Deploys a Send diamond owned by you, in one transaction: its constructor reuses the world's Cut, Loupe and Ownership facets and DiamondInit. Its crown is yours.", () => forgePocket(), { icon: "💠", big: true, kind: "primary", xp: 30, feature: "pocket", sound: "build-complete", fx: "gems", done: "Your pocket diamond is forged", step: ["pocket", "crown-nominate", "crown-accept", "crown-back"], after: (p) => (reveal({ title: "Your pocket diamond", subtitle: short(p.addr), icon: "💠", rarity: "rare", note: "You wear its crown. Lend it to Sendy next." }), Story.check()) });

  const nominate = verb("Nominate the heir", "Names an heir to your pocket diamond. The crown stays with you until they accept. Only its owner may (transferOwnership(heir)).", () => pocketSend(pk(), "OwnershipFacet", "transferOwnership", [heirAddr()], { label: `Nominate ${nameOf(heirAddr())} heir to your pocket diamond` }), {
    icon: "📜", kind: "gold", fn: "OwnershipFacet.transferOwnership", step: "crown-nominate", xp: 20, feature: "crown-nominate", sound: "stamp", done: "Heir nominated",
    float: () => `📜 ${face(heirAddr()).name}`, floatKind: "info",
  });

  const accept = verb("The heir accepts", `The nominated heir says yes and puts on the crown. Only they can (acceptOwnership(), sent by the pendingOwner${NET.testnet ? "; the game signs for the cast from their own testnet wallets" : ""}).`, async () => {
    const [owner, pending] = await crownOf(pk() ?? refuseNoPocket());
    if (same(pending, ZeroAddress)) throw refuse("Nobody is nominated yet: nominate an heir first.");
    const p = face(pending);
    if (p.i < 0) throw refuse(`Nobody on this chain can sign for ${short(pending)} (${p.name}), so it will never accept. Cancel the nomination.`);
    if (p.i === RUGGER) throw refuse("Rugger is nominated?! Cancel that nomination now.");
    await pocketSend(pk(), "OwnershipFacet", "acceptOwnership", [], { from: pending, label: `${p.emoji} ${p.name} accepts your pocket diamond's crown` });
    if (!same(pending, HOME())) master("crown-accept", accept, 30);
    else if (!same(owner, HOME())) master("crown-back", accept, 30);
    return p;
  }, { icon: "👑", kind: "primary", fn: "OwnershipFacet.acceptOwnership", step: "crown-accept", xp: 40, sound: "levelup", win: true, done: "A new head wears the crown", after: (p) => (flash("rgba(255, 179, 64, .35)", 380), floatText(room, `👑 ${p.name}`, { kind: "crit", big: true })) });

  const handBack = verb("The owner names you heir", "Whoever wears your pocket diamond's crown now names you heir: the first half of bringing it home (transferOwnership(you), sent by the owner)", async () => {
    const [owner] = await crownOf(pk() ?? refuseNoPocket());
    const o = face(owner);
    if (same(owner, HOME())) throw refuse("The crown is already home.");
    if (o.i <= 0) throw refuse(`${o.name} holds the crown and nobody here can sign for it.`);
    return pocketSend(pk(), "OwnershipFacet", "transferOwnership", [HOME()], { from: owner, label: `${o.emoji} ${o.name} names you heir to your pocket diamond` });
  }, { icon: "🤝", kind: "ghost", fn: "OwnershipFacet.transferOwnership", step: "crown-back", xp: 15, sound: "stamp", done: "You are the heir again", float: "📜 you are the heir", floatKind: "info" });

  const home = verb("Take the crown home", "You say yes and take your pocket diamond's crown back. Works only while you are the named heir (acceptOwnership())", async () => {
    const [owner] = await crownOf(pk() ?? refuseNoPocket());
    await pocketSend(pk(), "OwnershipFacet", "acceptOwnership", [], { from: HOME(), label: "Take your pocket diamond's crown home" });
    if (!same(owner, HOME())) master("crown-back", home, 30);
    return true;
  }, { icon: "🏠", kind: "ghost", fn: "OwnershipFacet.acceptOwnership", step: "crown-back", xp: 40, sound: "levelup", win: true, done: "The crown is home", after: () => (flash("rgba(198, 240, 0, .3)", 380), Story.check()) });

  const cancel = verb("Cancel the nomination", "Tears up the nomination; you keep the crown. (transferOwnership(address(0)) clears pendingOwner; here it never gives the crown away, which has its own function.)", () => pocketSend(pk() ?? refuseNoPocket(), "OwnershipFacet", "transferOwnership", [ZeroAddress], { label: "Cancel your pocket diamond's nomination" }), { icon: "✖", kind: "ghost", fn: "OwnershipFacet.transferOwnership", xp: 10, feature: "crown-cancel", done: "Nomination canceled", float: "📜 torn up", floatKind: "info" });

  const grab = verb("Rugger grabs for the crown", "Rugger tries to take your pocket diamond's crown. He isn't the named heir, so it refuses (acceptOwnership from his account: NotPendingOwner)", async () => {
    const [, pending] = await crownOf(pk() ?? refuseNoPocket());
    if (same(pending, C.accounts[RUGGER])) throw refuse("Rugger is the nominated heir! Cancel the nomination first.");
    try {
      return await pocketSend(pk(), "OwnershipFacet", "acceptOwnership", [], { from: C.accounts[RUGGER], onChain: true, label: "🦹 Rugger grabs for your pocket crown" });
    } catch (e) {
      shake(room, 7, 340);
      floatText(room.querySelector(".pl-crown-crown") ?? room, "✋ NotPendingOwner", { kind: "loss" });
      throw e;
    }
  }, { icon: "🦹", kind: "danger", fn: "OwnershipFacet.acceptOwnership", expectRevert: true, revertText: "The crown stays put", xp: 15, done: "Rugger grabs for the crown" });

  const pickRow = h("div.pl-crown-pick", h("small.mute", "Heir to nominate"), picker, dead);
  const sync = async () => {
    const addr = pk();
    forge.hidden = Boolean(addr);
    for (const b of [nominate, accept, handBack, home, cancel, grab]) b.hidden = !addr;
    pickRow.hidden = !addr;
    if (!addr) return;
    const [owner, pending] = await crownOf(addr).catch(() => [null, null]);
    if (!owner) return;
    const awayNoHeir = !same(owner, HOME()) && same(pending, ZeroAddress);
    const homeHeir = same(pending, HOME());
    const next = same(owner, HOME()) ? (same(pending, ZeroAddress) ? nominate : accept) : awayNoHeir ? handBack : homeHeir ? home : accept;
    for (const b of [nominate, accept, handBack, home]) b.classList.toggle("verb-big", b === next);
    // "Bring it home" is two presses: the story points at whichever of them is next
    handBack.dataset.step = next === handBack ? "crown-back" : "";
    home.dataset.step = next === home ? "crown-back" : "";
  };
  sync();
  G.refreshers.add(sync);

  return station({
    icon: "👑",
    title: "The throne",
    desc: "Whoever wears the crown owns the diamond. It changes hands in two steps: you name an heir, then the heir accepts. Lend your pocket diamond's crown to Sendy, then bring it home. (ERC-173: transferOwnership sets pendingOwner, acceptOwnership makes them owner.)",
    wide: true,
    glow: !mastered("crown-back"),
    tags: [{ text: "💠 Your pocket diamond", kind: "ice", tip: "Every move here goes to the pocket diamond you forged, never the Send diamond" }],
    children: [room, pickRow],
    actions: [forge, nominate, accept, handBack, home, cancel, grab],
  });
}
function refuseNoPocket() {
  throw refuse("Forge your pocket diamond first.");
}

// --- the realm's crown: the Send diamond's owner, and its keeper's desk -------------------------------
function realmCrown() {
  let heirI = SENDY;
  const body = live(async () => {
    const [owner, pending] = await Promise.all([view("OwnershipFacet", "owner"), view("OwnershipFacet", "pendingOwner")]);
    const o = face(owner);
    return h(
      "div.stack",
      rewards([
        { icon: "👑", text: `owner(): ${owner === ZeroAddress ? "nobody, forever" : o.name === "you" ? "you" : nameOf(owner)}`, kind: same(owner, me()) ? "green" : "" },
        !same(pending, ZeroAddress) ? { icon: "📜", text: `pendingOwner(): ${nameOf(pending)}`, kind: "ice" } : { icon: "🪑", text: "no heir nominated" },
      ]),
      say(SENDY, same(owner, me()) ? "You wear Sendy Universe's own crown. Everything you do with it, every player sees: the desk below asks before anything that can't be taken back." : `The Send diamond's crown belongs to ${owner === ZeroAddress ? "nobody" : `its keeper, ${nameOf(owner)}`}. It never moves for anyone else, and that's what keeps every building safe.`),
    );
  });
  const picker = castPicker({ value: heirI, skip: [0, RUGGER], onPick: (i) => (heirI = i), label: "Heir to Sendy Universe" });
  const nominate = verb("Nominate an heir to Sendy Universe", "transferOwnership(heir) on the Send diamond. Only its owner may; anyone else is refused (NotContractOwner). The owner is asked first.", async () => {
    const to = C.accounts[heirI];
    if (ownsWorld()) await mustConfirm({ title: "Nominate an heir to the Send diamond?", lines: [`transferOwnership(${nameOf(to)}) on the world's diamond. The crown stays with you until they accept.`, "Once they accept, they alone can cut the world, pause its buildings and choose its treasury."], ok: "Nominate them" });
    return sendAs("OwnershipFacet", "transferOwnership", [to], { label: `Nominate ${nameOf(to)} heir to the Send diamond` });
  }, { icon: "📜", kind: "ghost", fn: "OwnershipFacet.transferOwnership", xp: 5, done: "An heir to Sendy Universe is nominated" });
  const take = verb("Accept Sendy Universe's crown", "acceptOwnership() on the Send diamond: only its nominated heir may (NotPendingOwner for anyone else)", () => sendAs("OwnershipFacet", "acceptOwnership", [], { label: "Accept the Send diamond's crown" }), { icon: "👑", kind: "ghost", fn: "OwnershipFacet.acceptOwnership", xp: 5, done: "You wear Sendy Universe's crown" });
  const renounce = verb("Renounce Sendy Universe's crown…", "renounceOwnership() on the Send diamond: owner() becomes address(0) and nobody could ever cut it again. Only its owner may, and the owner is asked first.", async () => {
    if (ownsWorld()) await mustConfirm({ title: "Renounce the Send diamond's crown forever?", lines: ["renounceOwnership() on the world's diamond: owner() becomes address(0) for good.", "Nobody could ever cut it again, pause a building, set the treasury or change any module's settings. This cannot be undone."], ok: "Renounce it forever" });
    return sendAs("OwnershipFacet", "renounceOwnership", [], { label: "Renounce the Send diamond's crown" });
  }, { icon: "💀", kind: "danger", fn: "OwnershipFacet.renounceOwnership", xp: 5, done: "Sendy Universe's crown is renounced" });
  const ask = verb("Who wears Sendy Universe's crown?", "Asks the Send diamond itself: owner() and pendingOwner(). A free read.", async () => {
    const [owner, pending] = await Promise.all([view("OwnershipFacet", "owner"), view("OwnershipFacet", "pendingOwner")]);
    body.redraw();
    return { owner, pending };
  }, { icon: "👑", kind: "ghost", fn: ["OwnershipFacet.owner", "OwnershipFacet.pendingOwner"], done: "Asked the Send diamond", float: (r) => `👑 ${face(r.owner).name}`, floatKind: "info" });
  const desk = h(
    "details.pl-crown-desk",
    h("summary", { "data-tip": "What only the Send diamond's owner (or its nominated heir) may do" }, "👑 Owner's desk"),
    h("div.stack", h("p.dim", `Only Sendy Universe's keeper may nominate or renounce, and only a nominated heir may accept. For anyone else the diamond refuses${NET.testnet ? ", checked before anything is sent, so it costs nothing" : ""}.`), h("small.mute", "Heir to nominate"), picker, h("div.station-actions", nominate, take, renounce)),
  );
  return station({
    icon: "🏰",
    title: "Sendy Universe's crown",
    desc: "The Send diamond's own crown: whoever wears it may cut the world, pause its buildings and choose its treasury. (owner() and pendingOwner() on the Send diamond.)",
    tags: [ownsWorld() ? { text: "👑 You are the keeper", kind: "green" } : { text: "👑 owner only", kind: "red", tip: "Only the Send diamond's owner may move its crown" }],
    children: [body, h("div.station-actions", ask), desk],
  });
}

// --- the royal lineage: a diamond's own ownership events -----------------------------------------
function lineage() {
  let which = pocket() ? "pocket" : "world";
  const ev = iface("OwnershipFacet");
  const topics = [ev.getEvent("OwnershipTransferred").topicHash, ev.getEvent("OwnershipTransferStarted").topicHash];
  const chips = h("div.presets", { role: "radiogroup", "aria-label": "Whose lineage" });
  const drawChips = () =>
    clear(
      chips,
      [["pocket", "💠 Your pocket diamond"], ["world", "💎 The Send diamond"]]
        .filter(([id]) => id === "world" || pocket())
        .map(([id, label]) => h("button.chip.btnlike", { type: "button", role: "radio", "aria-checked": String(which === id), "aria-pressed": String(which === id), "data-tip": `The crown's history of ${label.slice(3).toLowerCase()}`, onclick: () => { which = id; SFX.play("select"); drawChips(); body.redraw(); } }, label)),
    );
  drawChips();
  const body = live(async () => {
    const pk = pocket();
    if (which === "pocket" && !pk) which = "world";
    const address = which === "pocket" ? pk.addr : G.diamond;
    const fromBlock = which === "pocket" && pk.block ? "0x" + Math.max(0, pk.block - 1).toString(16) : "0x0";
    const logs = await rpc("eth_getLogs", [{ address, fromBlock, toBlock: "latest", topics: [topics] }]);
    const rows = logs.map((l) => ({ ...decodeLog(l), block: Number(l.blockNumber) })).filter((l) => l.name).reverse().slice(0, 14);
    if (!rows.length) return h("p.dim", "No crown events yet.");
    return h(
      "ol.pl-crown-lineage",
      rows.map((r) => {
        const [from, to] = [r.args[0], r.args[1]];
        const a = face(from), b = face(to);
        const crowned = r.name === "OwnershipTransferred";
        const text = crowned ? (same(from, ZeroAddress) ? `${b.emoji} ${b.name} ${b.name === "you" ? "are" : "is"} crowned: the diamond is born` : same(to, ZeroAddress) ? `${a.emoji} ${a.name} renounced the crown` : `${b.emoji} ${b.name} take${b.name === "you" ? "" : "s"} the crown from ${a.name}`) : same(to, ZeroAddress) ? `${a.emoji} ${a.name} cancel${a.name === "you" ? "" : "s"} the nomination` : `${a.emoji} ${a.name} nominate${a.name === "you" ? "" : "s"} ${b.emoji} ${b.name}`;
        return h(`li.${crowned ? "is-crowned" : "is-nominated"}`, h("span.pl-crown-lin-icon", { "aria-hidden": "true" }, crowned ? "👑" : "📜"), h("span", text), h("small.mute.mono", `#${r.block}`));
      }),
    );
  });
  G.refreshers.add(drawChips);
  return station({
    icon: "📜",
    title: "The royal lineage",
    desc: "Every nomination and every coronation in a diamond's history, newest first, read from the chain's own records (the OwnershipTransferStarted and OwnershipTransferred events).",
    children: [chips, body],
  });
}

// --- the legend vault: an unbreakable core, and a seal forever ----------------------------------
function vault() {
  const list = live(async () => {
    const items = await Promise.all(
      pockets().map(async (p) => {
        const [owner, pending, facets, core] = await Promise.all([
          call(p.addr, "OwnershipFacet", "owner").catch(() => ZeroAddress),
          call(p.addr, "OwnershipFacet", "pendingOwner").catch(() => ZeroAddress),
          loupe(p.addr).catch(() => []),
          p.immutable ? call(p.addr, "ImmutableSend", "immutableVersion").catch(() => null) : null,
        ]);
        return { p, owner, pending, facets, core };
      }),
    );
    if (!items.length) return h("div.pl-crown-emptyvault", h("span", { "aria-hidden": "true" }, "🗝️"), h("p.dim", "The vault is empty. Forge a legendary diamond: one whose core function is compiled into the diamond itself."));
    const lab = pocket()?.addr;
    // the story's "Seal" lands on a legendary diamond (the lab keeps its own); with none, on forging one
    const sealTarget = items.find((x) => x.p.immutable && !same(x.owner, ZeroAddress) && same(x.owner, me()));
    let coreTagged = false;
    return h(
      "div.pl-crown-gems",
      items.map(({ p, owner, pending, facets, core }) => {
        const sealed = same(owner, ZeroAddress);
        if (sealed && !p.sealed) {
          p.sealed = true; // the chain says so: the lab moves on to a newer one
          save();
        }
        const fs = facets.map((f) => ({ ...f, group: same(f.facet, p.addr) ? "immutable" : "core", label: same(f.facet, p.addr) ? "Immutable (compiled into the diamond)" : nameOf(f.facet) }));
        const n = fs.reduce((k, f) => k + f.selectors.length, 0);
        const svg = pocketGem(fs, sealed);
        const card = h(`div.pl-crown-gem${sealed ? ".is-sealed" : ""}${p.immutable ? ".is-legendary" : ""}`);
        const isLab = same(p.addr, lab);
        const seal = !sealed
          ? verb("Seal it forever", "Gives up THIS pocket diamond's crown for good: nobody can ever change it again, and a change is tried to prove it (renounceOwnership(): owner() becomes address(0)).", async () => {
              if (isLab) await mustConfirm({ title: "Seal the lab's pocket diamond?", lines: ["The Cutting Lab and the throne play on this one. Sealed, it can never be cut or crowned again.", "You can forge a fresh pocket diamond afterwards (one more transaction), or seal a legendary one instead."], ok: "Seal it forever" });
              await pocketSend(p.addr, "OwnershipFacet", "renounceOwnership", [], { label: "Seal: renounceOwnership on a pocket diamond" });
              p.sealed = true;
              save();
              shake(card, 10, 420);
              flash("rgba(120, 120, 120, .35)", 400);
              floatText(card, "🔒 SEALED", { kind: "crit", big: true });
              try {
                await pocketSend(p.addr, "DiamondCutFacet", "diamondCut", [[], ZeroAddress, "0x"], { onChain: true, label: "Try to cut a sealed diamond" });
              } catch (e) {
                floatText(card, "✂️ the next cut was refused", { kind: "loss" });
              }
              return true;
            }, { icon: "🔒", kind: "danger", fn: "OwnershipFacet.renounceOwnership", xp: 60, feature: "seal", sound: "crash", done: "Sealed forever" })
          : verb("Try to cut it", "Tries to change the sealed diamond. Nobody owns it any more, so nobody can (diamondCut: NotContractOwner)", () => pocketSend(p.addr, "DiamondCutFacet", "diamondCut", [[], ZeroAddress, "0x"], { onChain: true, label: "Try to cut a sealed diamond" }), { icon: "✂️", kind: "ghost", fn: "DiamondCutFacet.diamondCut", expectRevert: true, revertText: "Sealed means sealed", xp: 10, done: "Try to cut a sealed diamond" });
        if (!sealed && sealTarget?.p === p) seal.setAttribute("data-step", "seal");
        let coreBtn = null;
        let readBtn = null;
        if (p.immutable) {
          readBtn = verb("Read its core", "Calls the function built into the diamond itself rather than added later: immutableVersion()", () => call(p.addr, "ImmutableSend", "immutableVersion"), { icon: "🌟", kind: "ghost", done: "Read the core", float: (v) => `immutableVersion() = ${v}`, floatKind: "info" });
          if (!sealed) {
            coreBtn = verb("Remove its core?", `Tries to take the built-in function out. The diamond refuses, even for its owner (diamondCut Remove: CannotRemoveImmutableFunction)${NET.testnet ? "; the refusal is found before anything is sent" : ""}`, async () => {
              try {
                return await pocketSend(p.addr, "DiamondCutFacet", "diamondCut", [[[ZeroAddress, FacetCutAction.Remove, [selOf("ImmutableSend", "immutableVersion")]]], ZeroAddress, "0x"], { onChain: true, label: "Try to remove an immutable function" });
              } catch (e) {
                shake(card, 6, 300);
                floatText(card, "🌟 unbreakable", { kind: "crit", big: true });
                throw e;
              }
            }, { icon: "⛏️", kind: "gold", fn: "DiamondCutFacet.diamondCut", expectRevert: true, revertText: "Unbreakable", xp: 60, feature: "immutable", done: "Try to remove the core" });
            if (!coreTagged) {
              coreBtn.setAttribute("data-step", "immutable");
              coreTagged = true;
            }
          }
        }
        card.append(
          h("div.pl-crown-mini", svg, sealed ? h("span.pl-crown-lock", { "aria-hidden": "true" }, "🔒") : null),
          h("div.pl-crown-gem-title", h("b", p.immutable ? "🌟 Legendary diamond" : isLab ? "💠 The lab's pocket diamond" : "💠 Pocket diamond"), h("span.mute.mono", short(p.addr))),
          h("div.pl-crown-gem-body", rewards([{ icon: sealed ? "🔒" : "👑", text: sealed ? "owner(): nobody, forever" : `owner(): ${face(owner).name}`, kind: sealed ? "" : "green" }, { icon: "✨", text: `${n} functions` }, !same(pending, ZeroAddress) ? { icon: "📜", text: `heir: ${face(pending).name}` } : null, p.immutable && core !== null ? { icon: "🌟", text: `immutableVersion() = ${core}`, kind: "ice" } : null]), h("div.station-actions", seal, coreBtn, readBtn)),
        );
        return card;
      }),
    );
  });
  const legend = verb("Forge a legendary diamond", "Deploys a pocket diamond with one function built into its core that no cut can ever remove or replace (ImmutableSend registers immutableVersion() in its constructor). One transaction, reusing the world's core facets.", () => forgePocket({ immutable: true }), { icon: "🌟", kind: "gold", xp: 40, sound: "levelup", win: true, done: "A legendary diamond is forged", after: (p) => reveal({ title: "Legendary diamond", subtitle: short(p.addr), icon: "🌟", rarity: "legendary", note: "immutableVersion() is compiled into the diamond. Try to remove it, then seal it." }) });
  const plain = verb("Forge another pocket diamond", "Deploys a plain pocket diamond owned by you (the world's three core facets, one transaction): the newest unsealed one is the one the Cutting Lab and the throne play on", () => forgePocket(), { icon: "💠", kind: "ghost", xp: 10, feature: "pocket", sound: "cut", done: "A pocket diamond is forged" });
  const tag = () => {
    // with no unsealed legendary diamond yet, both Legends steps start by forging one (the lab keeps its own pocket diamond)
    const open = pockets().some((p) => p.immutable && !p.sealed);
    legend.dataset.step = open ? "" : "immutable seal";
    legend.classList.toggle("verb-big", !open && (!mastered("immutable") || !mastered("seal")));
  };
  tag();
  G.refreshers.add(tag);
  const el = station({
    icon: "🗝️",
    title: "The legend vault",
    desc: "Diamonds for things you'd never do to a working one: forge one whose core nobody can remove, and seal one so nobody can ever change it again. (ImmutableSend; renounceOwnership.) Every one is yours, forged from the world's core facets.",
    glow: mastered("crown-back") && (!mastered("seal") || !mastered("immutable")),
    children: [list],
    actions: [legend, plain],
  });
  el.classList.add("pl-crown-span2");
  return el;
}
