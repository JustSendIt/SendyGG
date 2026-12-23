// The Forge Peak Workbench: the full control panels behind the Diamond Forge,
// the Cutting Lab, Crown Hall and the Watchtower.
//   The Send diamond     the world's diamond drawn from its loupe, its hallmarks, the loupe
//   The realm's crown    the world diamond's two-step ownership (owner only)
//   The cutting table    a raw diamondCut: on the world's diamond (owner only), or on your pocket diamond
//   Pocket diamonds      the player's own diamonds: forge, seal forever, the unbreakable core
//   Rug Raids            Rugger's hostile moves, refused by the contracts
// The world is built before anyone plays and belongs to its keeper (on the
// testnet, the deployer; nothing here assumes the player is the owner). Every
// owner-only control stays visible: for anyone else the diamond's refusal is
// the answer, and on the testnet it costs nothing (send() checks first). For
// the owner, anything that would remove or replace a live function, move or
// give up the crown, asks first.
import { C, FacetCutAction, NET, ZeroAddress, call, fnName, iface, loupe, nameOf, short } from "../chain.js";
import { drawDiamond } from "../diamond.js";
import { CAST, G, act, forgePocket, me, pocket, pocketFacets, pocketSend, pockets, readDiamond, rugRaid, sendAs, view, who } from "../game.js";
import { P, master, save, track } from "../state.js";
import { btn, clear, h, modal, toast } from "../ui.js";
import { sameText as same } from "../helpers.js";

const INTERFACES = [
  ["0x01ffc9a7", "ERC-165"],
  ["0x1f931c1c", "Diamond Cut"],
  ["0x48e2b093", "Diamond Loupe"],
  ["0x7f5828d0", "ERC-173 owner"],
  ["0x0f632fb3", "ERC-6909 ledger"],
];
const DEAD = "0x000000000000000000000000000000000000dEaD";

let picked = null;
let freshSelectors = new Set();
let hallmarks = null;

export const has = (sel) => G.facets.some((f) => f.selectors.includes(sel));
export const sel = (contract, fn) => iface(contract).getFunction(fn).selector;
/** True when the player's address wears the world diamond's crown. */
export const ownsWorld = () => Boolean(G.owner) && same(me(), G.owner);

/**
 * Asks before something that changes the live world for everyone. Resolves
 * true when the player confirms. `lines` are the plain facts of what happens.
 */
export function confirmDanger({ title, lines = [], ok = "Do it", kind = "danger" }) {
  return new Promise((resolve) => {
    let answered = false;
    const answer = (v, close = false) => {
      if (answered) return;
      answered = true;
      if (close) m.close();
      resolve(v);
    };
    const m = modal(
      title,
      h("div.stack", lines.map((l) => h("p", l)), NET.testnet ? h("p.dim", "This is Robinhood Chain Testnet: the change is real, shared by every player, and your wallet will ask you to sign it.") : h("p.dim", "This is the practice chain: the change is real on it, and the world's other buildings see it at once.")),
      {
        actions: [
          btn("Keep it as it is", "Closes this window and sends nothing", () => answer(false, true), { kind: "ghost", sm: false }),
          btn(ok, NET.testnet ? "Goes ahead: your wallet asks you to sign it" : "Goes ahead and sends it", () => answer(true, true), { kind, sm: false }),
        ],
        onclose: () => answer(false),
      },
    );
  });
}
/** Throws a friendly "nothing sent" when the owner says no. */
export async function mustConfirm(o) {
  if (!(await confirmDanger(o))) throw Object.assign(new Error("Nothing sent: you kept it as it is."), { userFacing: true });
}

// --- the Send diamond: drawn from its loupe ---------------------------------------------
export function render(root) {
  const stage = h("div");
  const side = h("div.stack");
  root.append(
    h("h1.section-title", "💎 The Diamond Forge"),
    h("p.section-sub", "Every facet of this diamond is one function selector. Colors show which district's facet serves it. Click a face to look at it through the loupe."),
    h("div.grid.cols-2", h("div.stack", stage, loupeCard()), side),
  );
  const draw = () => {
    clear(stage, stageCard());
    clear(side, crownCard(), cutCard(), raidCard(), pocketCard());
  };
  draw();
  G.refreshers.add(draw);
}

function stageCard() {
  const total = G.facets.reduce((n, f) => n + f.selectors.length, 0);
  const center = G.owner === ZeroAddress ? "SEALED" : `${total}\nfunctions`;
  const { svg } = drawDiamond(G.facets, {
    fresh: freshSelectors,
    center,
    sealed: G.owner === ZeroAddress,
    onFacet: (face) => {
      picked = face;
      master("loupe");
      track("loupe", 1);
      G.refreshers.forEach((fn) => fn());
    },
  });
  freshSelectors = new Set();
  const groups = [
    ["core", "Core (cut, loupe, ownership)", "hsl(200 62% 66%)"],
    ["send", "Ledger and admin", "hsl(80 92% 50%)"],
    ["kingdoms", "Kingdoms", "hsl(36 95% 56%)"],
    ["farms", "Send Farms", "hsl(128 72% 48%)"],
    ["frontier", "Send Frontier", "hsl(320 90% 72%)"],
    ["sendlings", "Sendlings", "hsl(258 100% 80%)"],
    ["lab", "Forge lab", "hsl(300 80% 64%)"],
    ["immutable", "Immutable", "hsl(48 100% 80%)"],
  ].filter(([g]) => G.facets.some((f) => f.group === g));
  return h(
    "div.card.ice-card",
    h("div.card-h", h("span.emoji", "💎"), h("h3", "The Send diamond"), h("span.spacer"), h("span.chip.ice", { "data-tip": `${G.facets.length} facets serve ${total} functions` }, `${total} fns`)),
    h("div.stage", svg, h("div.stage-cap", nameOf(G.diamond), " · ", short(G.diamond))),
    h("div.legend", { style: { marginTop: "0.6rem" } }, groups.map(([, label, c]) => h("span", h("i", { style: { background: c } }), label))),
    h(
      "div.row",
      { style: { marginTop: "0.8rem" } },
      btn("🔎 Check hallmarks", "Asks the diamond supportsInterface() for each standard it may implement (ERC-165)", checkHallmarks, { kind: "ice" }),
      hallmarks ? h("div.hallmarks", hallmarks.map(([id, label, ok]) => h(`span.chip.${ok ? "green" : "red"}`, { "data-tip": `supportsInterface(${id}) returned ${ok}` }, ok ? "✓ " : "✗ ", label))) : null,
    ),
  );
}

async function checkHallmarks() {
  hallmarks = [];
  for (const [id, label] of INTERFACES) {
    const ok = await view("DiamondLoupeFacet", "supportsInterface", [id]).catch(() => false);
    hallmarks.push([id, label, ok]);
  }
  master("hallmarks");
  toast("🔎 Hallmarks read from the diamond");
  G.refreshers.forEach((fn) => fn());
}

function loupeCard() {
  const body = h("div.stack");
  const draw = () => {
    if (!picked) {
      clear(body, h("p.dim", "Click any face of the diamond to inspect it."));
      return;
    }
    const sig = fnName(picked.selector);
    const info = C.selectors.get(picked.selector);
    const viewable = info && ["view", "pure"].includes(info.fragment.stateMutability) && info.fragment.inputs.length === 0;
    const out = h("div.result", { hidden: true });
    clear(
      body,
      h("div.tiles", h("div.tile", h("div.k", "Selector"), h("div.v.small.mono", picked.selector)), h("div.tile", h("div.k", "Facet"), h("div.v.small", picked.label)), h("div.tile", h("div.k", "Facet address"), h("div.v.small.mono", short(picked.facet)))),
      h("div.mono", sig),
      h("p.dim", `facetAddress(${picked.selector}) on the diamond returns ${short(picked.facet)}. Calls to it are delegatecalled into that facet, running against the diamond's own storage.`),
      viewable
        ? btn("▶ Call it", `Calls ${sig} on the diamond`, async () => {
            try {
              const r = await view(info.contract, info.fragment.name, []);
              out.hidden = false;
              out.textContent = String(typeof r === "bigint" ? r.toString() : r);
            } catch (e) {
              out.hidden = false;
              out.textContent = e.message;
            }
          }, { kind: "ghost" })
        : null,
      out,
    );
  };
  draw();
  G.refreshers.add(draw);
  return h("div.card", h("div.card-h", h("span.emoji", "🔍"), h("h3", "The loupe")), body);
}

// --- the realm's crown: the world diamond's ownership -----------------------------------
function crownCard() {
  const owner = G.owner, pending = G.pendingOwner;
  const mine = ownsWorld();
  const heirs = CAST.map((c, i) => ({ value: C.accounts[i], label: `${c.emoji} ${c.name()}`, i })).filter((o) => o.value && !same(o.value, owner));
  const target = h("select", { "aria-label": "Heir", "data-tip": "Who to nominate as the world diamond's heir" }, heirs.map((o) => h("option", { value: o.value }, o.label)), h("option", { value: DEAD }, "💀 a mistyped address"));
  const nominate = (e) =>
    act(`${nameOf(target.value)} nominated as heir`, async () => {
      if (mine) await mustConfirm({ title: "Nominate an heir to the Send diamond?", lines: [`transferOwnership(${nameOf(target.value)}) on the world's diamond. The crown stays with you until they accept.`, "Once they accept, they alone can cut the world, pause its buildings and choose its treasury."], ok: "Nominate them" });
      return sendAs("OwnershipFacet", "transferOwnership", [target.value], { label: `Nominate ${nameOf(target.value)} heir to the Send diamond` });
    }, { xp: 10, near: e.currentTarget });
  const renounce = (e) =>
    act("The Send diamond's crown is renounced", async () => {
      if (mine) await mustConfirm({ title: "Renounce the Send diamond's crown forever?", lines: ["renounceOwnership() on the world's diamond: owner() becomes address(0) for good.", "Nobody could ever cut it again, pause a building, set the treasury or change any module's settings. This cannot be undone."], ok: "Renounce it forever" });
      return sendAs("OwnershipFacet", "renounceOwnership", [], { label: "Renounce the Send diamond's crown" });
    }, { xp: 10, near: e.currentTarget });
  return h(
    "div.card.gold-card",
    h("div.card-h", h("span.emoji", "👑"), h("h3", "Sendy Universe's crown (two-step ownership)")),
    h(
      "div.tiles",
      h("div.tile", h("div.k", "owner()"), h("div.v.small", owner === ZeroAddress ? "nobody: sealed" : nameOf(owner))),
      h("div.tile", h("div.k", "pendingOwner()"), h("div.v.small", pending && pending !== ZeroAddress ? nameOf(pending) : "none")),
      h("div.tile", h("div.k", "Playing as"), h("div.v.small", NET.testnet ? `${short(me())} (your wallet)` : who(P.player))),
    ),
    h("p.dim", { style: { margin: "0.6rem 0" } }, "transferOwnership only nominates. Nothing changes until the heir calls acceptOwnership. Only the owner may nominate or renounce; only the nominated heir may accept."),
    h(
      "div.row",
      target,
      btn("Nominate", "transferOwnership(heir) on the Send diamond: only its owner may, and ownership does not move yet", nominate, { kind: "gold" }),
      btn("Cancel", "transferOwnership(address(0)) cancels the nomination; unlike plain ERC-173 it never renounces. Owner only.", (e) => act("Nomination canceled", () => sendAs("OwnershipFacet", "transferOwnership", [ZeroAddress], { label: "Cancel the Send diamond's nomination" }), { xp: 5, near: e.currentTarget }), { disabled: !pending || pending === ZeroAddress }),
      btn("Accept the crown", "acceptOwnership() on the Send diamond: only the nominated heir may", (e) => act("You wear Sendy Universe's crown", () => sendAs("OwnershipFacet", "acceptOwnership", [], { label: "Accept the Send diamond's crown" }), { xp: 10, near: e.currentTarget, sound: "levelup" }), { kind: "primary" }),
      btn("Renounce…", "renounceOwnership() on the Send diamond: owner() becomes address(0) forever. Owner only, and it asks first.", renounce, { kind: "danger" }),
    ),
    mine
      ? h("p.note-honest", "You wear Sendy Universe's crown. Every change here is shared by everyone who plays this world, so each one asks first.")
      : h("p.note-honest", `${owner === ZeroAddress ? "Nobody" : nameOf(owner)} wears this crown, not you, so the diamond refuses your nominations and renouncements${NET.testnet ? " (checked before anything is sent, so a refusal costs nothing)" : ""}. Crown Hall's pocket diamond is yours to practice on.`),
  );
}

// --- the cutting table: a raw diamondCut -----------------------------------------------------
/** Contracts a cut can point at: every facet and initialiser this world deployed, by name. */
function knownContracts() {
  return Object.entries(P.world.contracts ?? {}).filter(([name]) => C.ifaces[name] && name !== "MockSendToken" && name !== "SendFaucet" && name !== "Send");
}
/** Function names or 0x selectors → selectors (a name is looked up in `contract` first, then anywhere). */
function selectorsFrom(text, contract) {
  const out = [];
  for (const tok of String(text).split(/[\s,]+/).filter(Boolean)) {
    if (/^0x[0-9a-fA-F]{8}$/.test(tok)) {
      out.push(tok.toLowerCase());
      continue;
    }
    const name = tok.replace(/\(.*$/, "");
    let s = null;
    try {
      if (contract && C.ifaces[contract]) s = C.ifaces[contract].getFunction(name)?.selector ?? null;
    } catch {}
    s ??= [...C.selectors.entries()].find(([, v]) => v.fragment.name === name)?.[0] ?? null;
    if (!s) throw Object.assign(new Error(`No compiled contract has a function called ${name}.`), { userFacing: true });
    out.push(s);
  }
  return out;
}

/**
 * A raw diamondCut form. target "world": the Send diamond (only its owner may
 * cut; the owner is asked before anything live is removed or replaced).
 * target "pocket": the player's own pocket diamond.
 */
export function cutCard({ target = "world" } = {}) {
  const world = target === "world";
  const pk = world ? null : pocket();
  if (!world && !pk) return h("div.card", h("div.card-h", h("span.emoji", "✂️"), h("h3", "The cutting table")), h("p.dim", "Forge a pocket diamond first (the card above, or the Cutting Lab's Play tab). It is yours, so you may cut it."));
  const action = h("select", { "aria-label": "Action", "data-tip": "Add new selectors, Replace existing ones with this facet's code, or Remove them" }, ["Add", "Replace", "Remove"].map((a, i) => h("option", { value: String(i) }, a)));
  const facetSel = h("select", { "aria-label": "Facet", "data-tip": "The facet contract the selectors point at (ignored for Remove, which uses address(0))" }, knownContracts().map(([name, addr]) => h("option", { value: addr }, `${name} · ${short(addr)}`)), h("option", { value: "custom" }, "Other address…"));
  const facetCustom = h("input", { placeholder: "0x… facet address", hidden: true, "aria-label": "Facet address", "data-tip": "Any deployed facet contract" });
  facetSel.addEventListener("change", () => (facetCustom.hidden = facetSel.value !== "custom"));
  const fns = h("input", { placeholder: "names or 0x selectors, comma-separated (empty: all of the facet's)", "aria-label": "Functions", "data-tip": "Which functions: names like setValue, getValue, or 4-byte selectors. Empty means every function of the chosen facet." });
  const initSel = h("select", { "aria-label": "Initialiser", "data-tip": "A contract to delegatecall after the cut, in the same transaction (optional)" }, h("option", { value: ZeroAddress }, "No initialiser"), knownContracts().filter(([n]) => /Init$/.test(n)).map(([name, addr]) => h("option", { value: addr }, `${name} · ${short(addr)}`)));
  const initData = h("input", { placeholder: "0x calldata for the initialiser", value: "0x", "aria-label": "Init calldata", "data-tip": "The initialiser call, ABI-encoded (0x for none). The Workshop forms or the Cutting Lab build these for you." });
  const out = h("div.result", { hidden: true });
  const nameOfAddr = (addr) => knownContracts().find(([, a]) => same(a, addr))?.[0] ?? null;
  const run = (e) =>
    act(world ? "The Send diamond is cut" : "Your pocket diamond is cut", async () => {
      const op = Number(action.value);
      const facet = op === FacetCutAction.Remove ? ZeroAddress : facetSel.value === "custom" ? facetCustom.value.trim() : facetSel.value;
      const contract = op === FacetCutAction.Remove ? null : nameOfAddr(facet);
      let sels = fns.value.trim() ? selectorsFrom(fns.value, contract) : contract ? C.ifaces[contract].fragments.filter((f) => f.type === "function").map((f) => f.selector) : [];
      if (!sels.length) throw Object.assign(new Error("Name the functions to cut (or pick a facet this world knows, for all of its functions)."), { userFacing: true });
      const init = initSel.value;
      const data = initData.value.trim() || "0x";
      const cut = [[[facet, op, sels]], init, data];
      if (world && ownsWorld() && op !== FacetCutAction.Add) {
        const live = sels.filter(has);
        await mustConfirm({
          title: `${op === FacetCutAction.Remove ? "Remove" : "Replace"} ${sels.length} live function${sels.length === 1 ? "" : "s"} of the Send world?`,
          lines: [
            `${op === FacetCutAction.Remove ? "These stop working for every player" : "These start running new code for every player"}: ${sels.slice(0, 8).map(fnName).join(", ")}${sels.length > 8 ? `, and ${sels.length - 8} more` : ""}.`,
            `${live.length} of them ${live.length === 1 ? "is" : "are"} in the diamond now. Buildings that rely on them ${op === FacetCutAction.Remove ? "will refuse with FunctionNotFound" : "will behave as the new facet says"} until another cut puts things back.`,
          ],
          ok: op === FacetCutAction.Remove ? "Remove them" : "Replace them",
        });
      }
      const r = world ? await sendAs("DiamondCutFacet", "diamondCut", cut, { label: "diamondCut on the Send diamond" }) : await pocketSend(pk.addr, "DiamondCutFacet", "diamondCut", cut, { label: "diamondCut on your pocket diamond" });
      sels.forEach((s) => freshSelectors.add(s));
      out.hidden = false;
      out.textContent = `✅ ${["Added", "Replaced", "Removed"][op]} ${sels.length} selector${sels.length === 1 ? "" : "s"} in block ${r.block}`;
      return r;
    }, { xp: 10, quest: "cut", near: e.currentTarget, sound: "cut" });
  return h(
    `div.card${world ? ".red-card" : ""}`,
    h("div.card-h", h("span.emoji", "✂️"), h("h3", world ? "The keeper's cutting table (the Send diamond)" : "The cutting table (your pocket diamond)"), h("span.spacer"), world && !ownsWorld() ? h("span.chip.red", { "data-tip": "Only the diamond's owner may cut it: diamondCut refuses anyone else" }, "👑 owner only") : null),
    h("p.dim", world ? "One diamondCut on the world's own diamond: Add, Replace or Remove selectors, with an optional initialiser in the same transaction. Only its owner may; anything that removes or replaces a live function asks first." : `One diamondCut on ${short(pk.addr)}, which you own: try anything. The Cutting Lab's example contracts are already deployed in this world.`),
    h("div.grid.cols-2", { style: { gap: "0.6rem" } }, h("label.field", "Action", action), h("label.field", "Facet", h("div.inline-input", facetSel, facetCustom)), h("label.field", "Functions", fns), h("label.field", "Initialiser", initSel), h("label.field", "Init calldata", initData)),
    h("div.row", { style: { marginTop: "0.6rem" } }, btn("✂️ Cut", world ? "Sends diamondCut([[facet, action, selectors]], init, calldata) to the Send diamond. Owner only." : "Sends diamondCut([[facet, action, selectors]], init, calldata) to your pocket diamond", run, { kind: world ? "danger" : "primary" })),
    out,
  );
}

// --- Rug Raids -------------------------------------------------------------------
function raidCard() {
  return h(
    "div.card.red-card",
    h("div.card-h", h("span.emoji", "🦹"), h("h3", "Rug Raids"), h("span.spacer"), h("span.chip.red", `${P.stats.raids} fended off`)),
    h("p.dim", `Rugger keeps trying: hostile cuts, crown grabs, treasury redirects, allowance-free transfers. Each try is a real transaction the contracts refuse${NET.testnet ? " (on the testnet it is checked first and never broadcast, so it costs nothing)" : ", mined and reverted on chain"}. He also shows up on his own now and then.`),
    btn("🚨 Summon a raid", "Rugger tries one hostile transaction at the Send diamond", (e) => rugRaid(e.currentTarget), { kind: "danger" }),
  );
}

// --- pocket diamonds: yours to cut, crown, seal ---------------------------------------------
function pocketCard() {
  const list = h("div.stack");
  const drawList = async () => {
    const rows = [];
    for (const p of pockets()) {
      const [o, n] = await Promise.all([call(p.addr, "OwnershipFacet", "owner").catch(() => ZeroAddress), loupe(p.addr).then((fs) => fs.reduce((k, f) => k + f.selectors.length, 0)).catch(() => 0)]);
      const sealed = o === ZeroAddress;
      rows.push(
        h(
          "div.row.between",
          h("span", p.immutable ? "🌟 " : "💠 ", `${p.immutable ? "Legendary" : "Pocket"} diamond ${short(p.addr)} · ${n} functions`, " · ", sealed ? h("b.bad", "sealed forever") : `owner ${nameOf(o)}`, pocket()?.addr === p.addr ? h("span.chip.ice", { "data-tip": "The pocket diamond the Cutting Lab and Crown Hall play on" }, "the lab's") : null),
          h(
            "span.row",
            !sealed
              ? btn("🔒 Seal forever", "renounceOwnership(): nobody can ever cut this pocket diamond again", (e) =>
                  act("Sealed forever", async () => {
                    if (pocket()?.addr === p.addr) await mustConfirm({ title: "Seal the lab's pocket diamond?", lines: ["The Cutting Lab and Crown Hall play on this one. Sealed, it can never be cut again; you can forge a new pocket diamond afterwards (one more transaction)."], ok: "Seal it" });
                    await pocketSend(p.addr, "OwnershipFacet", "renounceOwnership", [], { label: "Seal: renounceOwnership on your pocket diamond" });
                    p.sealed = true;
                    save();
                    await pocketSend(p.addr, "DiamondCutFacet", "diamondCut", [[], ZeroAddress, "0x"], { onChain: true, label: "Try to cut a sealed diamond" }).catch(() => {});
                  }, { xp: 30, feature: "seal", near: e.currentTarget, sound: "crash" }), { kind: "danger" })
              : null,
            p.immutable && !sealed
              ? btn("Try to remove its core", "Remove immutableVersion(): CannotRemoveImmutableFunction", (e) =>
                  act("The core held", () => pocketSend(p.addr, "DiamondCutFacet", "diamondCut", [[[ZeroAddress, FacetCutAction.Remove, [sel("ImmutableSend", "immutableVersion")]]], ZeroAddress, "0x"], { onChain: true, label: "Try to remove an immutable function" }), { expectRevert: true, revertText: "Unbreakable", xp: 30, feature: "immutable", near: e.currentTarget }), { kind: "gold" })
              : null,
          ),
        ),
      );
    }
    clear(list, rows.length ? rows : h("p.dim", "No pocket diamonds yet."));
  };
  drawList();
  return h(
    "div.card",
    h("div.card-h", h("span.emoji", "💠"), h("h3", "Pocket diamonds")),
    h("p.dim", "Diamonds of your own, each deployed in one transaction that reuses the world's Cut, Loupe and Ownership facets and DiamondInit. You own them, so you can cut them, lend their crown, seal them forever, or forge a legendary one whose core function is compiled in."),
    h(
      "div.row",
      btn("💠 Forge a pocket diamond", "Deploys a Send diamond owned by you, with the world's three core facets (one transaction)", (e) => act("A pocket diamond is forged", () => forgePocket(), { xp: 20, feature: "pocket", near: e.currentTarget }), { kind: "ice" }),
      btn("🌟 Forge a legendary diamond", "ImmutableSend: its constructor registers immutableVersion() as a function of the diamond itself (one transaction)", (e) => act("A legendary diamond is forged", () => forgePocket({ immutable: true }), { xp: 30, near: e.currentTarget, win: true }), { kind: "gold" }),
    ),
    list,
  );
}

/** The pocket diamond's own loupe, for the lab's Workbench. */
function pocketLoupeCard() {
  const pk = pocket();
  const body = h("div.stack", h("p.dim", "Reading…"));
  if (!pk) clear(body, h("p.dim", "No pocket diamond yet."));
  else
    pocketFacets(pk.addr)
      .then((fs) =>
        clear(
          body,
          fs.map((f) => h("details", h("summary", { style: { cursor: "pointer" } }, h("b", f.label ?? nameOf(f.facet)), " ", h("span.mute.mono", short(f.facet)), " ", h("span.chip", `${f.selectors.length}`)), h("div.mono.small", f.signatures.join("\n")))),
        ),
      )
      .catch((e) => clear(body, h("p.bad", e.message)));
  return h("div.card", h("div.card-h", h("span.emoji", "🔍"), h("h3", pk ? `Your pocket diamond's loupe · ${short(pk.addr)}` : "Your pocket diamond's loupe")), body);
}

export { readDiamond, loupe };

// Forge Peak buildings reuse these cards as their workbenches.
export { stageCard, loupeCard, crownCard, raidCard, pocketCard, pocketLoupeCard, checkHallmarks };
