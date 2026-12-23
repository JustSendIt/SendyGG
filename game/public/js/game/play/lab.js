// The Cutting Lab: a crafting bench for facets, on the player's OWN pocket
// diamond. Only its owner may cut the Send diamond itself, so every player
// forges a pocket diamond of their own here (one transaction, reusing the
// world's core facets) and practises on that. Sendy runs it.
//   Your pocket diamond the diamond the lab cuts: forge it, see what it holds
//   The bench          the gem (Booster A, then v2) and its sockets: which functions the pocket diamond serves
//   The power cell     setValue / getValue in the facet's own storage slot
//   The echo chamber   whoAmI / whoSent, pay(), revertWith(): a facet runs AS the diamond
//   The upgrade anvil  Replace: same selectors, new code, storage survives
//   The chisel         Remove: chip functions off; melt the gem down to start again
//   The ritual circle  a cut with an initialiser, and DiamondMultiInit's combo
//   The blast chamber  a cut whose initialiser reverts: the whole cut rolls back
// Every cut here is one real diamondCut on the pocket diamond; the example
// facets and initialisers were deployed with the world (P.world.contracts), so
// a cut is the only transaction a verb sends.
import { C, FacetCutAction, ZeroAddress, call, ethAmount, fmtAmount, iface, nameOf, selectorsOf, short } from "../../chain.js";
import { G, forgePocket, me, pocket, pocketFacets, pocketSend, pocketView } from "../../game.js";
import { P, mastered, master } from "../../state.js";
import { SFX } from "../../sfx.js";
import { clear, h } from "../../ui.js";
import { refuse } from "../../screens/kit.js";
import { countUp, flash, floatText, reveal, shake } from "../../engine/juice.js";
import { Story } from "../../engine/story.js";
import { castPicker, grid, presets, say, stage, stat, station, useCss, verb } from "../../engine/ui-game.js";

const LAB_IFACE = "0x5e1d0001"; // registered by the combo ritual (ExampleInit.registerInterface)
const STEPS = [
  ["pocket", "Forge your pocket diamond"],
  ["lab-add", "Cut a gem in"],
  ["lab-power", "Store power in the diamond"],
  ["lab-echo", "Hear the echo"],
  ["lab-replace", "Upgrade a function"],
  ["lab-remove", "Chip a function off"],
  ["lab-init", "Cut with a ritual"],
  ["lab-multi", "Combo ritual"],
  ["lab-atomic", "Watch a botched cut roll back"],
];
const sel = (contract, fn) => iface(contract).getFunction(fn).selector;
const A = (fn) => sel("ExampleFacetA", fn);
const B = (fn) => sel("ExampleFacetB", fn);
const SOCKETS = ["setValue", "getValue", "version", "whoAmI", "whoSent", "pay", "revertWith", "func1", "func2", "funcB1", "funcB2"];
const COLOUR = { A: "hsl(300 80% 64%)", B: "hsl(262 90% 72%)" };
const done = (id) => (id === "pocket" ? Boolean(pocket()) : mastered(id));
const nextStep = () => STEPS.find(([id]) => !done(id))?.[0] ?? null;

// The pocket diamond the lab cuts, and its loupe as last read (after every action).
const PK = { addr: null, facets: [] };
const total = () => PK.facets.reduce((n, f) => n + f.selectors.length, 0);
const has = (s) => PK.facets.some((f) => f.selectors.includes(s));
const facetOf = (s) => PK.facets.find((f) => f.selectors.includes(s))?.facet;
/** Re-reads the pocket diamond's loupe. */
async function readPocket() {
  const p = pocket();
  PK.addr = p?.addr ?? null;
  PK.facets = p ? await pocketFacets(p.addr).catch(() => PK.facets) : [];
  return PK;
}
/** A lab contract the world deployed (the example facets and initialisers). */
function lab(name) {
  const at = P.world.contracts[name];
  if (!at) throw refuse(`This world has no ${name} deployed for the lab.`);
  return at;
}
/** One diamondCut on the pocket diamond. */
const cut = (cuts, init = ZeroAddress, data = "0x", extra = {}) => {
  if (!PK.addr) throw refuse("Forge your pocket diamond first.");
  return pocketSend(PK.addr, "DiamondCutFacet", "diamondCut", [cuts, init, data], { label: extra.label ? `${extra.label} (pocket diamond)` : "diamondCut on your pocket diamond", onChain: extra.onChain, from: extra.from });
};
/** A send to the pocket diamond (mastered in the Codex when it is the player's). */
const psend = (contract, fn, args = [], extra = {}) => {
  if (!PK.addr) throw refuse("Forge your pocket diamond first.");
  return pocketSend(PK.addr, contract, fn, args, { ...extra, label: extra.label ? `${extra.label} (pocket diamond)` : undefined });
};
/** A read the bench makes for itself (a redraw): it never counts in the Codex. */
const pread = (contract, fn, args = []) => call(PK.addr, contract, fn, args, me());
/** A read through the pocket diamond, inside one of the player's verbs. */
const pview = (contract, fn, args = [], from) => {
  if (!PK.addr) throw refuse("Forge your pocket diamond first.");
  return pocketView(PK.addr, contract, fn, args, from);
};

/** The bench's state, from the pocket diamond's loupe (re-read after every action). */
function bench() {
  const aIn = has(A("setValue"));
  const addrA = P.world.contracts.ExampleFacetA;
  const addrB = P.world.contracts.ExampleFacetB;
  const replaced = aIn && addrB && facetOf(A("version")) === addrB;
  const funcIn = has(A("func1"));
  const served = (name) => {
    const s = name.startsWith("funcB") ? B(name) : A(name);
    const f = facetOf(s);
    return f && f === addrA ? "A" : f && f === addrB ? "B" : f ? "?" : null;
  };
  return { pk: Boolean(PK.addr), aIn, replaced, funcIn, addrA, addrB, served, labCount: SOCKETS.filter((n) => served(n)).length };
}
const needPocket = (st) => (!st.pk ? "Forge your pocket diamond first (the station at the top)." : null);
export default {
  hostWho: "sendy",
  host: () => {
    const n = nextStep();
    if (n === "pocket") return "Welcome to the lab! Only its owner may cut the Send diamond, so first we forge you a pocket diamond of your own. One transaction, and it's yours to cut.";
    return n ? `Welcome back to the lab! Next up: ${STEPS.find(([id]) => id === n)[1].toLowerCase()}. Every cut here really changes your pocket diamond (a diamondCut); the Send diamond is never touched.` : "Every lab lesson done. The bench is yours: forge, upgrade, chip and melt as often as you like.";
  },
  intro: [
    { act: "peek", text: "Psst. This is where we practice changing a diamond. The Send diamond belongs to its keeper, so we practice on one of your own." },
    { act: "point", text: "Forge a pocket diamond (it reuses the world's Cut, Loupe and Ownership facets, so it's one transaction). Then press a gem into it, charge it, upgrade it, chip bits off. (The gem is a practice facet, ExampleFacetA, already deployed in this world.)" },
    { act: "grin", text: "And when you're brave: the blast chamber. A botched cut rolls back like it never happened." },
  ],

  /** Nothing in the lab waits on time or anyone else, so it never raises a badge. */
  async ready() {
    return null;
  },

  async play(root, ctx) {
    useCss("css/play/lab.css");
    await readPocket();
    const sync = makeSync();
    const gem = gemBench(sync);
    const g = grid(pocketStation(sync), gem.el, powerCell(sync, gem), echoChamber(sync), upgradeAnvil(sync, gem), chisel(sync, gem), ritualCircle(sync, gem), blastChamber(sync, gem));
    g.classList.add("pl-lab-grid");
    root.append(g);
    sync.run();
    G.refreshers.add(() => readPocket().then(() => sync.run()));
  },
};

// --- keeping verbs and glows in step with the bench ---------------------------------------
function makeSync() {
  const gates = [];
  const mains = [];
  const draws = [];
  const run = () => {
    const st = bench();
    const next = nextStep();
    for (const d of draws) d(st);
    for (const g of gates) {
      const why = needPocket(st) ?? g.why(st);
      g.b.disabled = Boolean(why);
      if (why) g.b.title = why;
      else g.b.removeAttribute("title");
    }
    for (const m of mains) {
      const on = m.step === next;
      m.b.classList.toggle("verb-big", on);
      m.station?.classList.toggle("station-glow", on);
    }
  };
  return {
    run,
    /** Redraws something from the bench's state after every re-read. */
    draw: (fn) => draws.push(fn),
    /** Disables b (with a native title, which disabled buttons still show) while why(state) returns a reason. */
    gate: (b, why) => (gates.push({ b, why }), b),
    /** Marks the verb that does a campaign step: it glows and grows when that step is next. */
    main: (b, step) => (b.setAttribute("data-step", step), mains.push({ b, step }), b),
    station: (el, ...steps) => {
      for (const m of mains) if (steps.includes(m.step)) m.station = el;
      return el;
    },
  };
}

// --- your pocket diamond: the diamond the lab cuts ------------------------------------------------
function pocketStation(sync) {
  const info = h("div.stack");
  sync.draw((st) => {
    const p = pocket();
    clear(
      info,
      p
        ? h(
            "div.stack",
            h("small.mono.mute.pl-lab-addr", { "data-tip": `${p.addr}: a Send diamond you own, forged ${new Date(p.at).toLocaleString("en-US")}` }, `💠 ${p.addr}`),
            h("div.pl-lab-stats", stat({ label: "Functions", value: total(), icon: "✨", kind: "ice", tip: "Every selector its loupe lists (facets()), re-read after each cut" }), stat({ label: "Facets", value: PK.facets.length, icon: "🗄️", tip: "The facet contracts behind it (facetAddresses)" })),
            say(1, "It came with the world's Cut, Loupe and Ownership facets, and you wear its crown. Cut anything you like into it: only you can."),
          )
        : say(1, "You don't have one yet. Forging it deploys a Send diamond owned by you, whose constructor plugs in the world's own core facets and runs DiamondInit. One transaction."),
    );
  });
  const forge = verb("Make my diamond", "Deploys a Send diamond owned by you, in one transaction: its constructor reuses the world's DiamondCutFacet, DiamondLoupeFacet and OwnershipFacet and runs DiamondInit (they are already deployed, so nothing else is)", () => forgePocket(), {
    icon: "💠", big: true, kind: "primary", xp: 30, feature: "pocket", sound: "build-complete", fx: "gems", fxCount: 40, done: "Your pocket diamond is forged",
    after: async (p) => {
      flash("rgba(159, 224, 255, .35)", 380);
      await reveal({ title: "Your pocket diamond", subtitle: short(p.addr), icon: "💠", rarity: "rare", note: "Three core facets, and you wear its crown. Cut a gem into it next." });
      Story.check();
    },
  });
  // with no pocket diamond yet, every lab step starts here
  sync.draw((st) => {
    forge.hidden = st.pk;
    forge.dataset.step = st.pk ? "pocket" : ["pocket", ...STEPS.map(([id]) => id)].join(" ");
  });
  const el = station({
    icon: "💠",
    title: "Your pocket diamond",
    desc: "The Send diamond belongs to its keeper, and only the keeper may cut it. This one is yours: a Send diamond of your own, built from the world's core facets, for the lab to cut and Crown Hall to crown.",
    wide: true,
    children: [info],
    actions: [forge],
  });
  sync.draw((st) => el.classList.toggle("station-glow", !st.pk));
  return el;
}

// --- the bench: the gem and its sockets -------------------------------------------------------------
function gemSvg(st, fresh) {
  const NS = "http://www.w3.org/2000/svg";
  const s = (tag, attrs = {}, ...kids) => {
    const el = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
    el.append(...kids);
    return el;
  };
  const W = 300, cx = 150, cy = 150, r0 = 46, r1 = 128, n = SOCKETS.length;
  const svg = s("svg", { viewBox: `0 0 ${W} ${W}`, role: "img", "aria-label": `Lab gem: ${st.labCount} of ${n} functions in the diamond` });
  svg.append(s("circle", { cx, cy, r: r1 + 12, class: "pl-lab-halo" }));
  const step = (Math.PI * 2) / n;
  SOCKETS.forEach((name, i) => {
    const a0 = -Math.PI / 2 + i * step, a1 = a0 + step, sh = step * 0.3;
    const pts = [[r0, a0], [r1, a0 + sh], [r1, a1 + sh], [r0, a1]].map(([r, a]) => `${(cx + r * Math.cos(a)).toFixed(1)},${(cy + r * Math.sin(a)).toFixed(1)}`).join(" ");
    const by = st.served(name);
    const poly = s("polygon", { points: pts, class: `pl-lab-face${by ? "" : " is-empty"}${fresh.has(name) ? " is-fresh" : ""}`, fill: by === "A" ? COLOUR.A : by === "B" ? COLOUR.B : "rgba(185,140,255,0.06)" });
    poly.append(s("title", {}, document.createTextNode(`${name}() · ${by === "A" ? "served by Booster A (ExampleFacetA)" : by === "B" ? "served by Booster v2 (ExampleFacetB)" : "not in the diamond"}`)));
    svg.append(poly);
  });
  const oct = Array.from({ length: 8 }, (_, i) => {
    const a = -Math.PI / 2 + (i * Math.PI) / 4 + Math.PI / 8;
    return `${(cx + r0 * Math.cos(a)).toFixed(1)},${(cy + r0 * Math.sin(a)).toFixed(1)}`;
  }).join(" ");
  svg.append(s("polygon", { points: oct, class: "pl-lab-table" }));
  svg.append(s("text", { x: cx, y: cy - 1, "text-anchor": "middle", class: "pl-lab-centre" }, document.createTextNode(!st.aIn ? "empty" : st.replaced ? "v2" : "v1")));
  svg.append(s("text", { x: cx, y: cy + 21, "text-anchor": "middle", class: "pl-lab-centre-sub" }, document.createTextNode(`${st.labCount}/${n}`)));
  return svg;
}

function gemBench(sync) {
  const holder = stage({ height: 300, cls: "pl-lab-stage" });
  const side = h("div.stack");
  let last = null;
  const draw = async () => {
    const st = bench();
    const now = new Map(SOCKETS.map((n) => [n, st.served(n)]));
    const fresh = new Set(last ? SOCKETS.filter((n) => now.get(n) && now.get(n) !== last.get(n)) : []);
    const gone = last ? SOCKETS.filter((n) => last.get(n) && !now.get(n)).length : 0;
    last = now;
    clear(holder, gemSvg(st, fresh));
    if (fresh.size) floatText(holder, `+${fresh.size} in the diamond`, { kind: "gain", big: true });
    if (gone) floatText(holder, `−${gone} chipped off`, { kind: "loss", big: true });
    const [nA, nB] = !st.pk ? [0, 0] : await Promise.all([
      st.addrA ? pread("DiamondLoupeFacet", "facetFunctionSelectors", [st.addrA]).then((x) => x.length) : 0,
      st.addrB ? pread("DiamondLoupeFacet", "facetFunctionSelectors", [st.addrB]).then((x) => x.length) : 0,
    ]);
    clear(
      side,
      h("div.pl-lab-stats", stat({ label: "Booster A serves", value: nA, unit: "fns", icon: "💠", tip: `How many functions Booster A gives the diamond right now: facetFunctionSelectors(ExampleFacetA${st.addrA ? " " + short(st.addrA) : ""}), read from the loupe` }), stat({ label: "Booster v2 serves", value: nB, unit: "fns", icon: "🔷", tip: `How many functions Booster v2 gives the diamond right now: facetFunctionSelectors(ExampleFacetB${st.addrB ? " " + short(st.addrB) : ""})` }), stat({ label: "Whole pocket diamond", value: total().toLocaleString("en-US"), unit: "fns", icon: "💎", kind: "ice", tip: "Every function its loupe lists: the core's and the lab's together" })),
      h("div.pl-lab-sockets", SOCKETS.map((n) => {
        const by = now.get(n);
        return h(`span.pl-lab-socket.is-${by ?? "out"}`, { "data-tip": `${n}(): ${by === "A" ? "Booster A serves it" : by === "B" ? "Booster v2 serves it" : "not in the diamond"}` }, h("i", { style: { background: by ? COLOUR[by] ?? "#888" : "transparent" } }), `${n}()`);
      })),
      say(1, !st.aIn ? "The bench is empty. Press Booster A: one change (a diamondCut) adds all nine of its functions." : st.replaced ? "Version 2 is in: version() and getValue() now run Booster v2's code, and two new functions joined." : "Booster A is cut in. Pink faces are functions the diamond serves from it."),
    );
  };
  sync.draw(() => draw());

  const press = sync.main(
    sync.gate(
      verb("Press Booster A and cut it in", "Adds the practice gem's 9 functions to your pocket diamond in one change: diamondCut Add, pointing at the ExampleFacetA this world already deployed. Only a diamond's owner may cut it, and this one is yours.", async () => {
        const a = lab("ExampleFacetA");
        const sels = selectorsOf("ExampleFacetA");
        await cut([[a, FacetCutAction.Add, sels]], ZeroAddress, "0x", { label: "Cut in ExampleFacetA" });
        return sels.length;
      }, { icon: "💠", fn: "DiamondCutFacet.diamondCut", xp: 40, feature: "lab-add", quest: "cut", sound: "cut", win: true, done: "Booster A is part of your pocket diamond", after: async (n) => {
        flash("rgba(255, 122, 198, .3)", 360);
        holder.fx.burst(50, 50, { kind: "magic", count: 40 });
        await reveal({ title: "Booster A", subtitle: `${n} functions cut into your pocket diamond`, icon: "💠", rarity: "rare", note: "ExampleFacetA is now one of your pocket diamond's facets. Its loupe is in the lab's Workbench." });
      } }),
      (st) => (st.aIn ? "Booster A is already cut in. Melt it down at the chisel to press it again." : null),
    ),
    "lab-add",
  );
  const twice = sync.gate(
    verb("Try to cut it in twice", "Tries to add setValue a second time. The diamond won't hold two of the same function, so it refuses (diamondCut Add: CannotAddFunctionToDiamondThatAlreadyExists)", async () => {
      const a = lab("ExampleFacetA");
      return cut([[a, FacetCutAction.Add, [A("setValue")]]], ZeroAddress, "0x", { label: "Add setValue twice", onChain: true });
    }, { icon: "♊", kind: "ghost", expectRevert: true, revertText: "One face per function", xp: 10, done: "Add it twice", fn: "DiamondCutFacet.diamondCut" }),
    (st) => (!st.aIn ? "Cut Booster A in first." : null),
  );
  const el = sync.station(
    station({
      icon: "⚗️",
      title: "The bench",
      desc: "The gem shows the lab's eleven practice functions. A lit face is one your pocket diamond can run right now; pink came from Booster A, violet from Booster v2. Watch it change with every cut (it's read from its loupe).",
      wide: true,
      tags: [{ text: "💠 Your pocket diamond", kind: "ice", tip: "Every cut here goes to the pocket diamond you own. Only its owner may cut a diamond, and that's you." }],
      children: [h("div.pl-lab-bench", holder, side)],
      actions: [press, twice],
    }),
    "lab-add",
  );
  return { el, holder };
}

// --- the power cell: setValue / getValue ---------------------------------------------------------
function powerCell(sync, gem) {
  const input = h("input", { type: "number", min: 0, step: 1, value: "4663", "aria-label": "Power level", "data-tip": "A whole number to store in the facet's own storage, inside the diamond" });
  const readout = h("b.pl-lab-power", "—");
  const cell = h("div.pl-lab-cell", { "data-tip": "getValue(): read from the diamond" }, h("i.pl-lab-cell-fill"), h("span.pl-lab-cell-text", "⚡ ", readout));
  let last = null;
  const read = async (quiet = false) => {
    const st = bench();
    if (!st.aIn) {
      readout.textContent = "no cell";
      cell.style.setProperty("--fill", "0%");
      return null;
    }
    const v = await (quiet ? pread : pview)(st.replaced ? "ExampleFacetB" : "ExampleFacetA", "getValue");
    return v;
  };
  const draw = async () => {
    const v = await read(true).catch(() => null);
    if (v === null) return;
    if (last !== null && v !== last) countUp(readout, Number(last), Number(v));
    else readout.textContent = Number(v).toLocaleString("en-US");
    cell.style.setProperty("--fill", `${Math.min(100, Number(v) / 100)}%`);
    last = v;
  };
  sync.draw(() => draw());
  const charge = sync.main(
    sync.gate(
      verb("Charge the cell", "Stores your number inside the diamond: setValue(power) writes to a spot the facet reserves in the diamond's storage (an ERC-7201 slot)", () => psend("ExampleFacetA", "setValue", [BigInt(Math.max(0, Math.floor(Number(input.value || 0))))], { label: "Lab: setValue" }), {
        icon: "⚡", kind: "gold", xp: 20, feature: "lab-power", sound: "boost", done: `Power stored in the diamond`, fx: "sparks",
        after: () => gem.holder.fx.burst(50, 50, { kind: "sparks", count: 24 }),
      }),
      (st) => (!st.aIn ? "Cut Booster A in first: setValue is one of its functions." : null),
    ),
    "lab-power",
  );
  const readBtn = sync.gate(
    verb("Read the cell", "Reads the stored number back through the diamond: getValue()", async () => {
      const v = await read();
      if (v === null) throw refuse("There is no cell yet.");
      return v;
    }, { icon: "🔋", kind: "ghost", done: "Read through the diamond", float: (v) => `getValue() = ${Number(v).toLocaleString("en-US")}`, floatKind: "info" }),
    (st) => (!st.aIn ? "Cut Booster A in first." : null),
  );
  return sync.station(
    station({
      icon: "⚡",
      title: "The power cell",
      desc: "The practice gem keeps nothing itself: its number lives inside the diamond, so it survives when the gem's code is swapped out. (setValue writes to the facet's own ERC-7201 storage slot.)",
      children: [cell, h("label.field", "Power level", input), presets(input, [["4,663", "4663"], ["9,001", "9001"], ["1,337", "1337"]])],
      actions: [charge, readBtn],
    }),
    "lab-power",
  );
}

// --- the echo chamber: whoAmI / whoSent / pay / revertWith -----------------------------------------------
function echoChamber(sync) {
  let shouter = 0;
  const room = stage({ height: 120, cls: "pl-lab-echo" });
  const lines = h("div.pl-lab-echo-lines", h("p.dim", "Shout into the chamber and listen."));
  room.append(lines);
  const picker = castPicker({ value: 0, onPick: (i) => (shouter = i), label: "Who shouts" });
  const shout = sync.main(
    sync.gate(
      verb("Shout into the chamber", "Asks the gem who it is and who called it, as the character you picked. It answers \"the diamond\" and \"you\": the gem's code runs as the diamond. (whoAmI() is address(this); whoSent() is msg.sender.)", async () => {
        const from = C.accounts[shouter];
        const [i, s] = await Promise.all([pview("ExampleFacetA", "whoAmI", [], from), pview("ExampleFacetA", "whoSent", [], from)]);
        return { i, s };
      }, {
        icon: "📣", kind: "primary", done: "The chamber echoed", sound: "magic",
        after: ({ i, s }, b) => {
          if (master("lab-echo", b, 30)) {
            SFX.play("powerup");
            Story.check();
          }
          room.classList.remove("is-ringing");
          void room.offsetWidth;
          room.classList.add("is-ringing");
          clear(lines, h("p", h("code", "whoAmI()"), " → ", h("b", nameOf(i)), h("span.mute", ` ${short(i)}: the gem's code runs as the diamond itself`)), h("p", h("code", "whoSent()"), " → ", h("b", nameOf(s)), h("span.mute", ": the gem still sees who really called (msg.sender)")));
        },
      }),
      (st) => (!st.aIn ? "Cut Booster A in first: whoAmI and whoSent are its functions." : null),
    ),
    "lab-echo",
  );
  return sync.station(
    station({
      icon: "📣",
      title: "The echo chamber",
      desc: "Ask the gem who it is: it says it's the diamond, and that you're the one asking. That's how a facet works: its code runs inside the diamond. Let a friend shout too. (whoAmI and whoSent)",
      children: [room, picker],
      actions: [
        shout,
        sync.gate(verb("Fuel the gem", `Sends a pinch of ETH (${fmtAmount(ethAmount(0.01), 18, 6)} ETH) along with the call; the pocket diamond keeps it and the gem sees how much came (pay() is payable; msg.value)`, () => psend("ExampleFacetA", "pay", [], { value: ethAmount(0.01), label: "Lab: pay()" }), { icon: "⛽", kind: "gold", xp: 10, feature: "lab-fuel", fx: "gems", done: "The pocket diamond took its fuel", float: `+${fmtAmount(ethAmount(0.01), 18, 6)} ETH` }), (st) => (!st.aIn ? "Cut Booster A in first." : null)),
        sync.gate(verb("Spring the trap", "A function that always fails on purpose; its message comes all the way back to you through the diamond (revertWith(reason))", () => psend("ExampleFacetA", "revertWith", ["Gotcha! The facet reverted"], { onChain: true, label: "Lab: revertWith" }), { icon: "🪤", kind: "ghost", expectRevert: true, revertText: "Trap sprung", xp: 15, feature: "lab-trap", done: "Spring the trap", after: () => shake(room, 6, 300) }), (st) => (!st.aIn ? "Cut Booster A in first." : null)),
      ],
    }),
    "lab-echo",
  );
}

// --- the upgrade anvil: Replace -------------------------------------------------------------------
function upgradeAnvil(sync, gem) {
  const ver = h("b.pl-lab-ver", "—");
  const draw = async () => {
    const st = bench();
    ver.textContent = st.aIn ? `v${await pread("ExampleFacetA", "version").catch(() => "?")}` : "no gem";
  };
  sync.draw(() => draw());
  const up = sync.main(
    sync.gate(
      verb("Upgrade to v2", "Swaps in new code for version() and getValue() and adds two new functions, in one change. Your stored power survives. (diamondCut: Replace with ExampleFacetB, Add funcB1/funcB2.) Only its owner may: you.", async () => {
        const b = lab("ExampleFacetB");
        const before = await pview("ExampleFacetA", "getValue");
        await cut([[b, FacetCutAction.Replace, [B("version"), B("getValue")]], [b, FacetCutAction.Add, [B("funcB1"), B("funcB2")]]], ZeroAddress, "0x", { label: "Upgrade to ExampleFacetB" });
        const [v, after] = await Promise.all([pview("ExampleFacetB", "version"), pview("ExampleFacetB", "getValue")]);
        return { v, before, after };
      }, { icon: "⬆️", kind: "gold", fn: "DiamondCutFacet.diamondCut", xp: 50, feature: "lab-replace", quest: "cut", sound: "cut", win: true, done: "Upgraded: version() now comes from Booster v2", after: async (r) => {
        gem.holder.fx.burst(50, 50, { kind: "stars", count: 40 });
        await reveal({ title: "Booster v2", subtitle: `version() = ${r.v} (was 1)`, icon: "🔷", rarity: "epic", note: `getValue() = ${Number(r.after).toLocaleString("en-US")} (was ${Number(r.before).toLocaleString("en-US")}): storage survived the upgrade` });
      } }),
      (st) => (!st.aIn ? "Cut Booster A in first." : st.replaced ? "Already on v2. Melt the gem down at the chisel to do it again." : null),
    ),
    "lab-replace",
  );
  return sync.station(
    station({
      icon: "⬆️",
      title: "The upgrade anvil",
      desc: "Upgrade a function without moving house: same name, same address, new code behind it, and every stored value still there. (Replace keeps the selector and points it at a new facet.)",
      children: [h("div.pl-lab-vrow", h("span.dim", "version() says"), ver)],
      actions: [up],
    }),
    "lab-replace",
  );
}

// --- the chisel: Remove ------------------------------------------------------------------------------
function chisel(sync, gem) {
  const out = h("p.dim.pl-lab-out", "");
  const chip = sync.main(
    sync.gate(
      verb("Chip off func1 and func2", "Takes two functions out of the diamond: they vanish from the loupe and calls to them fall into the void (diamondCut Remove, facet address 0). Only its owner may: you.", () => cut([[ZeroAddress, FacetCutAction.Remove, [A("func1"), A("func2")]]], ZeroAddress, "0x", { label: "Remove func1, func2" }), {
        icon: "🔨", kind: "primary", fn: "DiamondCutFacet.diamondCut", xp: 40, feature: "lab-remove", quest: "cut", sound: "hammer", done: "func1 and func2 chipped off",
        after: () => (gem.holder.fx.burst(50, 50, { kind: "smoke", count: 26 }), shake(gem.holder, 5, 260)),
      }),
      (st) => (!st.aIn ? "Cut Booster A in first." : !st.funcIn ? "func1 and func2 are already off. The ritual circle puts them back." : null),
    ),
    "lab-remove",
  );
  const poke = sync.gate(
    verb("Poke func1()", "Calls func1() through the diamond: it answers while it's there, and says FunctionNotFound once it's chipped off", async () => {
      try {
        const v = await pview("ExampleFacetA", "func1");
        clear(out, `func1() → ${v}: still in the diamond.`);
        return { ok: true };
      } catch (e) {
        clear(out, `func1() → ${e.decoded?.name ?? "reverted"}: ${e.decoded?.text ?? e.message}`);
        return { ok: false };
      }
    }, { icon: "👉", kind: "ghost", done: "Poked func1()", float: (r) => (r.ok ? "it answered" : "FunctionNotFound"), floatKind: "info" }),
    (st) => (!st.aIn ? "Cut Booster A in first." : null),
  );
  const melt = sync.gate(
    verb("Melt the gem down", "Takes every practice function back out of your pocket diamond, so you can press the gem again from scratch (diamondCut Remove of everything ExampleFacetA and ExampleFacetB serve). Only its owner may: you.", async () => {
      const st = bench();
      const mine = PK.facets.filter((f) => f.facet === st.addrA || f.facet === st.addrB).flatMap((f) => f.selectors);
      if (!mine.length) throw refuse("Nothing of the lab's is in your pocket diamond.");
      await cut([[ZeroAddress, FacetCutAction.Remove, mine]], ZeroAddress, "0x", { label: "Melt down the lab gem" });
      return mine.length;
    }, { icon: "🔥", kind: "ghost", fn: "DiamondCutFacet.diamondCut", xp: 10, quest: "cut", sound: "crash", done: "The gem is melted down", after: () => gem.holder.fx.burst(50, 50, { kind: "smoke", count: 40 }) }),
    (st) => (!st.aIn && !st.labCount ? "The bench is already empty." : null),
  );
  const rugger = verb("Rugger grabs the chisel", "Rugger tries to chip setValue off your pocket diamond from his own account. Only its owner may change it, so it refuses him (diamondCut: NotContractOwner)", () => psend("DiamondCutFacet", "diamondCut", [[[ZeroAddress, FacetCutAction.Remove, [A("setValue")]]], ZeroAddress, "0x"], { from: C.accounts[2], onChain: true, label: "🦹 Rugger: Remove setValue" }), { icon: "🦹", kind: "ghost", expectRevert: true, revertText: "Rugger can't cut", xp: 10, done: "Rugger grabs the chisel" });
  return sync.station(
    station({
      icon: "🔨",
      title: "The chisel",
      desc: "Take functions out of the diamond. Chip two off, poke one to hear the void, or melt the whole gem down and start over. (A Remove cut: facet address 0 and the selectors to drop.)",
      children: [out, say(2, "Give me that chisel. I'll take your setValue off for you…")],
      actions: [chip, poke, melt, rugger],
    }),
    "lab-remove",
  );
}

// --- the ritual circle: inits ------------------------------------------------------------------------
function ritualCircle(sync, gem) {
  const out = h("p.dim.pl-lab-out", "");
  const ring = h("div.pl-lab-ring", { "aria-hidden": "true" }, h("span", "✶"), h("span", "✶"), h("span", "✶"), h("span", "✶"));
  const glowRing = () => {
    ring.classList.remove("is-lit");
    void ring.offsetWidth;
    ring.classList.add("is-lit");
  };
  const ritual = sync.main(
    sync.gate(
      verb("Restore them by ritual", "Puts func1 and func2 back and sets the power to 777 in the very same change (diamondCut with an initialiser: ExampleInit.init(777)). Only its owner may: you.", async () => {
        const st = bench();
        const a = lab("ExampleFacetA");
        const init = lab("ExampleInit");
        await cut([[a, FacetCutAction.Add, [A("func1"), A("func2")]]], init, iface("ExampleInit").encodeFunctionData("init", [777n]), { label: "Cut + ExampleInit.init(777)" });
        return pview(st.replaced ? "ExampleFacetB" : "ExampleFacetA", "getValue");
      }, { icon: "🕯️", kind: "primary", fn: "DiamondCutFacet.diamondCut", xp: 50, feature: "lab-init", quest: "cut", sound: "cut", done: "Ritual complete: the cut and its init ran together", after: (v) => (glowRing(), clear(out, `getValue() = ${Number(v).toLocaleString("en-US")}: set by the initialiser, inside the same cut.`)) }),
      (st) => (!st.aIn ? "Cut Booster A in first." : st.funcIn ? "func1 and func2 are in. Chip them off at the chisel first, then restore them here." : null),
    ),
    "lab-init",
  );
  const combo = sync.main(
    sync.gate(
      verb("Combo ritual", "Runs two setup steps in one change without adding any functions: sets the power to 1,234 and registers the Lab hallmark. (An init-only diamondCut through DiamondMultiInit.) Only its owner may: you.", async () => {
        const init = lab("ExampleInit");
        const multi = lab("DiamondMultiInit");
        const ei = iface("ExampleInit");
        const data = iface("DiamondMultiInit").encodeFunctionData("multiInit", [[init, init], [ei.encodeFunctionData("init", [1234n]), ei.encodeFunctionData("registerInterface", [LAB_IFACE])]]);
        await cut([], multi, data, { label: "Init-only cut: DiamondMultiInit" });
        return pview("DiamondLoupeFacet", "supportsInterface", [LAB_IFACE]);
      }, { icon: "🔮", kind: "gold", fn: ["DiamondCutFacet.diamondCut", "DiamondLoupeFacet.supportsInterface"], xp: 50, feature: "lab-multi", quest: "cut", sound: "magic", fx: "magic", done: "Combo ritual: two initialisers in one cut", after: (lit) => (glowRing(), clear(out, `Power set to 1,234, and supportsInterface(${LAB_IFACE}) now answers ${lit} on your pocket diamond: its Lab hallmark is lit (the Forge's hallmark test can check it).`)) }),
      (st) => (!st.aIn ? "Cut Booster A in first." : null),
    ),
    "lab-multi",
  );
  return sync.station(
    station({
      icon: "🔮",
      title: "The ritual circle",
      desc: "A change to the diamond can bring its own setup with it: set a value, register a hallmark, all in the same moment. (diamondCut runs an initialiser; DiamondMultiInit chains several.)",
      children: [ring, out],
      actions: [ritual, combo],
    }),
    "lab-init",
    "lab-multi",
  );
}

// --- the blast chamber: atomic rollback -------------------------------------------------------------
function blastChamber(sync, gem) {
  const room = stage({ height: 110, cls: "pl-lab-blast" });
  const line = h("p.pl-lab-blast-line", "A cut whose initialiser reverts. Watch the function count.");
  room.append(line);
  const boom = sync.main(
    sync.gate(
      verb("Botch a ritual", "A change whose setup step fails on purpose: the whole change is undone and nothing it tried stays (diamondCut with RevertingInit.fail)", async () => {
        const st = bench();
        const a = lab("ExampleFacetA");
        const bad = lab("RevertingInit");
        const target = st.funcIn ? A("revertWith") : A("func1");
        const op = st.funcIn ? FacetCutAction.Remove : FacetCutAction.Add;
        const count = async () => (await pview("DiamondLoupeFacet", "facets")).reduce((n, f) => n + (f.functionSelectors ?? f[1]).length, 0);
        const before = await count();
        try {
          await cut([[op === FacetCutAction.Remove ? ZeroAddress : a, op, [target]]], bad, iface("RevertingInit").encodeFunctionData("fail"), { label: "Cut + RevertingInit.fail()", onChain: true });
        } catch (e) {
          const after = await count();
          flash("rgba(255, 93, 93, .35)", 320);
          shake(room, 10, 420);
          room.fx.burst(50, 55, { kind: "smoke", count: 30 });
          room.fx.text(50, 45, "ROLLED BACK", { kind: "crit", big: true });
          SFX.play("crash");
          clear(line, `It tried to ${op === FacetCutAction.Remove ? "remove" : "add"} 1 function. Before: ${before.toLocaleString("en-US")} functions · after: ${after.toLocaleString("en-US")}. Nothing changed.`);
          throw e;
        }
        return true;
      }, { icon: "💥", kind: "danger", fn: "DiamondCutFacet.diamondCut", expectRevert: true, revertText: "Rolled back", xp: 40, feature: "lab-atomic", done: "Botched ritual" }),
      (st) => (!st.aIn ? "Cut Booster A in first." : null),
    ),
    "lab-atomic",
  );
  return sync.station(
    station({
      icon: "💥",
      title: "The blast chamber",
      desc: "A change to the diamond is all or nothing: if any part fails, every part is undone. You can't half-upgrade a diamond. (One diamondCut is one transaction.)",
      children: [room],
      actions: [boom],
    }),
    "lab-atomic",
  );
}
