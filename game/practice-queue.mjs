/**
 * The practice chain's one queue (game/server.mjs): every state change on the in-process chain (a visitor's move, the
 * cast's, the operator's relays and settles, the time machine, a world build or a PRACTICE_UPGRADE) runs one step at a
 * time, in arrival order, and every transaction it mines is journaled (server.mjs `record`, so a restart replays it).
 *
 * The Sendlings keeper's practice hooks ride on it (game/meta/sendlings.mjs beforeMove / noteReceipt, #3/#4 of the
 * f4d8199 check): before each step every due roll is settled (and a roll committed in the head block gets its seed
 * block from the operator first), and each mined move's rolls are learnt from its own receipt, so no queue of visitor
 * moves can push a roll past its 256-block window or make a visitor's block its seed. `wireMoveHooks` is the wiring
 * server.mjs uses (and test/practice-server.ts drives, on a real chain); `beforeNext` runs the before-hook inside a
 * step that mines many transactions (PRACTICE_UPGRADE's, between each of them: R14); `drain` waits until nothing is
 * queued, steps queued meanwhile included (server.mjs's SIGTERM, with the hooks still on: R14).
 */

const hexToNum = (h) => Number(BigInt(h));
function rpcError(code, message) {
  const e = new Error(message);
  e.code = code;
  return e;
}
function revertDataOf(err) {
  const d = err?.data;
  if (typeof d === "string" && d.startsWith("0x")) return d;
  if (d && typeof d.data === "string") return d.data;
  return undefined;
}

/**
 * @param o.rpc        (method, params) => Promise: the in-process chain (read at call time: a reset swaps it)
 * @param o.accounts   () => the chain's built-in accounts (lower case)
 * @param o.isVisitor  (address) => is it a practice visitor's own account (public mode): sent for by impersonation
 * @param o.record     (entry, blockNumberHex) => Promise: appends one journal line (server.mjs)
 */
export function createPracticeQueue({ rpc, accounts, isVisitor = () => false, record = async () => {}, log = () => {} }) {
  let tail = Promise.resolve();
  let hooks = null; // { before: (ctx) => Promise, after: (receipt) => Promise }
  const impersonated = new Set(); // practice visitors' accounts the in-process chain sends for (public mode)

  async function impersonate(from) {
    if (impersonated.has(from)) return;
    await rpc("hardhat_impersonateAccount", [from]);
    impersonated.add(from);
  }

  /** The before-hook, as a step runs it: every due roll settled now, through this queue's own journaled send. */
  async function beforeNext() {
    if (!hooks) return;
    try {
      await hooks.before({ send: (tx) => sendTransaction(tx) });
    } catch (e) {
      log(`sendlings keeper: settling before a move: ${e.message}`);
    }
  }

  /** Runs state-changing work one at a time, in arrival order; the due rolls are settled before each step. */
  function serialized(fn) {
    const step = async () => {
      await beforeNext();
      return fn();
    };
    const run = tail.then(step, step);
    tail = run.catch(() => {});
    return run;
  }

  /**
   * Sends one transaction and journals it if it was mined (a reverted transaction is mined too and uses up its
   * nonce, so it must be replayed); then the after-hook reads the move's receipt. Inside a step only. Only the chain's
   * own accounts and the practice visitors' send (round 5 retired round 4's impersonation of any address: a Send ID's
   * name is taken back by the operator's own move now, gate/handle-watch.mjs).
   */
  async function sendTransaction(tx, { journal = true } = {}) {
    const from = String(tx.from ?? "").toLowerCase();
    if (!accounts().includes(from)) {
      // a practice visitor's own account (public mode): the chain sends for it as an impersonated sender
      if (!isVisitor(from)) throw rpcError(-32602, `unknown sender ${tx.from}`);
      await impersonate(from);
    }
    const nonceBefore = hexToNum(await rpc("eth_getTransactionCount", [from, "latest"]));
    try {
      const hash = await rpc("eth_sendTransaction", [tx]);
      const receipt = await rpc("eth_getTransactionReceipt", [hash]);
      if (journal) await record({ k: "tx", p: tx, ok: true, c: receipt?.contractAddress ?? null }, receipt.blockNumber);
      if (hooks) await hooks.after(receipt).catch((e) => log(`sendlings keeper: reading a move's receipt: ${e.message}`));
      return hash;
    } catch (err) {
      const nonceAfter = hexToNum(await rpc("eth_getTransactionCount", [from, "latest"]));
      let hash;
      if (nonceAfter > nonceBefore) {
        const block = await rpc("eth_getBlockByNumber", ["latest", true]);
        hash = block.transactions.find((t) => t.from.toLowerCase() === from)?.hash;
        if (journal) await record({ k: "tx", p: tx, ok: false, c: null }, block.number);
      }
      const e = rpcError(3, err?.message ?? "execution reverted");
      e.data = { data: revertDataOf(err), txHash: hash };
      throw e;
    }
  }

  /** Waits until the queue is empty, including steps queued while it waits. */
  async function drain() {
    for (let seen = null; seen !== tail; ) {
      seen = tail;
      await seen;
    }
  }

  return {
    serialized,
    sendTransaction,
    impersonate,
    impersonated,
    beforeNext,
    drain,
    /** The keeper's hooks (wireMoveHooks), or null for none. */
    setHooks: (h) => (hooks = h),
    get hooks() {
      return hooks;
    },
  };
}

/**
 * A send for work that mines many transactions inside ONE step (PRACTICE_UPGRADE's cuts and seeds): the keeper's
 * before-hook runs ahead of each of them, as it does ahead of every step (R14), so a long upgrade can't carry an open
 * roll past its window.
 */
export const stepSend = (queue) => async (tx) => {
  await queue.beforeNext();
  return queue.sendTransaction(tx);
};

/** server.mjs's wiring: the meta half's Sendlings keeper (game/meta/index.mjs beforeMove / afterMove) on `net`'s queue. */
export function wireMoveHooks(queue, meta, net = "local") {
  queue.setHooks({ before: (ctx) => meta.beforeMove(net, ctx), after: (receipt) => meta.afterMove(net, receipt) });
}
