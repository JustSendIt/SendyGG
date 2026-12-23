// Send Royale Arenas' computer players (meta/arena-bots.mjs): a whole match of every mode, fast-forwarded with ten (or
// eight, or two) of them, ends with a winner inside its clock; they fight (takedowns on both sides), play the objective
// (plants, flags, the hill, tags) and cost little a tick. Each mode plays on a map of its own, in turn.
import { test } from "node:test";
import assert from "node:assert/strict";
import { ARENA_IDS } from "../../public/js/meta/royale/arenas/index.js";
import { MODES, MODE_IDS } from "../../public/js/meta/royale/modes.js";
import { createArenaMatch } from "../arena-match.mjs";

const DT = 1 / 30;
for (const [i, mode] of MODE_IDS.entries()) {
  const map = ARENA_IDS[i % ARENA_IDS.length];
  test(`arena bots: a whole ${MODES[mode].name} on ${map} plays to its end`, () => {
    const M = createArenaMatch({ id: "t", seed: 11 + i, mode, map, people: [], botNames: ["Sender"], fill: true });
    M.tick(DT); // (the first tick builds the map's walk graph: not the match's own cost)
    const cap = MODES[mode].rounds ? (MODES[mode].to * 2) * (MODES[mode].roundS + 20) : MODES[mode].timeS + 10;
    const t0 = performance.now();
    let ticks = 0;
    while (!M.over && M.t < cap) (M.tick(DT), ticks++);
    const ms = (performance.now() - t0) / ticks;
    assert.ok(M.over, `${mode}: over by ${Math.round(M.t)} s`);
    const kills = M.all.reduce((s, p) => s + p.kills, 0);
    assert.ok(kills >= (mode === "duel" ? 4 : 10), `${mode}: they fight (${kills} takedowns)`);
    if (MODES[mode].teams) {
      for (const t of [0, 1]) assert.ok(M.all.filter((p) => p.team === t).some((p) => p.kills > 0), `${mode}: team ${t} takes someone down`);
      if (mode !== "ctf") assert.ok(M.over.winner === 0 || M.over.winner === 1, `${mode}: a winner (${M.over.winner})`);
    } else assert.ok(M.over.places[0].score > 0, `${mode}: someone on top`);
    const obj = M.all.reduce((s, p) => s + p.obj, 0);
    if (["sd", "dom", "kc"].includes(mode)) assert.ok(obj > 0, `${mode}: they play the objective (${obj})`);
    if (mode === "hp") assert.ok(M.over.score[0] + M.over.score[1] > 20, "hp: the hill is held");
    assert.ok(ms < 3, `${mode}: ${ms.toFixed(2)} ms a tick`);
  });
}
