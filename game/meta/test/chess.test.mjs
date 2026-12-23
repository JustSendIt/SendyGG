// Send Chess's free board (public/js/game/chess): SendRH.com's rules as they are, Sendy's moves always legal and in
// time, and a saved game that can't be anything but legal moves.
import assert from "node:assert/strict";
import test from "node:test";
import * as R from "../../public/js/game/chess/rules.js";
import { LEVELS, pick, weigh } from "../../public/js/game/chess/bot.js";
import { over, play, replay } from "../../public/js/game/chess/game.js";

const pos = (fen) => R.parseFen(fen);

test("chess: the rules count the standard positions", () => {
  assert.equal(R.perft(R.start(), 3), 8902);
  assert.equal(R.perft(pos("r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1"), 2), 2039);
  assert.equal(R.perft(pos("8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1"), 3), 2812);
});

test("chess: Sendy sees a mate in one, takes a free queen, and won't hang its own", () => {
  for (const level of ["steady", "sharp"]) {
    assert.equal(R.uci(pick(pos("6k1/5ppp/8/8/8/8/8/R3K3 w - - 0 1"), level)), "a1a8", level);
    assert.equal(R.uci(pick(pos("4k3/8/8/3q4/4P3/8/8/4K3 w - - 0 1"), level)), "e4d5", level);
    const m = pick(pos("4k3/8/2p5/8/8/3Q4/8/4K3 w - - 0 1"), level);
    assert.notEqual(R.uci(m), "d3d5", level);
  }
  assert.equal(weigh(R.start()), 0, "the start is even");
});

test("chess: every level plays a whole game of legal moves, inside its time", () => {
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (const level of ["gentle", "steady"]) {
    const G = replay("");
    for (let i = 0; i < 80 && !over(G); i++) {
      const m = pick(G.pos, level, { rnd });
      assert.ok(m && play(G, R.uci(m)), `${level}: ${i}`);
    }
    assert.ok(G.moves.length > 8, level);
  }
  // sharp, with a clock that runs out at once: still a legal move
  let t = 0;
  const m = pick(R.start(), "sharp", { clock: () => (t += 1000) });
  assert.ok(R.legal(R.start()).some((x) => R.uci(x) === R.uci(m)));
  assert.ok(Object.values(LEVELS).every((L) => L.ms <= 600));
  assert.equal(pick(pos("7k/5Q2/6K1/8/8/8/8/8 b - - 0 1"), "steady"), null, "stalemate: no move");
});

test("chess: a saved game is replayed by the rules, and anything else in it is dropped", () => {
  const G = replay("e2e4 e7e5 d1h5 b8c6 f1c4 g8f6 h5f7");
  assert.deepEqual(over(G), { kind: "mate", winner: "w" });
  assert.equal(G.sans[6], "Qxf7#");
  assert.equal(play(G, "a7a6"), false, "the game's over");
  for (const bad of ["zzz", "e2e5 e7e5", null, undefined, 42, "__proto__", "e2e4 ".repeat(900)]) assert.ok(replay(bad).moves.length <= 1);
  assert.equal(replay("e2e4 e7e5 e4e5 g8f6").moves.length, 2, "kept up to the first that isn't legal");
  assert.equal(over(replay("g1f3 g8f6 f3g1 f6g8 g1f3 g8f6 f3g1 f6g8"))?.kind, "threefold");
});
