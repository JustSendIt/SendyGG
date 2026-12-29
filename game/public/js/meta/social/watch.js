// Looks change on the chain too. Season items are ledger tokens (ERC-6909 kind 9, id `9 << 248 | itemId`),
// and seasonLoadout(s) reads 0 for anything its account no longer holds (sold, listed on a Bazaar stall,
// sent away). The server re-reads everyone's loadout every 30 s; this notices sooner:
//   - your own moves that move a season item (a sale, a purchase, a gift, a claim) send {t:"look"} at once;
//   - while players are around, a light poll of the ledger's Transfer logs (every 8 s, new blocks only)
//     re-reads their loadouts in one seasonLoadouts call when a season item moved, and shows the change.
import { C, KIND, onTx, rpc } from "../../chain.js";
import { G, view } from "../../game.js";
import { P } from "../../state.js";
import { SLOTS } from "./looks.js";

const EVERY = 8000;
const isSeason = (id) => (BigInt(id) >> 248n) === BigInt(KIND.SEASON ?? 9);
const asLoadout = (row) => Object.fromEntries(SLOTS.map((s, i) => [s, Number(row?.[s] ?? row?.[i] ?? 0)]));
const same = (a = {}, b = {}) => SLOTS.every((s) => Number(a[s] ?? 0) === Number(b[s] ?? 0));

/** The ledger's ERC-6909 Transfer topic, from the build's own ABI. */
function transferTopic() {
  const is = (e) => e.type === "event" && e.name === "Transfer" && e.inputs.length === 5;
  const name = Object.keys(C.artifacts).find((n) => C.artifacts[n].abi.some(is)); // (its list as it was sent: none is read for this but that one)
  return name ? C.ifaces[name].fragments.find(is).topicHash : null;
}

export function watchLooks({ link, players, sendLook }) {
  const live = () => Boolean(P.world?.modules?.season && G.diamond);
  // your own transactions (sent from the wallet or relayed): a season item moved, so your look may have
  const off = onTx((t) => {
    if (!live() || !t?.status || !link.you || link.you.guest) return;
    const moved = (t.logs ?? []).some((l) => l?.name === "Transfer" && l.args && l.args.length >= 4 && isSeason(l.args[3] ?? l.args.id));
    if (moved) refresh(true);
  });

  let from = null, busy = false, timer = 0;
  async function refresh(mine = false) {
    if (!live()) return;
    const others = players.list.filter((p) => p.account > 0);
    const accounts = [...(link.you && !link.you.guest ? [link.you.account] : []), ...others.map((p) => p.account)];
    if (!accounts.length) return;
    let rows;
    try {
      rows = await view("SeasonsViewFacet", "seasonLoadouts", [accounts.map(BigInt)]);
    } catch {
      return;
    }
    accounts.forEach((a, i) => {
      const lo = asLoadout(rows[i]);
      if (link.you && a === link.you.account && !link.you.guest) {
        if (!same(lo, players.me.loadout)) {
          players.setMine({ loadout: lo });
          sendLook();
        } else if (mine) sendLook();
        return;
      }
      const p = players.byAccount(a);
      if (p && !same(lo, p.loadout)) players.look({ id: p.id, loadout: lo });
    });
  }

  async function poll() {
    timer = setTimeout(poll, EVERY);
    if (busy || !live() || !link.open || document.hidden) return;
    const topic = transferTopic();
    if (!topic) return;
    busy = true;
    try {
      const head = Number(await rpc("eth_blockNumber", []));
      if (from === null || head < from - 1) from = head + 1; // start from now (a reset chain starts again)
      if (head < from) return;
      const to = Math.min(head, from + 499); // a short range: the public node's limits stay far away
      const logs = await rpc("eth_getLogs", [{ address: G.diamond, fromBlock: `0x${from.toString(16)}`, toBlock: `0x${to.toString(16)}`, topics: [topic] }]);
      from = to + 1;
      if (logs.some((l) => l.topics?.[3] && isSeason(l.topics[3]))) await refresh(false);
    } catch {
      // a node that said no this time: the server's own 30 s refresh still comes
    } finally {
      busy = false;
    }
  }
  timer = setTimeout(poll, EVERY);

  return {
    refresh,
    stop() {
      off();
      clearTimeout(timer);
    },
  };
}
