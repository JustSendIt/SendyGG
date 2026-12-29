// A world's own diamond (the editor's 💎 tab, and the Diamond Hall a world can stand for its visitors). It is an
// ERC-2535 Send diamond of the player's own, with the Send diamond's core (Cut, Loupe, Ownership) as its starting
// kit and facets they add:
//   - the Cutting Lab's practice gem (ExampleFacetA, already deployed on the practice chain: one cut);
//   - a facet from a template (templates.js: a few words and numbers, no code);
//   - their own Solidity, compiled in this browser by solc 0.8.34 in a locked-down worker (solc-worker.js).
// Everything is tried on the practice chain first: the pocket diamond (game.js forgePocket: one transaction, the
// server's practice account for them), the facet deployed and cut in, every function tried. Then, and only for code
// that passed there, Robinhood Chain Testnet (46630): deployed and signed from the player's own wallet, each
// transaction said to be the testnet's before it's signed. Never mainnet (4663), never the owner's keys.
import { C, FacetCutAction, ZeroAddress, bytecodeOf, getAddress, iface, loupe, rpc, selectorsOf, send } from "../chain.js";
import { forgePocket, me } from "../game.js";
import { NET, Wallet, isRejection } from "../net.js";
import { Interface, keccak256 } from "/vendor/ethers.min.js";
import { TEMPLATES, TEMPLATE_SIGS, starterSource, templateById } from "./templates.js";
import { el } from "./ui.js";
import { P } from "../state.js";
import { toast } from "../ui.js";

export const TESTNET = { id: 46630, hex: "0xb626", name: "Robinhood Chain Testnet", rpc: "https://rpc.testnet.chain.robinhood.com", explorer: "https://explorer.testnet.chain.robinhood.com" };
const MAINNET = 4663n;
const CORE = ["DiamondCutFacet", "DiamondLoupeFacet", "OwnershipFacet"];
const userErr = (m) => Object.assign(new Error(m), { userFacing: true });
const OWN_KEY = (h) => `kit.facet.${h}`;

// --- compiling (the worker) ---------------------------------------------------------------------------------------
let worker = null, seq = 0;
const waiting = new Map();
/** Compiles one file in the locked worker: { name, abi, bytecode, hash, warnings } or throws with the compiler's errors. */
export function compileFacet(name, source, { timeout = 60_000 } = {}) {
  if (!worker) {
    worker = new Worker("/js/kit/solc-worker.js");
    worker.onmessage = (e) => {
      const w = waiting.get(e.data?.id);
      if (!w) return;
      waiting.delete(e.data.id);
      clearTimeout(w.timer);
      e.data.error ? w.no(userErr(e.data.error)) : w.ok(e.data.out);
    };
  }
  const id = ++seq;
  return new Promise((ok, no) => {
    const timer = setTimeout(() => {
      waiting.delete(id);
      worker?.terminate();
      worker = null;
      no(userErr("The compiler took too long: try a smaller facet."));
    }, timeout);
    waiting.set(id, { ok, no, timer });
    worker.postMessage({ id, name, source });
  }).then((out) => {
    const errors = (out.errors ?? []).filter((x) => x.severity === "error");
    if (errors.length) throw userErr(errors.map((x) => x.formattedMessage ?? x.message).join("\n").slice(0, 2000));
    const file = out.contracts?.[`${name}.sol`] ?? {};
    const c = file[name] ?? Object.values(file)[0];
    if (!c?.evm?.bytecode?.object) throw userErr(`No contract called ${name} in the code (name the contract ${name}).`);
    const bytecode = "0x" + c.evm.bytecode.object;
    if (bytecode.length > 2 + 2 * 24_576) throw userErr("This facet is over the 24 KB contract size limit.");
    const abi = c.abi.filter((x) => x.type === "function");
    if (!abi.length) throw userErr("A facet needs at least one external function.");
    return { name, abi, bytecode, hash: keccak256(bytecode), warnings: (out.errors ?? []).filter((x) => x.severity !== "error").length };
  });
}
const selectorsOfAbi = (abi) => {
  const i = new Interface(abi);
  return abi.map((f) => i.getFunction(f.name, f.inputs.map((x) => x.type)).selector);
};

// --- the two chains -----------------------------------------------------------------------------------------------
/** A read on either chain, whichever this tab plays on: the game's own gated RPC for it. */
async function readCall(net, to, data) {
  if ((net === "testnet") === Boolean(NET.testnet)) return rpc("eth_call", [{ to, data }, "latest"]);
  const r = await fetch(net === "testnet" ? "/rpc/testnet" : "/rpc", { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_call", params: [{ to, data }, "latest"] }) });
  const j = await r.json();
  if (j.error) throw Object.assign(new Error(j.error.message), { data: j.error.data });
  return j.result;
}
/** The player's own wallet on Robinhood Chain Testnet (never mainnet): { provider, account, name }. */
export async function testnetWallet() {
  const list = await Wallet.list();
  if (!list.length) throw userErr("No wallet in this browser. Install Robinhood Wallet (or another) to deploy on the testnet.");
  const w = list[0]; // (Robinhood Wallet first: net.js)
  let account;
  try {
    [account] = await w.provider.request({ method: "eth_requestAccounts" });
  } catch (e) {
    throw userErr(isRejection(e) ? "You didn't connect your wallet." : `Your wallet said no: ${e?.message ?? e}`);
  }
  const chain = async () => BigInt(await w.provider.request({ method: "eth_chainId" }));
  if ((await chain()) !== BigInt(TESTNET.id)) {
    try {
      await w.provider.request({ method: "wallet_switchEthereumChain", params: [{ chainId: TESTNET.hex }] });
    } catch (e) {
      if (isRejection(e)) throw userErr("Your wallet stayed on its chain: the kit deploys only on Robinhood Chain Testnet.");
      await w.provider.request({ method: "wallet_addEthereumChain", params: [{ chainId: TESTNET.hex, chainName: TESTNET.name, rpcUrls: [TESTNET.rpc], nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 }, blockExplorerUrls: [TESTNET.explorer] }] });
    }
  }
  const now = await chain();
  if (now === MAINNET) throw userErr("Your wallet is on Robinhood Chain mainnet. The World Kit never deploys there: switch it to the testnet (46630).");
  if (now !== BigInt(TESTNET.id)) throw userErr(`Your wallet is on chain ${now}, not Robinhood Chain Testnet (46630).`);
  return { provider: w.provider, account: getAddress(account), name: w.info?.name ?? "your wallet" };
}
/**
 * One testnet transaction from the player's wallet: the chain checked again, a sheet saying it's the testnet's
 * (test ETH only) before the wallet asks, then its receipt. → receipt
 */
async function testnetSend(kit, wal, { data, to = null, label }) {
  if (BigInt(await wal.provider.request({ method: "eth_chainId" })) !== BigInt(TESTNET.id)) throw userErr("Your wallet left Robinhood Chain Testnet: nothing was sent.");
  const go = await new Promise((res) =>
    kit.ui.sheet({
      kicker: "Robinhood Chain TESTNET (46630)",
      title: label,
      text: `This is a testnet transaction: it uses test ETH only, never real money.\n\n${wal.name} will ask you to sign it. Check that it says Robinhood Chain Testnet before you do.`,
      buttons: [{ label: "Sign it on the testnet", primary: true, run: () => res(true) }, { label: "Cancel", run: () => res(false) }],
      onClose: () => res(false),
    }),
  );
  if (!go) throw userErr("Canceled: nothing was sent.");
  // again now: the wallet may have moved while the sheet was open; and the transaction itself names the testnet
  if (BigInt(await wal.provider.request({ method: "eth_chainId" })) !== BigInt(TESTNET.id)) throw userErr("Your wallet left Robinhood Chain Testnet while the sheet was open: nothing was sent.");
  let hash;
  try {
    hash = await wal.provider.request({ method: "eth_sendTransaction", params: [{ from: wal.account, chainId: TESTNET.hex, data, ...(to ? { to } : {}) }] });
  } catch (e) {
    throw userErr(isRejection(e) ? "You canceled it in your wallet." : /insufficient funds/i.test(e?.message ?? "") ? "Your wallet needs a little test ETH for gas: get some from the Robinhood Chain Testnet faucet." : `Your wallet said no: ${e?.message ?? e}`);
  }
  for (let i = 0; i < 240; i++) {
    const r = await wal.provider.request({ method: "eth_getTransactionReceipt", params: [hash] });
    if (r) {
      if (Number(r.status) !== 1) throw userErr(`${label}: the transaction failed on the chain (${hash}).`);
      return r;
    }
    await new Promise((s) => setTimeout(s, i < 10 ? 400 : 1500));
  }
  throw userErr(`No receipt for ${hash} yet: check the explorer.`);
}
/** A practice transaction (the server's practice account for this player). → result */
async function practiceSend(o) {
  if (NET.testnet) throw userErr("Tests run on the practice chain: switch this tab to practice (the 🧪 pill) to test.");
  const from = me();
  if (!from) throw userErr("Sign up (free, no wallet) to test on the practice chain.");
  return send({ from, ...o });
}
const cutData = (addr, sels) => iface("DiamondCutFacet").encodeFunctionData("diamondCut", [[[addr, FacetCutAction.Add, sels]], ZeroAddress, "0x"]);

// --- what a facet is (in the world's document) ----------------------------------------------------------------------
/** The facet's code: a template's (made again from its words) or the player's own (kept in this browser). */
async function codeOf(slug, f) {
  if (f.kind === "template") {
    const t = templateById(f.template);
    if (!t) throw userErr("That template isn't in the kit any more.");
    const source = t.source(slug, f.values ?? {});
    return { name: /\bcontract (\w+)/.exec(source)[1], source };
  }
  if (f.kind === "own") {
    const raw = localStorage.getItem(OWN_KEY(f.hash));
    if (!raw) throw userErr("This facet's code was written in another browser: paste it in again here to deploy it.");
    return JSON.parse(raw);
  }
  throw userErr("Unknown facet.");
}
/** A plain description of a facet's functions: "counterBump() · counterValue() → uint256". */
const sig = (f) => `${f.name}(${f.inputs.map((x) => `${x.type} ${x.name}`.trim()).join(", ")})${f.outputs?.length ? ` → ${f.outputs.map((x) => x.type).join(", ")}` : ""}`;

// --- try a function ---------------------------------------------------------------------------------------------
/** A form for each function of `abi` on `diamond` (net "local" | "testnet"): reads at once, writes as a transaction. */
export function functionForms(kit, { abi, diamond, net, wallet = null, visitor = false }) {
  const box = el("div.kit-dm-fns");
  const I = new Interface(abi);
  for (const f of abi) {
    const read = f.stateMutability === "view" || f.stateMutability === "pure";
    const inputs = f.inputs.map((x) => {
      const i = el("input");
      i.placeholder = `${x.name || "value"} (${x.type})`;
      i.setAttribute("aria-label", `${f.name}: ${x.name || x.type}`);
      return i;
    });
    const out = el("small.kit-dm-out");
    const b = el("button.kit-ed-btn", read ? "Read" : net === "testnet" ? "Send (testnet)" : "Send (practice)");
    b.type = "button";
    b.onclick = async () => {
      out.textContent = "…";
      try {
        const args = f.inputs.map((x, k) => {
          const v = inputs[k].value.trim();
          return /\[\]$/.test(x.type) ? JSON.parse(v || "[]") : x.type === "bool" ? v === "true" : v;
        });
        const data = I.encodeFunctionData(f.name, args);
        if (read) {
          const r = I.decodeFunctionResult(f.name, await readCall(net, diamond, data));
          out.textContent = `→ ${[...r].map((v) => String(v)).join(", ") || "(nothing)"}`;
        } else if (visitor && net !== "testnet" && !(await confirmCall(kit, f, args, diamond))) {
          out.textContent = "Canceled: nothing was sent.";
        } else if (net === "testnet") {
          const w = wallet ?? (await testnetWallet());
          const rc = await testnetSend(kit, w, { to: diamond, data, label: `Call ${f.name} on your diamond` });
          out.textContent = `✓ done (${rc.transactionHash.slice(0, 10)}…)`;
        } else {
          const r = await practiceSend({ to: diamond, data, label: `${f.name} on the world's diamond` });
          out.textContent = `✓ done (${String(r.hash).slice(0, 10)}…)`;
        }
      } catch (e) {
        const reason = e?.decoded?.text ?? e?.reason ?? e?.shortMessage ?? e?.message ?? String(e);
        out.textContent = `✗ ${String(reason).slice(0, 200)}`;
      }
      if (!out.isConnected) toast(out.textContent, { ms: 4500 }); // (a confirm sheet took the Hall's place: say how it went)
    };
    box.append(el("div.kit-dm-fn", null, [el("code", sig(f)), ...inputs, b, out]));
  }
  return box;
}

// --- the editor's tab ---------------------------------------------------------------------------------------------
/**
 * Draws the 💎 tab into `body`. ctx: { kit, spec, doc, apply(next), redraw() }.
 */
export function drawDiamond(body, ctx) {
  const { kit, spec } = ctx;
  const doc = ctx.doc;
  const D = doc.diamond ?? {};
  const facets = D.facets ?? [];
  const setD = (fn) => {
    const next = JSON.parse(JSON.stringify(ctx.doc)); // (the editor's document now: a step's change never undoes the last)
    next.diamond = { ...(next.diamond ?? {}) };
    fn(next.diamond);
    return ctx.apply(next);
  };
  const btn = (label, run, primary = false) => {
    const b = el("button.kit-ed-btn", label);
    b.type = "button";
    if (primary) b.classList.add("is-primary");
    b.onclick = async () => {
      b.disabled = true;
      status.textContent = "Working…";
      try {
        await run();
        status.textContent = "";
      } catch (e) {
        status.textContent = `✗ ${e?.decoded?.text ?? e?.message ?? e}`;
      } finally {
        b.disabled = false;
      }
    };
    return b;
  };
  const status = el("p.kit-ed-hint.kit-dm-status");
  const explorer = (a) => {
    const x = el("button.kit-ed-btn", "Explorer ↗");
    x.type = "button";
    x.onclick = () => kit.ui.leave(`${TESTNET.explorer}/address/${a}`, { title: "Your diamond on the testnet explorer" });
    return x;
  };
  body.append(
    el("p.kit-ed-hint", "Your world's own diamond (ERC-2535): the Send diamond's core to start, then facets you add. Everything is tried on the practice chain first; only what passed there goes to Robinhood Chain Testnet, from your own wallet. Never mainnet."),
    el("p.kit-ed-hint", NET.testnet ? "This tab plays on Robinhood Chain Testnet: tests need the practice chain (the 🧪 pill)." : "This tab plays on the practice chain: tests here are free."),
    status,
  );

  // 1. the diamonds
  const card1 = el("div.kit-ed-card", null, [el("b", "1 · Your diamond")]);
  if (D.local) card1.append(el("small", `Practice: ${D.local}`));
  else
    card1.append(
      btn("💠 Forge a test diamond (practice, free)", async () => {
        const p = await (NET.testnet ? Promise.reject(userErr("Switch this tab to the practice chain (🧪) to forge a test diamond.")) : forgePocket());
        await setD((d) => (d.local = p.addr));
      }, true),
    );
  if (D.testnet) card1.append(el("small", `Testnet: ${D.testnet}`), explorer(D.testnet));
  body.append(card1);

  // 2. facets
  const card2 = el("div.kit-ed-card", null, [el("b", "2 · Add a facet, test it on practice")]);
  if (!D.local) card2.append(el("small", "Forge a test diamond first."));
  else {
    // the Cutting Lab's practice gem
    const gem = facets.find((f) => f.kind === "booster");
    if (!gem)
      card2.append(
        el("div.kit-dm-kit", null, [
          el("span", "Starter kit: the Cutting Lab's practice gem (9 functions, already on the practice chain)."),
          btn("Cut it in", async () => {
            const at = P_world("ExampleFacetA");
            const sels = selectorsOf("ExampleFacetA");
            await clashCheck("local", D.local, sels);
            await practiceSend({ to: D.local, data: cutData(at, sels), label: "Cut the practice gem into your world's diamond" });
            await setD((d) => (d.facets = [...(d.facets ?? []), { id: "gem", name: "Practice gem", kind: "booster", local: at, abi: iface("ExampleFacetA").fragments.filter((x) => x.type === "function").map((x) => JSON.parse(x.format("json"))) }]));
          }),
        ]),
      );
    // the templates
    for (const t of TEMPLATES) {
      if (facets.some((f) => f.template === t.id)) continue;
      const vals = {};
      const ins = t.fields.map((fd) => {
        const i = el("input");
        i.type = fd.type === "number" ? "number" : "text";
        i.value = String(fd.def);
        if (fd.type === "number") (i.min = fd.min), (i.max = fd.max);
        else i.maxLength = fd.max;
        i.setAttribute("aria-label", fd.label);
        i.onchange = () => (vals[fd.key] = i.value);
        vals[fd.key] = fd.def;
        return el("label.kit-ed-field", null, [el("span", fd.label), i]);
      });
      card2.append(
        el("div.kit-dm-tpl", null, [
          el("b", t.name),
          el("small", t.about),
          ...ins,
          btn(`Make & test ${t.name}`, async () => {
            const f = { id: t.id, name: t.name, kind: "template", template: t.id, values: { ...vals } };
            await testFacet(f);
          }),
        ]),
      );
    }
    // their own code
    const src = el("textarea.kit-dm-code");
    src.spellcheck = false;
    src.maxLength = 24 * 1024;
    src.value = starterSource(spec.slug ?? "my");
    src.setAttribute("aria-label", "Your facet's Solidity");
    const nm = el("input");
    nm.value = "MyFacet";
    nm.setAttribute("aria-label", "Your contract's name");
    card2.append(
      el("div.kit-dm-tpl", null, [
        el("b", "Your own Solidity"),
        el("small", "One file, solc 0.8.34, no imports. Keep your data at an ERC-7201 slot of your own and start your functions with a word of your own, so they never clash with the core's."),
        el("label.kit-ed-field", null, [el("span", "Contract name"), nm]),
        src,
        btn("Compile & test on practice", async () => {
          const c = await compileFacet(nm.value.trim(), src.value);
          localStorage.setItem(OWN_KEY(c.hash), JSON.stringify({ name: c.name, source: src.value }));
          await testFacet({ id: `own${facets.filter((f) => f.kind === "own").length + 1}`, name: c.name, kind: "own", hash: c.hash }, c);
        }),
      ]),
    );
  }
  body.append(card2);

  // the facets it has, each with its functions to try
  for (const f of facets) {
    const c = el("div.kit-ed-card", null, [el("b", f.name), el("small", `${f.local ? "practice ✓" : ""}${f.testnet ? " · testnet ✓" : ""}`)]);
    if (D.local && f.local) c.append(el("small", "Try it on practice:"), functionForms(kit, { abi: f.abi, diamond: D.local, net: "local" }));
    if (D.testnet && f.testnet) c.append(el("small", "On the testnet:"), functionForms(kit, { abi: f.abi, diamond: D.testnet, net: "testnet" }));
    body.append(c);
  }

  // 3. the testnet
  const ready = facets.filter((f) => f.local && (f.kind === "booster" || (D.tested ?? []).includes(f.hash)));
  const card3 = el("div.kit-ed-card", null, [
    el("b", "3 · Go live on Robinhood Chain Testnet"),
    el("small", "From your own wallet, on the testnet only (chain 46630, test ETH). Every transaction is shown first. The core takes 5 transactions; each facet two more (deploy, then cut it in)."),
  ]);
  const todo = ready.filter((f) => !f.testnet);
  if (!D.testnet || todo.length)
    card3.append(
      btn(D.testnet ? `Add ${todo.length} tested facet${todo.length === 1 ? "" : "s"} on the testnet` : "🚀 Deploy my diamond on the testnet", async () => {
        const w = await testnetWallet();
        let addr = D.testnet;
        if (!addr) addr = await deployCoreTestnet(w);
        await setD((d) => (d.testnet = addr));
        for (const f of todo) {
          const own = f.kind === "booster" ? null : await codeOf(spec.slug, f);
          const code = own ? await compileFacet(own.name, own.source) : { name: "ExampleFacetA", bytecode: await bytecodeOf("ExampleFacetA"), abi: f.abi };
          if (f.kind !== "booster" && code.hash !== f.hash) throw userErr(`${f.name}'s code changed since it was tested: test it on practice again first.`);
          const sels = selectorsOfAbi(code.abi);
          await clashCheck("testnet", addr, sels, w);
          const dep = await testnetSend(kit, w, { data: code.bytecode, label: `Deploy ${f.name} (a facet)` });
          const at = getAddress(dep.contractAddress);
          await testnetSend(kit, w, { to: addr, data: cutData(at, sels), label: `Cut ${f.name} into your diamond` });
          await setD((d) => (d.facets = d.facets.map((x) => (x.id === f.id ? { ...x, testnet: at } : x))));
        }
        kit.ui.sheet({ kicker: TESTNET.name, title: "Your diamond is live on the testnet 🚀", text: `Its address: ${addr}\n\nAdd a Diamond Hall to your world (➕ Add → Kit buildings, then "When someone presses E here": the diamond) so visitors can try it.`, buttons: [{ label: "OK", primary: true }] });
      }, true),
    );
  body.append(card3);

  // --- the steps ---------------------------------------------------------------------------------------------------
  async function testFacet(f, compiled = null) {
    const own = compiled ? null : await codeOf(spec.slug, f);
    const code = compiled ?? (await compileFacet(own.name, own.source));
    const sels = selectorsOfAbi(code.abi);
    await clashCheck("local", D.local, sels);
    const dep = await practiceSend({ data: code.bytecode, label: `Deploy ${f.name} (practice)` });
    await practiceSend({ to: D.local, data: cutData(dep.contractAddress, sels), label: `Cut ${f.name} into your world's diamond (practice)` });
    // tested: deployed and cut in on practice, and its first read answers
    const firstRead = code.abi.find((x) => (x.stateMutability === "view" || x.stateMutability === "pure") && !x.inputs.length);
    if (firstRead) await readCall("local", D.local, new Interface(code.abi).encodeFunctionData(firstRead.name, []));
    await setD((d) => {
      d.facets = [...(d.facets ?? []).filter((x) => x.id !== f.id), { ...f, hash: code.hash, local: dep.contractAddress, abi: code.abi }];
      d.tested = [...new Set([...(d.tested ?? []), code.hash])].slice(-32);
    });
  }
  async function deployCoreTestnet(w) {
    const at = {};
    for (const name of [...CORE, C.world.core.init.contract]) {
      const r = await testnetSend(kit, w, { data: await bytecodeOf(name), label: `Deploy the core's ${name}` });
      at[name] = getAddress(r.contractAddress);
    }
    const cuts = CORE.map((n) => [at[n], FacetCutAction.Add, selectorsOf(n)]);
    const init = C.world.core.init;
    const data = (await bytecodeOf("Send")) + iface("Send").encodeDeploy([cuts, [w.account, at[init.contract], iface(init.contract).encodeFunctionData(init.function)]]).slice(2);
    const r = await testnetSend(kit, w, { data, label: "Deploy your diamond (Send), owned by your wallet" });
    return getAddress(r.contractAddress);
  }
}
/** A contract the practice world deployed (the Cutting Lab's gem): its address there. */
const P_world = (name) => {
  const at = P.world?.contracts?.[name];
  if (!at) throw userErr("The practice chain's Cutting Lab gem isn't here: switch this tab to the practice chain (🧪).");
  return at;
};
/** Refuses a cut whose selectors the diamond already has (a facet must add only new functions). */
async function clashCheck(net, diamond, sels, wal = null) {
  for (const s of sels) {
    const q = iface("DiamondLoupeFacet").encodeFunctionData("facetAddress", [s]);
    const raw = wal ? await wal.provider.request({ method: "eth_call", params: [{ to: diamond, data: q }, "latest"] }) : await readCall(net, diamond, q);
    const [addr] = iface("DiamondLoupeFacet").decodeFunctionResult("facetAddress", raw);
    if (addr !== ZeroAddress) throw userErr(`Your diamond already has a function with the selector ${s}: rename that function in your facet.`);
  }
}

/** A visitor's practice call, said in full before it's sent: the function, its values, the contract. */
const confirmCall = (kit, f, args, diamond) =>
  new Promise((res) =>
    kit.ui.sheet({
      kicker: "The practice chain (no real money)",
      title: `Call ${f.name}?`,
      text: `${f.name}(${args.map((a) => JSON.stringify(String(a))).join(", ")}) on the world's diamond ${diamond}, from your practice account.`,
      buttons: [{ label: "Send it", primary: true, run: () => res(true) }, { label: "Cancel", run: () => res(false) }],
      onClose: () => res(false),
    }),
  );
const jsonAbi = (sigs) => new Interface(sigs).fragments.filter((x) => x.type === "function").map((x) => JSON.parse(x.format("json")));
/** What a visitor may call on a facet: a template's own functions or the Lab gem's; for anything else, only its reads. */
function visitorAbi(f) {
  if (f.kind === "template") return TEMPLATE_SIGS[f.template] ? jsonAbi(TEMPLATE_SIGS[f.template]) : [];
  if (f.kind === "booster") return iface("ExampleFacetA").fragments.filter((x) => x.type === "function").map((x) => JSON.parse(x.format("json")));
  return (f.abi ?? []).filter((x) => x.stateMutability === "view" || x.stateMutability === "pure");
}
/** The game's own contracts (its diamond, the world's deployed parts) are never a world's diamond. */
const isGameContract = (addr) => {
  const a = String(addr).toLowerCase();
  return [P.world?.diamond, ...Object.values(P.world?.contracts ?? {})].some((x) => x && String(x).toLowerCase() === a);
};

// --- the Diamond Hall (a piece whose action is "diamond") ----------------------------------------------------------
export function diamondHall(kit, doc, title) {
  const D = doc.diamond ?? {};
  const s = kit.ui.sheet({
    kicker: doc.name,
    title: title || "The Diamond Hall",
    text: D.local || D.testnet ? "This world has its own ERC-2535 diamond: one contract address, its functions in facets you can add, swap or remove. Try its functions below." : "This world's maker hasn't forged its diamond yet.",
    buttons: [{ label: "Close", primary: true }],
  });
  for (const [net, addr] of [["testnet", D.testnet], ["local", D.local]]) {
    if (!addr) continue;
    s.body.append(el("p", `${net === "testnet" ? "Robinhood Chain Testnet" : "Practice chain"}: ${addr}`));
    if (net === "testnet") {
      const x = el("button.kit-btn", "See it on the testnet explorer ↗");
      x.type = "button";
      x.onclick = () => kit.ui.leave(`${TESTNET.explorer}/address/${addr}`, { title: "The testnet explorer" });
      s.body.append(x);
    }
    if (isGameContract(addr)) {
      s.body.append(el("p", "This world names one of the game's own contracts as its diamond: there's nothing to try here."));
      continue;
    }
    for (const f of D.facets ?? []) {
      const abi = f[net] ? visitorAbi(f) : [];
      if (abi.length) s.body.append(el("p", null, [el("b", f.name)]), functionForms(kit, { abi, diamond: addr, net, visitor: true }));
    }
  }
}
