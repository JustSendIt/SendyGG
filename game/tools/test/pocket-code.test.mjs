// game/tools/pocket-code.mjs (V11 of the 27fd58f check): lib/pocket-code.json records the pocket diamonds' runtime code
// hashes of builds from before the cast's pocket rule, each derived from that build's artifacts; the guard reads them.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { keccak256 } from "ethers";
import { RECORD, checkRecord, deriveBuild, earlierPocketCode, fixtureOf } from "../pocket-code.mjs";
import { EARLIER_POCKET_CODE } from "../../gate/cast.mjs";

const record = JSON.parse(readFileSync(RECORD, "utf8"));

test("pocket-code (V11): the record is sound, lists 5965e75 (sendy.gg's build before this deploy), and its fixture's code hashes to it", () => {
  assert.deepEqual(checkRecord(record), []);
  const old = record.builds.find((b) => b.commit === "5965e751fb0501e6545e10eef46863ce7c243287");
  assert.ok(old, "5965e75 is recorded");
  assert.equal(old.profile, "production", "the profile sendy.gg deploys with (update-live.sh builds --build-profile production)");
  const fx = JSON.parse(readFileSync(fixtureOf(old.commit), "utf8"));
  for (const name of ["Send", "ImmutableSend"]) assert.equal(keccak256(fx.contracts[name].deployedBytecode), old.code[name], name);
  // the guard knows exactly the record's hashes
  assert.deepEqual(EARLIER_POCKET_CODE, earlierPocketCode(record));
});

test("pocket-code (V11): --check catches a hash typed by hand, a fixture that doesn't match, and a short commit", () => {
  const bad = structuredClone(record);
  bad.builds[0].code.Send = "0x" + "11".repeat(32);
  assert.ok(checkRecord(bad).some((p) => /fixture's Send runtime code doesn't hash to the entry/.test(p)));
  const short = structuredClone(record);
  short.builds.push({ commit: "5965e75", code: {} });
  const problems = checkRecord(short);
  assert.ok(problems.some((p) => /full 40-hex sha/.test(p)) && problems.some((p) => /no Send runtime code hash/.test(p)), problems.join("; "));
});

test("pocket-code (V11): --add derives an entry from a build's artifacts, and refuses code a build can't share across pockets", () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "pocket-code-"));
  const put = (rel, a) => (mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true }), writeFileSync(path.join(dir, rel), JSON.stringify(a)));
  const runtime = "0x6080604052" + "5b".repeat(20);
  put("contracts/Send.sol/Send.json", { bytecode: "0x6000" + runtime.slice(2), deployedBytecode: runtime, deployedLinkReferences: {}, immutableReferences: {}, buildInfoId: "solc-x" });
  put("contracts/mocks/ImmutableSend.sol/ImmutableSend.json", { bytecode: "0x6001" + runtime.slice(2), deployedBytecode: runtime, immutableReferences: { 7: [{ start: 1, length: 32 }] } });
  assert.throws(() => deriveBuild(dir, "ab".repeat(20), "production"), /ImmutableSend .* link or immutable references/);
  put("contracts/mocks/ImmutableSend.sol/ImmutableSend.json", { bytecode: "0x6001" + runtime.slice(2), deployedBytecode: runtime });
  const { entry, fixture } = deriveBuild(dir, "ab".repeat(20), "production");
  assert.equal(entry.code.Send, keccak256(runtime));
  assert.equal(entry.buildInfo.Send, "solc-x");
  assert.equal(fixture.contracts.Send.deployedBytecode, runtime);
});
