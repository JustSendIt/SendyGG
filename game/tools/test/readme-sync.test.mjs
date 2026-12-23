// The README's generated parts (the white paper, features, latest updates, facts) match their sources: a feature
// added or a white paper edited without `node game/tools/readme-sync.mjs` fails here (owner, 2026-11-03: keep the
// README updated with every update).
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { syncReadme } from "../readme-sync.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");

test("README.md is current with the white paper, features, updates and facts", { skip: !existsSync(path.join(ROOT, "artifacts/contracts")) && "no compiled artifacts (npx hardhat build): the module tables count functions from them" }, async () => {
  const r = await syncReadme({ check: true });
  assert.deepEqual(r.stale, [], `README.md is behind on: ${r.stale.join(", ")} — run node game/tools/readme-sync.mjs`);
});
