// Round 5 of the e099c46 check, the client's half of the eggs: U27. After T12/T13 only the game's keeper (its operator)
// or the owner re-arms a waiting Capsule Egg crack, yet the Capsule Eggs row kept the holder's Settle gold for every
// crack past 256 blocks (`rearmDue`), so the press could only be refused, with a toast that named the bare error. Now
// the row dry-runs the settle from the player's wallet for a lapsed crack: a crack the chain says is waiting shows the
// keeper's re-arm as a status chip and a ghost Settle, and chain.js says what WorkshopCrackWaiting means. The page runs
// as written over a stand-in chain (client-harness.mjs): a test redraws the station and reads what it shows.
import { test } from "node:test";
import assert from "node:assert/strict";
import { Interface } from "ethers";
import { clear, clientUrl, find, h, live, realUrl, refuse, station, stationNamed, stub, textOf, verb, verbsIn } from "./client-harness.mjs";

const setT = globalThis.setTimeout;
globalThis.setTimeout = (...a) => {
  const t = setT(...a);
  t?.unref?.();
  return t;
};

const ME = "0x00000000000000000000000000000000000000a1";
const ROW = [7857n, 2143n, 0n, 0n, 0n, 0n];
/** A crack as workshopCrackOf returns it. */
const crackView = (id, o = {}) => ({
  id: BigInt(id), account: 7n, wallet: ME, eggTier: 0n, state: 1n, commitBlock: 100n, rearms: 0n, row: ROW, prizeTier: 0n, typeId: 0n,
  returnReason: 0n, settleable: false, rearmDue: false, lapsed: false, pellets: 0n, seqAt: 0n, ...o,
});

// --- a stand-in chain --------------------------------------------------------------------------------------------------
const world = { cracks: new Map(), dry: new Map(), calls: [] };
const refusal = (name) => Object.assign(new Error(name), { decoded: { name, args: [], text: name }, preflight: true, revert: true });
async function chainView(contract, fn, args = []) {
  const key = `${contract}.${fn}`;
  world.calls.push({ key, args });
  if (key === "WorkshopViewFacet.workshopTotals") return [0n, 0n, 0n, BigInt(world.cracks.size), 0n, 0n];
  if (key === "WorkshopViewFacet.workshopCrackOf") return world.cracks.get(Number(args[0])) ?? crackView(0, { account: 0n });
  if (key === "LedgerFacet.balanceOf") return 0n;
  if (key === "WorkshopEggFacet.workshopCrackSettle") {
    // the dry run of the holder's own settle: what the chain would answer this wallet
    const answer = world.dry.get(Number(args[0]));
    if (answer instanceof Error) throw answer;
    return answer ?? 2n;
  }
  throw new Error(`stand-in chain: no view ${key}`);
}
const G = { diamond: "0x00000000000000000000000000000000000d1a30", refreshers: new Set(), acting: 0, quiet: 0 };
stub("*", {
  h,
  clear,
  live,
  verb,
  station,
  refuse,
  grid: (...xs) => h("div.grid", ...xs),
  useCss: () => {},
  stat: (o) => h("span.stat", String(o?.label ?? "")),
  meter: () => h("div.meter"),
  countdown: () => h("span.countdown"),
  fmtSend: (wei) => `${wei} SEND`,
  pct: (bps) => `${Number(bps) / 100}%`,
  isOwner: () => false,
  eventOf: () => null,
  integer: (label, value = "1") => {
    const input = h("input", { type: "number", value, "aria-label": label });
    return { el: h("label.field", label, input), input, read: () => BigInt(input.value || 0) };
  },
  me: () => ME,
  view: (contract, fn, args) => chainView(contract, fn, args),
  quietly: (f) => f,
  sendAs: async () => ({ status: 1, logs: [] }),
  G,
  RH: { account: 7 },
  rhJoined: () => true,
  ownerDesk: () => null,
});
stub("chain.js", { makeId: (kind, sub) => (BigInt(kind) << 248n) | BigInt(sub), C: { accounts: [ME] }, NET: { testnet: false } });
stub("net.js", { NET: { testnet: false, rpcPath: "/rpc" } });

const page = (await import(clientUrl("game/play/workshop.js").replace(/$/, "?real"))).default;
page.play(h("main"));
const eggs = stationNamed("Capsule Eggs");
const body = eggs.opts.children.find((c) => c.draw);
const reset = () => {
  world.cracks.clear();
  world.dry.clear();
  world.calls.length = 0;
};
const rowOf = (id) => find(body, (e) => e.matches("div.row") && textOf(e).startsWith(`Crack #${id} `))[0];
const settleOf = (id) => verbsIn(rowOf(id), "Settle")[0];
const chipOf = (id) => find(rowOf(id), (e) => e.matches("span.chip"))[0] ?? null;
const dryRuns = () => world.calls.filter((c) => c.key === "WorkshopEggFacet.workshopCrackSettle").map((c) => Number(c.args[0]));

test("U27: a lapsed crack the chain says is waiting shows the keeper's re-arm as a chip and a ghost Settle, never gold", async () => {
  reset();
  // 1: lapsed with no stock (or stock back, before the keeper's retry): the holder's settle is refused
  world.cracks.set(1, crackView(1, { rearmDue: true }));
  world.dry.set(1, refusal("WorkshopCrackWaiting"));
  // 2: re-armed, and its fresh block lapsed too (T13): only the keeper re-arms it again
  world.cracks.set(2, crackView(2, { rearmDue: true, rearms: 1n, lapsed: true }));
  world.dry.set(2, refusal("WorkshopCrackWaiting"));
  await body.redraw();
  assert.equal(settleOf(1).o.kind, "ghost", "a press could only be refused: not the gold call to action");
  assert.deepEqual(dryRuns().sort(), [1, 2], "the holder's settle is dry-run for each lapsed crack");
  assert.match(textOf(chipOf(1)), /waiting for a restock: the game's keeper re-arms it/);
  assert.equal(settleOf(2).o.kind, "ghost");
  assert.match(textOf(chipOf(2)), /its fresh block lapsed too: the game's keeper re-arms it again/);
});

test("U27: a lapsed crack the holder's settle would hatch stays gold, and an on-time one is never dry-run", async () => {
  reset();
  world.cracks.set(1, crackView(1, { rearmDue: true })); // lapsed, its row's lowest tier in stock: anyone's settle hatches it
  world.dry.set(1, 2n);
  world.cracks.set(2, crackView(2, { settleable: true })); // on time
  world.cracks.set(3, crackView(3)); // too early
  world.cracks.set(4, crackView(4, { rearmDue: true })); // the read never ran (a gate limit): fall back on the view
  world.dry.set(4, Object.assign(new Error("busy"), { decoded: { name: "Reverted" }, preflight: true, revert: false }));
  await body.redraw();
  assert.deepEqual(dryRuns().sort(), [1, 4], "only lapsed cracks are asked");
  assert.equal(settleOf(1).o.kind, "gold");
  assert.equal(chipOf(1), null);
  assert.equal(settleOf(2).o.kind, "gold");
  assert.equal(settleOf(3).o.kind, "ghost");
  assert.equal(settleOf(4).o.kind, "gold", "an unanswered read keeps the view's own call");
  assert.equal(chipOf(4), null);
});

test("U25: the crack rows say the lowest-tier lapse, the Pellets payout and why an egg came back", async () => {
  reset();
  world.cracks.set(1, crackView(1, { rearmDue: true, lapsed: true }));
  world.dry.set(1, refusal("WorkshopCrackWaiting"));
  world.cracks.set(2, crackView(2, { state: 3n, returnReason: 2n }));
  world.cracks.set(3, crackView(3, { state: 4n, pellets: 90n }));
  await body.redraw();
  assert.match(textOf(rowOf(1)), /it hatches its row's lowest tier, or waits while that tier has no stock/);
  assert.doesNotMatch(textOf(body), /lowest tier with stock/);
  assert.match(textOf(rowOf(2)), /came back \(the wardrobe couldn't mint it\)/);
  assert.match(textOf(rowOf(3)), /paid 90 Pellets/);
  assert.doesNotMatch(eggs.opts.desc, /If nothing can be hatched, the egg comes back/);
  assert.match(settleOf(1).tip, /hatches its row's lowest tier \(never a re-roll, never a dearer tier, never the egg back\)/);
  assert.doesNotMatch(settleOf(1).tip, /gives the egg back instead of Pellets/);
});

test("U27: chain.js says what WorkshopCrackWaiting means instead of the bare error name", async () => {
  const realChain = await import(realUrl("chain.js"));
  const i = new Interface(["error WorkshopCrackWaiting(uint256 id)"]);
  const e = i.getError("WorkshopCrackWaiting");
  realChain.C.errors.set(e.selector, { contract: "WorkshopEggFacet", fragment: e });
  const d = realChain.decodeRevert(i.encodeErrorResult("WorkshopCrackWaiting", [12n]));
  assert.equal(d.name, "WorkshopCrackWaiting");
  assert.match(d.text, /^Capsule Egg crack #12 is waiting for a restock: the game's keeper re-arms it/);
});
