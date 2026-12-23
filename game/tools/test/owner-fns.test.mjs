// game/tools/owner-fns.mjs (R30 of the c0b2dc9 check): the Sendling name clear and lift moved from onlyOwner to the
// facet's own owner-or-moderator guard, which the tool matched in neither list, so the Codex counted them toward every
// player's completion and showed no moderators chip. The tool now reads a body (or private helper) that opens with that
// guard as the moderator role, and still not the same test further down a body (a branch that gates one path).
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { roleOf, stripComments } from "../owner-fns.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const source = (file) => stripComments(readFileSync(path.join(ROOT, file), "utf8"));
/** A private helper's body, braces included, as the tool reads it. */
const helperBody = (text, name) => new RegExp(String.raw`function ${name}\([^)]*\)[^{]*(\{[\s\S]*?\n    \})`).exec(text)?.[1];

test("the owner-or-moderator guard a body opens with reads as the moderator role; the same test inside a branch doesn't", () => {
  const helper = helperBody(source("contracts/sendlings/SendlingAdminFacet.sol"), "_requireModerator");
  assert.ok(helper, "SendlingAdminFacet keeps its _requireModerator helper");
  assert.equal(roleOf(helper), "moderator");
  assert.equal(roleOf("{\n  if (!LibRhAccounts.isModerator(msg.sender) && msg.sender != LibDiamond.contractOwner()) { revert X(); }\n}"), "moderator", "either order, braces or not");
  assert.equal(roleOf("{ LibRhAccounts.requireModerator(); }"), "moderator");
  // PartyFacet's community host: a founder OR (for the site's own communities) the owner or a moderator
  const host = helperBody(source("contracts/party/PartyFacet.sol"), "_requireCommunityHost");
  assert.ok(host, "PartyFacet keeps its _requireCommunityHost helper");
  assert.match(host, /isModerator\(msg\.sender\)/);
  assert.equal(roleOf(host), null, "a branch gates one path, not the function");
  assert.equal(roleOf("{\n  uint256 x = 1;\n  if (msg.sender != LibDiamond.contractOwner() && !LibRhAccounts.isModerator(msg.sender)) revert X();\n}"), null);
});

test("owner-fns.json is current and lists the Sendling name clear and lift as moderator-gated, not owner-only", { skip: !existsSync(path.join(ROOT, "artifacts/contracts")) && "no compiled artifacts (npx hardhat build): the tool reads each facet's functions from them" }, () => {
  const r = spawnSync(process.execPath, [path.join(ROOT, "game/tools/owner-fns.mjs"), "--check"], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const json = JSON.parse(readFileSync(path.join(ROOT, "game/public/js/owner-fns.json"), "utf8"));
  for (const fn of ["SendlingAdminFacet.sendlingAdminClearName", "SendlingAdminFacet.sendlingAdminLiftName"]) {
    assert.ok(json.moderator.includes(fn), `${fn} is moderator-gated`);
    assert.ok(!json.functions.includes(fn), `${fn} is not owner-only`);
  }
  assert.ok(!json.moderator.some((f) => f.startsWith("PartyFacet.")), "a party's host check stays out");
  // U23 (round 5): the release of a moderator's hold is the owner's alone
  assert.ok(json.functions.includes("SendlingAdminFacet.sendlingAdminReleaseName"), "the hold release is owner-only");
  assert.ok(!json.moderator.includes("SendlingAdminFacet.sendlingAdminReleaseName"), "no moderator releases a hold");
});
