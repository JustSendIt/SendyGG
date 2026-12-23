/**
 * The deployed commit's sources for the storage rule's gate step (game/tools/storage-rule.mjs --check), read through
 * `git show`. Never loaded by the game server: the live server's sandbox starts no process (game/ops/public.sb), so
 * the server checks lib/replace.json's recorded result instead (storage-rule.mjs verifyChecked).
 */
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { SourceTree } from "./storage-rule.mjs";

/** A commit's tree through `git show` (node_modules from this checkout); throws when git or the commit is missing. */
export function commitTree(root, commit) {
  if (!/^[0-9a-f]{7,40}$/.test(commit)) throw new Error(`"${commit}" isn't a commit id`);
  try {
    execFileSync("git", ["-C", root, "cat-file", "-e", `${commit}^{commit}`], { stdio: "ignore" });
  } catch {
    throw new Error(`git can't read commit ${commit} in ${root} (no git, or the commit isn't in this repository's history)`);
  }
  return new SourceTree(
    (rel) => {
      if (rel.startsWith("node_modules/")) {
        const f = path.join(root, rel);
        return existsSync(f) ? readFileSync(f, "utf8") : null;
      }
      try {
        return execFileSync("git", ["-C", root, "show", `${commit}:${rel}`], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], maxBuffer: 64 << 20 });
      } catch {
        return null;
      }
    },
    commit.slice(0, 12),
    // every file under contracts/ at that commit (the rule matches a moved storage root by its slot anywhere in it)
    () => execFileSync("git", ["-C", root, "ls-tree", "-r", "--name-only", commit, "--", "contracts"], { encoding: "utf8", maxBuffer: 64 << 20 }).split("\n").filter(Boolean),
  );
}
