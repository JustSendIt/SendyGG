// Only real players win a season (lib/seeds/season-board.ts): the upgrade's one call that takes the game's own Send IDs
// off Season Hall's board and gives the places to the players they kept off. It asks the chain first, and a board that
// is already right gets no transaction.
import assert from "node:assert/strict";
import test from "node:test";
import { seasonBoardCalls, SEASON_PLACE_MAX } from "../../../lib/seeds/season-board.ts";

/** A chain where `changes(first Send ID)` places would change, with `count` Send IDs in season `season`. */
const chain = ({ season = 1n, count = 40, changes = () => 0n } = {}) => {
  const asked = [];
  const read = async (contract, fn, args = []) => {
    asked.push(`${contract}.${fn}`);
    if (fn === "seasonNow") return [season, 1n, 0n, 0n];
    if (fn === "rhAccountCount") return BigInt(count);
    if (fn === "seasonPlace") return changes(Number(args[1][0]), args);
    throw new Error(`unexpected ${contract}.${fn}`);
  };
  return { read, asked };
};

test("a board that is already right gets no call", async () => {
  assert.deepEqual(await seasonBoardCalls(chain().read), []);
});

test("a board the game's own accounts hold places on gets one call, with every Send ID", async () => {
  const [c, ...more] = await seasonBoardCalls(chain({ changes: () => 14n }).read);
  assert.equal(more.length, 0);
  assert.equal(`${c.contract}.${c.fn}`, "SeasonsFacet.seasonPlace");
  assert.equal(c.args[0], 1n);
  assert.deepEqual(c.args[1], Array.from({ length: 40 }, (_, i) => BigInt(i + 1)));
  assert.match(c.what, /14 move/);
});

test("more Send IDs than one call takes are asked in pages, and only the pages that change something are sent", async () => {
  const calls = await seasonBoardCalls(chain({ count: SEASON_PLACE_MAX * 2 + 3, changes: (first) => (first === 1 ? 0n : 1n) }).read);
  assert.deepEqual(calls.map((c) => [Number(c.args[1][0]), c.args[1].length]), [[SEASON_PLACE_MAX + 1, SEASON_PLACE_MAX], [SEASON_PLACE_MAX * 2 + 1, 3]]);
  assert.equal(new Set(calls.map((c) => c.key)).size, 2);
});

test("a world with no Season Hall, or one whose first season hasn't started, is left alone", async () => {
  assert.deepEqual(await seasonBoardCalls(async () => { throw new Error("no such function"); }), []);
  const c = chain({ season: 0n });
  assert.deepEqual(await seasonBoardCalls(c.read), []);
  assert.deepEqual(c.asked, ["SeasonsViewFacet.seasonNow"]);
});
