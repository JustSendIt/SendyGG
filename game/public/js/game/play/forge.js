// The Diamond Forge: the Send diamond on its anvil, built before anyone plays
// with every module of the world. Sendy keeps the forge.
//   The anvil        the live diamond, one face per function: click a face
//   The loupe        what a face is: its selector, the facet that serves it, its siblings
//   The cabinet      every facet contract serving the diamond, by district
//   The hallmarks    supportsInterface for each standard, stamped one by one (the Send diamond, or your pocket diamond)
//   The void         a selector nobody serves: the fallback answers FunctionNotFound
//   The keeper's desk (owner only) a cut on the Send diamond itself
// Every readout here is a real call on the diamond's loupe (DiamondLoupeFacet).
import { C, NET, TxError, ZeroAddress, decodeRevert, fnName, iface, nameOf, rpc, short } from "../../chain.js";
import { drawDiamond } from "../../diamond.js";
import { G, facetGroup, me, pocket, pocketView, quietly, sendAs, view } from "../../game.js";
import { mastered, master, track } from "../../state.js";
import { SFX } from "../../sfx.js";
import { clear, h, toast } from "../../ui.js";
import { live as kitLive, refuse } from "../../screens/kit.js";
import { burst, flash, floatText, pulse, shake } from "../../engine/juice.js";
import { Story } from "../../engine/story.js";
import { grid, rewards, say, stage, stat, station, useCss, verb } from "../../engine/ui-game.js";
import { sleep } from "../../helpers.js";

/** A station readout that redraws itself: its reads never count as the player's (game.js quietly). */
const live = (draw, tag) => kitLive(quietly(draw), tag);

const LAB_IFACE = "0x5e1d0001"; // the hallmark the Cutting Lab's combo ritual registers
const HALLMARKS = [
  { id: "0x01ffc9a7", label: "ERC-165", icon: "🔖", what: "It can be asked what it supports (ERC-165)" },
  { id: "0x1f931c1c", label: "Diamond Cut", icon: "✂️", what: "It can gain and lose functions (ERC-2535)" },
  { id: "0x48e2b093", label: "Diamond Loupe", icon: "🔍", what: "It can list everything it does (ERC-2535)" },
  { id: "0x7f5828d0", label: "ERC-173", icon: "👑", what: "It has one owner, who holds the crown (ERC-173)" },
  { id: "0x0f632fb3", label: "ERC-6909", icon: "🏦", what: "It keeps one ledger for many tokens (ERC-6909)" },
  { id: LAB_IFACE, label: "Lab hallmark", icon: "⚗️", what: "Registered by the Cutting Lab's combo ritual, on a pocket diamond" },
  { id: "0xffffffff", label: "0xffffffff", icon: "🚫", what: "No contract may ever claim this id (an ERC-165 rule)" },
];
const GROUPS = [
  ["core", "Core: cut, loupe, ownership", "hsl(200 62% 66%)"],
  ["send", "Ledger and admin", "hsl(80 92% 50%)"],
  ["kingdoms", "The Kingdom", "hsl(36 95% 56%)"],
  ["farms", "Market and farms", "hsl(128 72% 48%)"],
  ["frontier", "Side features", "hsl(320 90% 72%)"],
  ["town", "Send Town (SendRH)", "hsl(68 100% 58%)"],
  ["sendlings", "Sendlings", "hsl(22 100% 62%)"],
  ["lab", "Cutting Lab", "hsl(300 80% 64%)"],
  ["immutable", "Immutable", "hsl(48 100% 80%)"],
];
// functions that are compiled but (usually) never cut into the diamond: calling them falls into the void
const STRANGERS = [["ExampleFacetB", "funcB1"], ["ImmutableSend", "immutableVersion"], ["MockSendToken", "totalSupply"], ["RevertingInit", "fail"]];

// the face under the loupe, the selectors drawn last time (to flash new ones), the last hallmark test
let picked = null;
let seen = null;
let stamps = null;

const total = () => G.facets.reduce((n, f) => n + f.selectors.length, 0);
const inDiamond = (s) => G.facets.some((f) => f.selectors.includes(s));
const sigOf = (s) => fnName(s);
const shortSig = (s) => sigOf(s).replace(/\(.*$/, "()");

export default {
  hostWho: "sendy",
  host: () => (G.facets.length ? `The Send diamond sits on the anvil: ${total().toLocaleString("en-US")} functions on ${G.facets.length} facets, every building of Sendy Universe. Click any face and the loupe tells you who serves it.` : "The anvil is cold: this chain has no Send world yet."),
  intro: [
    { act: "wave", text: "Welcome to the Forge! That's the Send diamond on the anvil, already built with every building in Sendy Universe. Every colored face is one function it can run." },
    { act: "point", text: "Think of it as one front door with many workshops behind it. You knock on the door, and the diamond sends you to the workshop that does that job. (In Solidity terms: the fallback looks up the function and delegatecalls the facet that serves it.)" },
    { act: "grin", text: "Click a face to see which workshop runs it. Then test its hallmarks, and shout a job nobody does into the void: it answers FunctionNotFound." },
  ],

  /** Nothing at the Forge waits on time or on anyone else, so it never raises a badge. */
  async ready() {
    return null;
  },

  play(root, ctx) {
    useCss("css/play/forge.css");
    let pickFn = null;
    const loupe = loupeStation((f, at) => pickFn(f, at));
    const pick = (face, at, quiet = false) => {
      picked = face;
      SFX.play("gem");
      if (at) {
        burst(at, { kind: "gems", count: 14 });
        floatText(at, shortSig(face.selector), { kind: "info" });
      }
      track("loupe", 1);
      if (master("loupe", at ?? null, 30)) {
        if (!quiet) toast("🔍 Every face is a job the diamond can do, and the loupe knows which workshop (facet) does it");
        Story.check();
      }
      anvilBox.mark();
      loupe.body.redraw();
      if (ctx.root && innerWidth < 900) loupe.el.scrollIntoView({ block: "nearest", behavior: "smooth" });
    };
    pickFn = pick;
    const anvilBox = anvil(pick);
    const g = grid(anvilBox.el, loupe.el, hallmarksStation(), voidStation(), cabinetStation(pick), keepersDesk());
    g.classList.add("pl-forge-grid");
    root.append(g);
  },
};

// --- the anvil: the live diamond --------------------------------------------------------------
function anvil(pick) {
  const holder = h("div.stage.pl-forge-stage", { "data-step": "loupe", "data-tip": "The Send diamond: one face for each thing it can do, colored by district. Click a face to put it under the loupe." });
  let sig = "";
  let svg = null;
  let at = null;
  const mark = () => {
    if (!svg) return;
    svg.querySelectorAll(".pl-forge-picked").forEach((p) => p.classList.remove("pl-forge-picked"));
    if (!picked) return;
    const poly = [...svg.querySelectorAll("polygon.facet")].find((p) => p.textContent.endsWith(picked.selector));
    poly?.classList.add("pl-forge-picked");
  };
  const draw = () => {
    const n = total();
    const s = `${G.facets.length}:${n}:${G.owner}`;
    if (s === sig) return mark();
    sig = s;
    const all = new Set(G.facets.flatMap((f) => f.selectors));
    const fresh = seen ? new Set([...all].filter((x) => !seen.has(x))) : new Set();
    seen = all;
    const sealed = G.owner === ZeroAddress;
    ({ svg } = drawDiamond(G.facets, { fresh, center: sealed ? "SEALED" : `${n.toLocaleString("en-US")}\nfunctions`, sealed, onFacet: (face) => pick(face, at) }));
    svg.addEventListener("click", (e) => (at = { x: e.clientX, y: e.clientY }), true);
    clear(holder, svg, h("div.stage-cap", nameOf(G.diamond), " · ", short(G.diamond)));
    if (fresh.size) {
      SFX.play("cut");
      floatText(holder, `+${fresh.size} new face${fresh.size > 1 ? "s" : ""}`, { kind: "gain", big: true });
    }
    mark();
  };
  draw();
  G.refreshers.add(draw);

  const side = live(async () => {
    const [owner, pending] = await Promise.all([view("OwnershipFacet", "owner"), view("OwnershipFacet", "pendingOwner")]);
    const groups = GROUPS.filter(([g]) => G.facets.some((f) => f.group === g));
    const crown = owner === ZeroAddress ? "nobody: sealed" : nameOf(owner);
    return h(
      "div.stack",
      h("div.pl-forge-stats", stat({ label: "Functions", value: total().toLocaleString("en-US"), icon: "✨", kind: "ice", tip: "Everything the Send diamond can do right now, one face each (every selector the loupe lists)" }), stat({ label: "Facets", value: G.facets.length, icon: "💠", tip: "The workshops behind the diamond: separate contracts it hands work to (facetAddresses)" }), stat({ label: "Districts", value: groups.length, icon: "🗺️", tip: "Color families on the diamond" })),
      rewards([
        { icon: "👑", text: `owner(): ${crown}`, kind: owner === me() ? "green" : "" },
        pending && pending !== ZeroAddress ? { icon: "📜", text: `pendingOwner(): ${nameOf(pending)}`, kind: "ice" } : null,
      ]),
      h("div.pl-forge-districts", groups.map(([g, label, c]) => {
        const n = G.facets.filter((f) => f.group === g).reduce((k, f) => k + f.selectors.length, 0);
        return h("div.pl-forge-district", { style: `--c: ${c}`, "data-tip": `${n} of the diamond's ${total()} functions are served by ${label} facets` }, h("span", h("i.pl-forge-dot", { style: { background: c } }), label), h("b", n), h("span.pl-forge-district-bar", h("i", { style: { width: `${(100 * n) / Math.max(1, total())}%` } })));
      })),
      say(1, picked ? `That face is ${shortSig(picked.selector)}. The loupe below shows which facet runs it.` : "Click any face. Hover one to see its name. The bright ones are new."),
    );
  });
  const randomFace = h("div.station-actions", randomFaceVerb(holder, pick));
  const el = station({
    icon: "💎",
    title: "The anvil",
    desc: "The Send diamond. Every face is one thing it can do, and the color says which part of Sendy Universe it belongs to. It's drawn live from the diamond's own list of functions (facets()), and new faces flash if its owner ever cuts more in.",
    wide: true,
    glow: !mastered("loupe"),
    children: [h("div.pl-forge-anvil", holder, h("div.stack", side, randomFace))],
  });
  return { el, mark };
}

function randomFaceVerb(holder, pick) {
  return verb("Show me a part", "Picks a face at random and asks the diamond which workshop runs it: facetAddress(selector)", async () => {
    const faces = G.facets.flatMap((f) => f.selectors.map((s) => ({ ...f, selector: s, signature: sigOf(s) })));
    if (!faces.length) throw refuse("The diamond has no faces yet.");
    const face = faces[(Math.random() * faces.length) | 0];
    const served = await view("DiamondLoupeFacet", "facetAddress", [face.selector]);
    return { face, served };
  }, { icon: "🎲", big: !mastered("loupe"), kind: mastered("loupe") ? "ghost" : "primary", fn: "DiamondLoupeFacet.facetAddress", done: "A face under the loupe", sound: "gem", after: ({ face }) => pick(face, holder.getBoundingClientRect().width ? centreOf(holder) : null, true) });
}
const centreOf = (el) => {
  const r = el.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
};

// --- the loupe: one face up close ----------------------------------------------------------
function loupeStation(pick) {
  const out = h("div.result", { hidden: true });
  const body = live(async () => {
    if (!picked) return h("div.pl-forge-empty", h("span", { "aria-hidden": "true" }, "🔍"), h("p.dim", "Nothing under the glass yet. Click a face of the diamond, or ask about a function by name below."));
    const s = picked.selector;
    const info = C.selectors.get(s);
    const served = await view("DiamondLoupeFacet", "facetAddress", [s]);
    if (served === ZeroAddress) {
      picked = null;
      return h("p.dim", `${shortSig(s)} is no longer in the diamond: facetAddress returns address(0). It was chipped off.`);
    }
    const sels = await view("DiamondLoupeFacet", "facetFunctionSelectors", [served]);
    const grp = facetGroup(served);
    const colour = GROUPS.find(([g]) => g === grp.group)?.[2] ?? "#888";
    const viewable = info && ["view", "pure"].includes(info.fragment.stateMutability) && info.fragment.inputs.length === 0;
    return h(
      "div.stack",
      h("div.pl-forge-glass", { style: `--face: ${colour}` }, h("div.pl-forge-sig.mono", sigOf(s)), h("div.row", h("span.chip.ice", { "data-tip": "Its short ID, which is how the diamond looks it up: the selector, the first 4 bytes of keccak256 of the signature" }, s), h("span.chip", { "data-tip": "Which district's facet serves it" }, h("i.pl-forge-dot", { style: { background: colour } }), grp.label))),
      h("div.tiles", h("div.tile", { "data-tip": `facetAddress(${s}) read from the diamond` }, h("div.k", "facetAddress()"), h("div.v.small", nameOf(served))), h("div.tile", { "data-tip": "Where that workshop lives: the facet contract the diamond hands this job to (by delegatecall)" }, h("div.k", "At"), h("div.v.small.mono", short(served))), h("div.tile", { "data-tip": `facetFunctionSelectors(${short(served)}): how many functions this facet serves` }, h("div.k", "Its functions"), h("div.v", sels.length))),
      h("p.dim", "When anyone calls this, the diamond hands the job to ", h("b", grp.name ?? nameOf(served)), ", and that code works on the diamond's own data, as if it were the diamond. (The fallback delegatecalls the facet.)"),
      h("div.pl-forge-fnchips", sels.slice(0, 24).map((x) => h(`button.chip.btnlike${x === s ? ".pl-forge-on" : ""}`, { type: "button", "aria-pressed": String(x === s), "data-tip": `${sigOf(x)} · ${x}: put it under the loupe`, onclick: () => ((picked = { ...picked, selector: x }), SFX.play("select"), body.redraw()) }, shortSig(x))), sels.length > 24 ? h("span.chip", `+${sels.length - 24} more`) : null),
      viewable
        ? h("div.row", verb(`Call ${shortSig(s)}`, `Calls ${sigOf(s)} on the diamond (a free read): the diamond routes it to ${grp.name ?? "its facet"}`, async () => {
            const r = await view(info.contract, info.fragment.name, []);
            out.hidden = false;
            out.textContent = `${sigOf(s)} → ${typeof r === "bigint" ? r.toLocaleString("en-US") : typeof r === "string" && r.startsWith("0x") && r.length === 42 ? `${r} (${nameOf(r)})` : String(r)}`;
            return true;
          }, { icon: "▶", kind: "ghost", done: "Read through the diamond", sound: "magic" }))
        : null,
    );
  });
  const ask = h("input", { list: "pl-forge-fns", placeholder: "e.g. heroMint, ammSwapExactIn, owner", "aria-label": "Function name", "data-tip": "Type a function's name and the loupe asks the diamond which workshop runs it (facetAddress)" });
  const names = [...new Set([...C.selectors.values()].filter((v) => inDiamond(v.fragment.selector)).map((v) => v.fragment.name))].sort();
  const list = h("datalist#pl-forge-fns", names.slice(0, 800).map((n) => h("option", { value: n })));
  const el = station({
    icon: "🔍",
    title: "The loupe",
    desc: "Put one face under the glass to see which workshop does that job, and what else the same workshop does. (The diamond answers with facetAddress and facetFunctionSelectors.)",
    children: [body, h("div.row", h("label.field", { style: { flex: 1 } }, "Ask about a function", ask), list), out],
    actions: [
      verb("Ask the loupe", "Asks the diamond which workshop runs the function you named, and what else that workshop does: facetAddress(selector), then facetFunctionSelectors(facet)", async () => {
        const name = ask.value.trim();
        if (!name) throw refuse("Type a function name first, like heroMint.");
        const hit = [...C.selectors.entries()].find(([s, v]) => v.fragment.name.toLowerCase() === name.toLowerCase() && inDiamond(s)) ?? [...C.selectors.entries()].find(([, v]) => v.fragment.name.toLowerCase() === name.toLowerCase());
        if (!hit) throw refuse(`No compiled contract has a function called ${name}.`);
        const [s] = hit;
        const served = await view("DiamondLoupeFacet", "facetAddress", [s]);
        if (served === ZeroAddress) throw refuse(`${sigOf(s)} (${s}) is compiled, but no facet serves it: facetAddress returns address(0).`);
        await view("DiamondLoupeFacet", "facetFunctionSelectors", [served]); // and what else that workshop does
        const f = G.facets.find((x) => x.facet === served) ?? { facet: served, ...facetGroup(served) };
        return { ...f, selector: s, signature: sigOf(s) };
      }, { icon: "🔎", kind: "ghost", fn: ["DiamondLoupeFacet.facetAddress", "DiamondLoupeFacet.facetFunctionSelectors"], done: "The loupe found it", sound: "gem", after: (face, b) => pick(face, b, true) }),
    ],
  });
  return { el, body };
}

// --- the cabinet: every facet contract -----------------------------------------------------------
function cabinetStation(pick) {
  let open = null; // the facet address whose drawer is open
  const drawerOf = async (addr) => {
    const sels = await view("DiamondLoupeFacet", "facetFunctionSelectors", [addr]);
    const f = G.facets.find((x) => x.facet === addr) ?? { facet: addr, ...facetGroup(addr) };
    return h(
      "div.pl-forge-drawer",
      h("div.row.between", h("b", nameOf(addr), " ", h("span.mute.mono", short(addr))), h("span.chip.ice", { "data-tip": `facetFunctionSelectors(${short(addr)})` }, `${sels.length} function${sels.length === 1 ? "" : "s"}`)),
      h("div.pl-forge-fnchips", sels.map((s) => h("button.chip.btnlike", { type: "button", "data-tip": `${sigOf(s)} · ${s}: put it under the loupe`, onclick: (e) => pick({ ...f, selector: s, signature: sigOf(s) }, e.currentTarget) }, shortSig(s)))),
    );
  };
  const body = live(async () => {
    const addrs = await view("DiamondLoupeFacet", "facetAddresses");
    const byGroup = new Map();
    for (const a of addrs) {
      const g = facetGroup(a);
      if (!byGroup.has(g.group)) byGroup.set(g.group, []);
      byGroup.get(g.group).push({ a, g, n: G.facets.find((f) => f.facet === a)?.selectors.length ?? 0 });
    }
    if (open && !addrs.includes(open)) open = null;
    const drawer = open ? await drawerOf(open) : null;
    return h(
      "div.stack",
      h("small.mute", `facetAddresses() lists ${addrs.length} facet contracts behind one diamond address.`),
      h(
        "div.pl-forge-cab",
        GROUPS.filter(([g]) => byGroup.has(g)).map(([g, label, colour]) =>
          h(
            "div.pl-forge-shelf",
            h("div.pl-forge-shelf-h", h("i.pl-forge-dot", { style: { background: colour } }), label, h("span.mute", ` · ${byGroup.get(g).length}`)),
            h("div.pl-forge-fnchips", byGroup.get(g).map(({ a, g: info, n }) => h("button.chip.btnlike", { type: "button", "aria-pressed": String(open === a), "data-tip": `${info.label}: ${open === a ? "close" : "open"} its drawer (facetFunctionSelectors)`, onclick: () => { open = open === a ? null : a; SFX.play(open ? "open" : "close"); body.redraw(); } }, (info.name ?? nameOf(a)).replace(/Facet$/, ""), h("small", ` ${n}`)))),
            byGroup.get(g).some(({ a }) => a === open) ? drawer : null,
          ),
        ),
      ),
    );
  });
  return station({
    icon: "🗄️",
    title: "The facet cabinet",
    desc: "Every facet contract behind the Send diamond, shelved by district. Open a drawer to see the functions that facet serves, and put any of them under the loupe.",
    wide: true,
    children: [body],
    actions: [
      verb("Read the whole loupe", "Asks the diamond for its full list: every workshop and every job it does. facets() is the table the anvil is drawn from.", async () => {
        const fs = await view("DiamondLoupeFacet", "facets");
        return { facets: fs.length, fns: fs.reduce((n, f) => n + (f.functionSelectors ?? f[1]).length, 0) };
      }, { icon: "📖", kind: "ghost", fn: "DiamondLoupeFacet.facets", done: "The loupe is read", sound: "magic", fx: "gems", float: (r) => `${r.facets} facets · ${r.fns} functions`, floatKind: "info" }),
      verb("Count the facet contracts", "Counts the workshops behind the diamond: facetAddresses()", async () => (await view("DiamondLoupeFacet", "facetAddresses")).length, { icon: "🧮", kind: "ghost", fn: "DiamondLoupeFacet.facetAddresses", done: "Facets counted", float: (n) => `${n} facet contracts`, floatKind: "info" }),
    ],
  });
}

// --- the hallmarks: ERC-165 --------------------------------------------------------------------
function hallmarksStation() {
  let which = "world"; // or "pocket": your own pocket diamond, once you have one
  const seals = h("div.pl-forge-seals");
  const drawSeals = () =>
    clear(
      seals,
      HALLMARKS.map((m) => {
        const r = stamps?.find((x) => x.id === m.id);
        const state = r ? (r.ok ? "yes" : "no") : "unknown";
        return h(`div.pl-forge-seal.is-${state}`, { "data-id": m.id, "data-tip": `supportsInterface(${m.id})${r ? ` returned ${r.ok}` : ""}: ${m.what}` }, h("span.pl-forge-seal-icon", { "aria-hidden": "true" }, m.icon), h("b", m.label), h("small.mono", m.id), h("span.pl-forge-seal-mark", { "aria-hidden": "true" }, state === "yes" ? "✓" : state === "no" ? "✗" : "?"));
      }),
    );
  drawSeals();
  const pick = h("div.presets", { role: "radiogroup", "aria-label": "Which diamond" });
  const drawPick = () => {
    const pk = pocket();
    if (!pk) which = "world";
    clear(
      pick,
      [["world", "💎 The Send diamond", "The world's diamond, with every building in it"], pk ? ["pocket", "💠 Your pocket diamond", `Your own diamond at ${short(pk.addr)} (the Cutting Lab cuts it)`] : null]
        .filter(Boolean)
        .map(([id, label, tip]) => h("button.chip.btnlike", { type: "button", role: "radio", "aria-checked": String(which === id), "aria-pressed": String(which === id), "data-tip": tip, onclick: () => { which = id; stamps = null; SFX.play("select"); drawPick(); drawSeals(); clear(line); } }, label)),
    );
  };
  drawPick();
  G.refreshers.add(drawPick);
  /** supportsInterface on the chosen diamond. */
  const ask = (id) => (which === "pocket" && pocket() ? pocketView(pocket().addr, "DiamondLoupeFacet", "supportsInterface", [id]) : view("DiamondLoupeFacet", "supportsInterface", [id]));
  const custom = h("input", { value: "0x80ac58cd", maxlength: 10, "aria-label": "Interface id", "data-tip": "Any 4-byte interface id, e.g. 0x80ac58cd (ERC-721) or 0xd9b67a26 (ERC-1155)" });
  const line = h("p.dim.pl-forge-line");
  const test = verb("Test the hallmarks", "Asks the diamond, one standard at a time, whether it follows it: supportsInterface(id), the ERC-165 question", async () => {
    stamps = [];
    drawSeals();
    for (const m of HALLMARKS) {
      const ok = await ask(m.id);
      stamps.push({ id: m.id, ok });
      drawSeals();
      const seal = seals.querySelector(`[data-id="${m.id}"]`);
      if (seal) {
        seal.classList.add("pl-forge-stamped");
        burst(seal, { kind: ok ? "sparks" : "smoke", count: ok ? 14 : 8 });
      }
      SFX.play(ok ? "stamp" : "error-soft");
      await sleep(260);
    }
    const yes = stamps.filter((x) => x.ok).length;
    master("hallmarks", test, 30);
    const labLit = stamps.find((x) => x.id === LAB_IFACE)?.ok;
    clear(line, `${yes} of ${HALLMARKS.length} answered true.${labLit ? "" : which === "pocket" ? " The Lab hallmark lights up after the Cutting Lab's combo ritual registers it on your pocket diamond." : " The Lab hallmark is registered on pocket diamonds by the Cutting Lab's combo ritual, never on the Send diamond."} 0xffffffff must always be false, and is.`);
    return yes;
  }, { icon: "🔖", big: !mastered("hallmarks"), kind: mastered("hallmarks") ? "ghost" : "primary", fn: "DiamondLoupeFacet.supportsInterface", step: "hallmarks", done: "Hallmarks read from the diamond", sound: "stamp" });
  return station({
    icon: "🔖",
    title: "The hallmarks",
    desc: "A jeweler stamps a hallmark on real gold. A contract can be asked the same way: \"do you follow this standard?\" Ask a diamond which ones it speaks. (That's supportsInterface, from ERC-165.)",
    glow: mastered("loupe") && !mastered("hallmarks"),
    children: [pick, seals, line, h("div.row", h("label.field", { style: { flex: 1 } }, "Any other interface id", custom))],
    actions: [
      test,
      verb("Test this id", "supportsInterface(id) for the id you typed", async () => {
        const id = custom.value.trim();
        if (!/^0x[0-9a-fA-F]{8}$/.test(id)) throw refuse("An interface id is 0x and 8 hex digits, like 0x80ac58cd.");
        const ok = await ask(id);
        clear(line, `supportsInterface(${id}) → ${ok}`);
        return { ok };
      }, { icon: "🧪", kind: "ghost", fn: "DiamondLoupeFacet.supportsInterface", done: "Asked the diamond", float: (r) => (r.ok ? "✓ supported" : "✗ not supported"), floatKind: "info" }),
    ],
  });
}

// --- the keeper's desk: a cut on the Send diamond itself (owner only) ----------------------------------
function keepersDesk() {
  const status = live(async () => {
    const owner = await view("OwnershipFacet", "owner");
    const mine = owner && String(owner).toLowerCase() === String(me()).toLowerCase();
    return h("p.dim", mine ? "You wear the Send diamond's crown: the cut below really goes through (an empty cut changes nothing, but only the owner may send one). The full cutting table, with its confirmations, is in the Workbench." : `Only ${owner === ZeroAddress ? "its owner (nobody: it is sealed)" : nameOf(owner)} may cut the Send diamond. Try it: the diamond checks who's asking and refuses${NET.testnet ? ", and on the testnet the refusal is found before anything is sent, so it costs nothing" : ""}.`);
  });
  const tryCut = verb("Try a cut on the Send diamond", "diamondCut([], address(0), 0x): an empty cut. It changes nothing, but only the diamond's owner may send it, so anyone else gets NotContractOwner", () => sendAs("DiamondCutFacet", "diamondCut", [[], ZeroAddress, "0x"], { label: "An empty cut on the Send diamond" }), { icon: "✂️", kind: "ghost", fn: "DiamondCutFacet.diamondCut", xp: 10, done: "The empty cut went through: you hold the crown" });
  const desk = h("details.pl-forge-desk", h("summary", { "data-tip": "What only the Send diamond's owner may do here" }, "👑 Owner's desk"), h("div.stack", status, h("div.station-actions", tryCut)));
  const el = station({ icon: "👑", title: "The keeper's desk", desc: "The Send diamond belongs to its keeper. Only the keeper may cut it: add, replace or remove its functions.", wide: true, children: [desk] });
  return el;
}

// --- the void: a selector nobody serves ----------------------------------------------------------
function voidStation() {
  const hole = stage({ height: 190, cls: "pl-forge-void" });
  hole.append(h("div.pl-forge-hole", { "aria-hidden": "true" }, h("i"), h("i"), h("i")));
  const choices = [{ s: "0xdeadbeef", label: "0xdeadbeef", tip: "Four bytes nobody ever compiled" }];
  for (const [c, fn] of STRANGERS) {
    if (!C.ifaces[c]) continue;
    try {
      const s = iface(c).getFunction(fn).selector;
      if (!inDiamond(s) && choices.length < 4) choices.push({ s, label: `${fn}()`, tip: `${c}.${fn}: compiled, but not cut into the Send diamond` });
    } catch {}
  }
  let chosen = choices[0].s;
  const pickRow = h("div.presets", { role: "radiogroup", "aria-label": "What to call" });
  const drawPicks = () => clear(pickRow, choices.map((c) => h("button.chip.btnlike", { type: "button", role: "radio", "aria-checked": String(c.s === chosen), "aria-pressed": String(c.s === chosen), "data-tip": `${c.tip} (${c.s})`, onclick: () => ((chosen = c.s), SFX.play("select"), drawPicks()) }, c.label)));
  drawPicks();
  const out = h("div.result", { hidden: true });
  const v = verb("Call into the void", "Asks the diamond for a job no workshop does. It refuses with FunctionNotFound: the fallback finds no facet for that selector.", async () => {
    const s = chosen;
    const mote = h("span.pl-forge-mote", { "aria-hidden": "true" }, s.startsWith("0xdead") ? s : shortSig(s));
    hole.append(mote);
    setTimeout(() => mote.remove(), 1600);
    await sleep(500);
    try {
      await rpc("eth_call", [{ from: me(), to: G.diamond, data: s }, "pending"]);
    } catch (err) {
      const d = err?.data?.data ?? err?.data;
      const decoded = decodeRevert(typeof d === "string" ? d : undefined);
      shake(hole, 7, 380);
      flash("rgba(120, 60, 200, .25)", 300);
      hole.fx.burst(50, 50, { kind: "smoke", count: 22 });
      hole.fx.text(50, 40, decoded.name === "FunctionNotFound" ? `FunctionNotFound(${s})` : decoded.name, { kind: "loss", big: true });
      out.hidden = false;
      out.textContent = `call ${s} → reverted ${decoded.name}\n${decoded.text}\nraw revert data: ${typeof d === "string" ? d : "(none)"}`;
      if (decoded.name === "FunctionNotFound" && master("void", v, 30)) track("error", 1);
      throw new TxError(decoded);
    }
    out.hidden = false;
    out.textContent = `call ${s} → answered! Something now serves ${s}.`;
    return true;
  }, { icon: "🕳️", big: !mastered("void"), kind: mastered("void") ? "ghost" : "primary", step: "void", expectRevert: true, revertText: "Swallowed by the void", done: "Call into the void" });
  return station({
    icon: "🕳️",
    title: "The void",
    desc: "Ask the diamond for something it can't do. Nobody behind the door does that job, so it says no: FunctionNotFound. It proves the diamond only runs what's on its list.",
    glow: mastered("loupe") && mastered("hallmarks") && !mastered("void"),
    children: [hole, pickRow, say(1, "Pick something nobody does. 0xdeadbeef never existed; the others exist as code but were never cut into the Send diamond."), out],
    actions: [v],
  });
}
