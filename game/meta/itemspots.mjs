/**
 * Where the world's shards and Send Blocks stand, for the server (routes.mjs /shard and /block).
 *
 * world-items.json places each one by its landmark and an offset; the page turns that into a spot with the world's
 * layout (public/js/meta/fun/things.js spotOf). Here the same two layouts are built once, in a thread of their own
 * (itemspots-worker.mjs): the Playground's (layout.js) and Sendy Universe's (layout-spiral.js). A Send ID
 * takes a shard or bops a block only where the world socket last saw it near that landmark, in the world it is in:
 *
 *   reach = the item's own offset + ITEM_REACH.push (things.js pushes a spot out of other landmarks, 36 m at most;
 *           off an island's edge it walks back toward its landmark, so never further) + ITEM_REACH.margin (the
 *           pick-up's own reach, and the socket's position being a moment old at a run)
 *
 * and only once it has really travelled there (travel.mjs: a warp or a hello, then 10 m and 3 s), as presents ask.
 * The socket's position is the page's word held to the world's speed, so this is the pace of travel, not proof.
 * A guest's finds are never saved (carry.mjs judges them later), so a guest is not asked.
 */
import { Worker } from "node:worker_threads";
import { HttpError } from "../sendrh/util.mjs";
import { worldOfRegion } from "../public/js/meta/worlds.js";

export const ITEM_REACH = { push: 36, margin: 10 };
/** What the page is told (403, never 409: the page reads a 409 here as "already found"). */
export const ITEM_REFUSALS = {
  away: "Walk up to it in the world first: the world hasn't seen you there yet.",
  arrived: "You only just arrived: walk a few steps, then try it again.",
  far: "That one is too far from where the world last saw you: walk up to it.",
};

/** `root`: the repo's folder (game/ is in it). `log`: told once if the landmarks can't be worked out. */
export function createItemSpots({ root, log = () => {} }) {
  let built = null, warned = false;
  // (in a thread of its own, itemspots-worker.mjs: most of a second of work the server's thread never does)
  const build = () =>
    new Promise((ok, no) => {
      const w = new Worker(new URL("./itemspots-worker.mjs", import.meta.url), { workerData: { root } });
      w.once("message", ok);
      w.once("error", no);
      w.once("exit", () => no(new Error("the landmarks' thread ended without an answer")));
    });
  const layouts = () => (built ??= build().catch((e) => ((built = null), Promise.reject(e))));
  /** The landmark an item hangs off, in the world `region` is part of: { x, z }, or null (no such world or landmark). */
  async function baseOf(it, region) {
    const L = (await layouts())[worldOfRegion(region)];
    if (!L) return null;
    const p = it.place === "launchpad" ? L.launchpad : L.places[it.place];
    return p ? { x: p.x, z: p.z } : null;
  }
  const reachOf = (it) => Math.hypot(it.dx ?? 0, it.dz ?? 0) + ITEM_REACH.push + ITEM_REACH.margin;
  return {
    warm: () => void layouts().catch(() => {}),
    _layouts: layouts,
    baseOf,
    reachOf,
    /** Is a Send ID that the world socket has at `at` (world.whereIs: { region, p, settled } or null) where `it` is? Throws the refusal. */
    async check(it, at) {
      const no = (why, extra = {}) => new HttpError(403, ITEM_REFUSALS[why], { notHere: true, ...extra });
      if (!at) throw no("away");
      if (at.settled === false) throw no("arrived", { arrived: true });
      let base;
      try {
        base = await baseOf(it, at.region);
      } catch (e) {
        // the landmarks couldn't be worked out: a player in the world, travelled there, is let through (said once)
        if (!warned) (warned = true), log(`item spots: the landmarks couldn't be worked out, so shards and blocks aren't held to their places: ${e?.message ?? e}`);
        return true;
      }
      if (!base) throw no("far"); // (space, the sky, the ski hill: nothing of these stands there)
      const d = Math.hypot(at.p[0] - base.x, at.p[2] - base.z);
      if (d > reachOf(it)) throw no("far", { d: Math.round(d) });
      return true;
    },
  };
}
