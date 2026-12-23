// R28 of the c0b2dc9 check (the client's half of the name rule): a plate collapses a run of spaces to one, so
// "Rocket  Pup" read exactly like Bob's "Rocket Pup" under a key of its own, and a cleared or blocked name came straight
// back with a doubled space. LibSendling.validName and the client's validSendlingName now both refuse two spaces in a
// row (the contract's half: test_31 and test_S20_60 in test/sendlings/SendlingCare.t.sol).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as D from "../../public/js/meta/sendlings/data.js";

const PUBLIC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "public");
const src = (...p) => readFileSync(path.join(PUBLIC, "js", ...p), "utf8");

test("names (R28): two spaces in a row fail the rule, so a doubled space can't pass for another name on a plate", () => {
  for (const ok of ["Rocket Pup", "Send Team", "a b c", "Mr. T's #1 (v2)!", "x y".padEnd(25, "z")]) assert.equal(D.validSendlingName(ok), true, ok);
  for (const bad of ["Rocket  Pup", "Send  Team", "a   b", "Mr.  T", "x" + " ".repeat(16) + "y", "a  b  c"]) {
    assert.equal(D.validSendlingName(bad), false, JSON.stringify(bad));
    assert.equal(D.plateName(bad), "", JSON.stringify(bad));
  }
  // a name the chain took before this rule reads as its number, never as the name it imitates
  assert.equal(D.sendlingPlate({ id: D.sendlingIdOf(7).toString(), name: "Rocket  Pup", level: 2 }), "🧸 Sendling #7 Lv 2");
  assert.equal(D.sendlingPlate({ id: D.sendlingIdOf(8).toString(), name: "Rocket Pup", level: 2 }), "🧸 Rocket Pup Lv 2");
  // both naming screens say the rule they check
  assert.match(src("game", "play", "sendling.js"), /const NAME_RULE = "[^"]*no space at either end or two in a row/);
  assert.match(src("meta", "sendlings", "panel.js"), /const RULE = "[^"]*no space at either end or two in a row/);
});
