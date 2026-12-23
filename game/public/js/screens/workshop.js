// The Workshop: every function of every facet of the Send diamond, each with
// a form built from its ABI, called or sent as the current player. It doubles
// as the Codex: a function is mastered the first time it succeeds. Functions
// only the diamond's owner may call are marked "👑 owner only" (owner-fns.json);
// on the testnet they don't count against a player who isn't the owner. For
// the owner, a send that removes or replaces live functions or moves or gives
// up the world's crown asks first.
import { C, FacetCutAction, NET, TxError, ZeroAddress, fmtAmount, fnName, getAddress, iface, nameOf, short, spaced } from "../chain.js";
import { CAST, G, act, fnId, me, sendAs, view } from "../game.js";
import { P, mastered } from "../state.js";
import { btn, clear, h } from "../ui.js";
import { counts, isOwnerOnly, ownerFormHidden, roleLabel } from "../engine/meta.js";
import { mustConfirm, ownsWorld } from "./forge.js";

let filter = "";

export function render(root, [moduleId]) {
  const list = h("div.stack");
  const search = h("input", { placeholder: "Filter functions (e.g. stake, hero, swap)…", value: filter, "aria-label": "Filter functions", "data-tip": "Shows only the functions whose name, arguments or module match what you type" });
  search.addEventListener("input", () => {
    filter = search.value.toLowerCase();
    draw();
  });
  const stats = h("div");
  root.append(
    h("h1.section-title", "🛠️ The Workshop"),
    h("p.section-sub", `Every function of every facet of the Send diamond, with a form generated from its ABI. Views are read for free; everything else is a real transaction from ${NET.testnet ? "your wallet" : "whoever you are playing as"}. Each one you get to work is mastered in the Codex.`),
    stats,
    h("div.row", { style: { margin: "0.8rem 0" } }, h("div", { style: { flex: 1 } }, search)),
    list,
  );
  const draw = () => {
    const groups = groupsOf();
    let total = 0, done = 0, owner = 0;
    for (const g of groups) for (const m of g.mods) for (const f of m.fns) {
      const id = fnId(f.contract, f.fragment.name);
      if (!counts(id)) {
        owner++;
        continue;
      }
      total++;
      if (mastered(id)) done++;
    }
    clear(stats, h("div.card.ice-card", h("div.row.between", h("div", h("div.kicker", "The Codex"), h("div.display", { style: { fontSize: "max(var(--text-floor), 1.6rem)" } }, `${done} / ${total} functions mastered`), owner ? h("small.dim", { "data-tip": "Only the Send diamond's owner may call these: for you they are refusals, so they aren't counted" }, `+ ${owner} 👑 owner-only functions not counted for you`) : null), h("div", { style: { width: "min(100%, 360px)" } }, h("div.bar.ice", h("i", { style: { width: `${total ? (100 * done) / total : 0}%` } }))))));
    clear(
      list,
      groups.map((g) =>
        h(
          "div.card",
          h("div.card-h", h("span.emoji", g.emoji), h("h3", g.title)),
          g.mods.map((m) =>
            h(
              "details",
              { open: moduleId === m.id || Boolean(filter) },
              h("summary", { style: { cursor: "pointer", fontWeight: 800, padding: "0.4rem 0", listStyle: "none" } }, `${m.title} `, h("span.chip", `${m.fns.filter((f) => counts(fnId(f.contract, f.fragment.name)) && mastered(fnId(f.contract, f.fragment.name))).length}/${m.fns.filter((f) => counts(fnId(f.contract, f.fragment.name))).length}`), " ", h("span.dim", m.summary ?? "")),
              h("div.stack", { style: { margin: "0.5rem 0 0.8rem" } }, m.fns.filter((f) => !ownerFormHidden(fnId(f.contract, f.fragment.name))).map(fnCard)), // (someone else's functions: hidden on a shared world, and everyone's past the Playground: meta.js)
            ),
          ),
        ),
      ),
    );
  };
  draw();
}

function groupsOf() {
  const mods = [{ id: "core", group: "Send", title: "Core: cut, loupe and ownership", summary: "The three facets every diamond needs.", facets: C.world.core.facets }, ...C.world.modules];
  const groups = [];
  // the known groups in their order, then any group the world has that this list doesn't name yet (the Sendlings)
  const order = ["Send", "Kingdoms", "Send Farms", "Send Frontier", "SendRH", "Send Seasons"];
  for (const g of [...order, ...new Set(mods.map((m) => m.group).filter((x) => x && !order.includes(x)))]) {
    const ms = mods
      .filter((m) => m.group === g)
      .filter((m) => m.id === "core" || P.world.modules[m.id])
      .map((m) => ({ ...m, fns: fnsOf(m).filter((f) => !filter || f.fragment.format().toLowerCase().includes(filter) || m.title.toLowerCase().includes(filter)) }))
      .filter((m) => m.fns.length);
    if (ms.length) groups.push({ title: g === "Send" ? "Send diamond" : g === "SendRH" ? "Send Town (SendRH)" : g, emoji: g === "Kingdoms" ? "🏰" : g === "Send Farms" ? "🌾" : g === "Send Frontier" ? "🤠" : g === "SendRH" ? "🏙️" : g === "Send Seasons" ? "🏆" : g === "Sendlings" ? "🐣" : g === "Send" ? "💎" : "✨", mods: ms });
  }
  return groups;
}

function fnsOf(m) {
  const out = [];
  for (const contract of m.facets) {
    if (!C.ifaces[contract]) continue;
    C.ifaces[contract].forEachFunction((f) => out.push({ contract, fragment: f }));
  }
  return out;
}

// --- one function --------------------------------------------------------------------
function fnCard({ contract, fragment }) {
  const ro = ["view", "pure"].includes(fragment.stateMutability);
  const payable = fragment.stateMutability === "payable";
  const inputs = fragment.inputs.map((inp, i) => inputFor(inp, i));
  const value = payable ? h("input", { placeholder: NET.testnet ? "real test ETH to send (e.g. 0.0001)" : "ETH to send (e.g. 0.1)", "aria-label": "ETH value", "data-tip": NET.testnet ? "msg.value in real test ETH (this form is raw: it does not use game ETH)" : "msg.value in ETH" }) : null;
  const out = h("div.result", { hidden: true });
  const done = mastered(fnId(contract, fragment.name));
  const owner = isOwnerOnly(fnId(contract, fragment.name));
  const run = async (e) => {
    let args, wei;
    try {
      args = fragment.inputs.map((inp, i) => parseValue(inputs[i].read(), inp));
      wei = value?.value ? parseEth(value.value) : undefined;
    } catch (err) {
      out.hidden = false;
      out.textContent = `Input error: ${err.message}`;
      return;
    }
    out.hidden = false;
    out.textContent = "…";
    if (ro) {
      try {
        const r = await view(contract, fragment.name, args);
        out.textContent = pretty(r, fragment.outputs);
      } catch (err) {
        out.textContent = err instanceof TxError ? `Reverted: ${err.decoded.text}` : String(err.message ?? err);
      }
    } else {
      const r = await act(`${fragment.name} sent`, async () => {
        await confirmLive(contract, fragment.name, args);
        return sendAs(contract, fragment.name, args, { value: wei, label: `${spaced(fragment.name)}` });
      }, { xp: 8, near: e.currentTarget });
      out.textContent = r ? `✅ mined in block ${r.block} · gas ${r.gasUsed}\n${(r.logs ?? []).filter((l) => l.name).map((l) => `event ${l.name}(${l.fragment.inputs.map((inp, i) => `${inp.name}=${fmt(l.args[i], inp)}`).join(", ")})`).join("\n")}` : "Not sent: see the message above.";
    }
  };
  return h(
    "details.fn",
    h("summary", h(`span.chip.${ro ? "ice" : payable ? "gold" : "green"}`, ro ? "view" : payable ? "payable" : "send"), roleLabel(fnId(contract, fragment.name)) ? h("span.chip.red", { "data-tip": roleLabel(fnId(contract, fragment.name))[1] }, roleLabel(fnId(contract, fragment.name))[0]) : null, done ? h("span", { "data-tip": "Mastered" }, "✅") : null, h("span.sig", fragment.format("sighash"))),
    h("div.body", inputs.map((i) => i.el), value, h("div.row", btn(ro ? "▶ Call" : "🚀 Send it", ro ? `Reads ${fragment.name} from the diamond` : `Sends ${fragment.name} to the Send diamond ${NET.testnet ? "from your wallet" : `as ${CAST[P.player].name()}`}${owner ? ". Only its owner may: anyone else is refused" : ""}`, run, { kind: ro ? "ice" : "primary" }), h("span.mute.mono", `${contract} · ${fragment.selector}`)), out),
  );
}

function inputFor(inp, i) {
  const label = `${inp.name || `arg${i}`} (${inp.type})`;
  if (inp.type === "address") {
    const sel = h("select", { "aria-label": label, "data-tip": `${label}: pick a character, the diamond, nobody, or type another address` }, CAST.map((c, j) => h("option", { value: C.accounts[j] }, `${c.emoji} ${c.name()}`)), h("option", { value: G.diamond }, "💎 the diamond"), h("option", { value: ZeroAddress }, "0x0 (nobody)"), h("option", { value: "custom" }, "Other address…"));
    const custom = h("input", { placeholder: "0x…", hidden: true, "aria-label": `${label}: another address`, "data-tip": "Any address, as 0x followed by 40 hex digits" });
    sel.addEventListener("change", () => (custom.hidden = sel.value !== "custom"));
    sel.value = me();
    return { el: h("label.field", label, h("div.inline-input", sel, custom)), read: () => (sel.value === "custom" ? custom.value.trim() : sel.value) };
  }
  if (inp.type === "bool") {
    const cb = h("input", { type: "checkbox", style: { width: "auto", minHeight: "auto" }, "data-tip": `${label}: ticked is true` });
    return { el: h("label.field", h("span", label), cb), read: () => cb.checked };
  }
  const hint = /int/.test(inp.type) && !inp.type.includes("[") ? "a number, or e.g. 1.5 send / 0.2 eth for 18-decimal amounts" : inp.type.includes("[") || inp.type.startsWith("tuple") ? "JSON, e.g. [1, 2] or [\"0x…\", 3]" : inp.type === "bytes32" ? "0x… hex, or text like farms.staking" : "";
  const field = inp.type.includes("[") || inp.type.startsWith("tuple") ? h("textarea", { rows: 2, placeholder: hint, "data-tip": `${label}${hint ? `: ${hint}` : ""}` }) : h("input", { placeholder: hint, "data-tip": `${label}${hint ? `: ${hint}` : ""}` });
  return { el: h("label.field", label, field), read: () => field.value.trim() };
}

/**
 * The owner's safety catch: on the Send diamond, a cut that removes or replaces
 * functions, a nomination, or renouncing the crown is shared by every player,
 * so it asks first. Anyone else's send is simply refused by the diamond.
 */
async function confirmLive(contract, fn, args) {
  if (!ownsWorld()) return;
  if (contract === "DiamondCutFacet" && fn === "diamondCut") {
    const cuts = args[0] ?? [];
    const hits = cuts.filter((c) => Number(c[1]) !== FacetCutAction.Add).flatMap((c) => [...(c[2] ?? [])]);
    if (!hits.length) return;
    await mustConfirm({ title: `Change ${hits.length} live function${hits.length === 1 ? "" : "s"} of the Send world?`, lines: [`This cut removes or replaces: ${hits.slice(0, 8).map(fnName).join(", ")}${hits.length > 8 ? `, and ${hits.length - 8} more` : ""}.`, "Every player's buildings use these. It can only be undone by another cut."], ok: "Cut it" });
  } else if (contract === "OwnershipFacet" && fn === "transferOwnership" && args[0] && args[0] !== ZeroAddress) {
    await mustConfirm({ title: "Nominate an heir to the Send diamond?", lines: [`transferOwnership(${nameOf(args[0])}): once they accept, they alone can cut the world, pause its buildings and choose its treasury.`], ok: "Nominate them" });
  } else if (contract === "OwnershipFacet" && fn === "renounceOwnership") {
    await mustConfirm({ title: "Renounce the Send diamond's crown forever?", lines: ["owner() becomes address(0) for good: nobody could ever cut the world, pause a building or change any setting again."], ok: "Renounce it forever" });
  }
}

function parseEth(s) {
  if (!/^(\d+\.?\d*|\.\d+)$/.test(String(s).trim())) throw new Error(`"${s}" is not an amount of ETH (e.g. 0.1)`);
  const [w, f = ""] = String(s).trim().split(".");
  return BigInt(w || "0") * 10n ** 18n + BigInt((f + "0".repeat(18)).slice(0, 18) || "0");
}

/** Turns form text into an ABI value of the input's type. */
export function parseValue(raw, inp) {
  const t = inp.type;
  if (t.endsWith("]")) {
    const arr = typeof raw === "string" ? JSON.parse(raw || "[]") : raw;
    // an ethers ParamType keeps an array's element type (a tuple's components among it) in arrayChildren
    const inner = inp.arrayChildren ?? { ...inp, type: t.slice(0, t.lastIndexOf("[")), components: inp.components };
    return arr.map((x) => parseValue(typeof x === "string" ? x : JSON.stringify(x), inner));
  }
  if (inp.baseType === "tuple" || t === "tuple") {
    const obj = typeof raw === "string" ? JSON.parse(raw || "[]") : raw;
    return inp.components.map((c, i) => parseValue(Array.isArray(obj) ? (typeof obj[i] === "string" ? obj[i] : JSON.stringify(obj[i])) : JSON.stringify(obj[c.name]), c));
  }
  const s = String(raw).replace(/^"|"$/g, "").trim();
  if (/^u?int/.test(t)) {
    const m = s.match(/^([0-9]*\.?[0-9]+)\s*(send|eth|ether)$/i);
    if (m) return parseEth(m[1]);
    if (/e/i.test(s) && !s.startsWith("0x")) return BigInt(Number(s).toLocaleString("fullwide", { useGrouping: false }));
    if (s === "") return 0n;
    return BigInt(s);
  }
  if (t === "address") return getAddress(s);
  if (t === "bool") return s === true || s === "true";
  if (t === "bytes32") {
    if (/^0x[0-9a-f]{64}$/i.test(s)) return s;
    const hex = [...new TextEncoder().encode(s)].map((b) => b.toString(16).padStart(2, "0")).join("");
    if (hex.length > 64) throw new Error("text longer than 32 bytes");
    return "0x" + hex.padEnd(64, "0");
  }
  if (/^bytes\d+$/.test(t)) return s.startsWith("0x") ? s : "0x" + [...new TextEncoder().encode(s)].map((b) => b.toString(16).padStart(2, "0")).join("").padEnd(Number(t.slice(5)) * 2, "0");
  if (t === "bytes") return s.startsWith("0x") ? s : s ? "0x" + [...new TextEncoder().encode(s)].map((b) => b.toString(16).padStart(2, "0")).join("") : "0x";
  return s;
}

function fmt(v, out) {
  if (typeof v === "bigint") {
    const big = v > 10n ** 15n;
    return big ? `${v} (≈ ${fmtAmount(v, 18, 4)} ×10¹⁸)` : v.toString();
  }
  if (out?.type === "address") return `${v} (${nameOf(v)})`;
  if (Array.isArray(v) || (v && typeof v === "object" && typeof v.toArray === "function")) {
    const arr = typeof v.toArray === "function" ? v.toArray() : v;
    const comps = out?.components;
    if (comps && comps.length === arr.length && out.type.startsWith("tuple") && !out.type.endsWith("]")) {
      return `{ ${comps.map((c, i) => `${c.name || i}: ${fmt(arr[i], c)}`).join(", ")} }`;
    }
    const inner = out?.type?.endsWith("]") ? { ...out, type: out.type.slice(0, out.type.lastIndexOf("[")) } : undefined;
    return `[${arr.map((x) => fmt(x, inner)).join(", ")}]`;
  }
  return String(v);
}

function pretty(r, outputs) {
  if (outputs.length === 1) return fmt(r, outputs[0]);
  const arr = typeof r?.toArray === "function" ? r.toArray() : r;
  return outputs.map((o, i) => `${o.name || `#${i}`}: ${fmt(arr[i], o)}`).join("\n");
}

export { short };
