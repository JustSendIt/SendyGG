// Brings one save folder to encryption at rest (game/PRIVACY.md), or says where it stands.
//   node game/tools/privacy-migrate.mjs <save folder> --check   what is in the clear, under which key (writes nothing)
//   node game/tools/privacy-migrate.mjs <save folder>           migrate: every store and file encrypted under the
//                                                               save's keyring, the old store keys shredded, and the
//                                                               plaintext digest compared before and after
// The game server does the same when it starts; this is for rehearsing on a copy, and for the backup folders
// (game/.save-backup-*) no server opens. Stop any server running on the folder first. Prints counts only, never
// a value or a key. Exit code 1 when the digest changed or a value could not be opened.
import { existsSync, statSync, readFileSync } from "node:fs";
import path from "node:path";
import { census, isSave, migrateSave, plainDigest, walkFiles } from "../sendrh/atrest.mjs";
import { ephemeralKeyring, keyDirOf, openKeyring } from "../sendrh/keyring.mjs";
import { privateDir } from "../sendrh/util.mjs";

const root = path.resolve(process.argv[2] ?? "");
const check = process.argv.includes("--check");
if (!process.argv[2] || !existsSync(root) || !statSync(root).isDirectory()) {
  console.error("usage: node game/tools/privacy-migrate.mjs <save folder> [--check]");
  process.exit(2);
}
if (!isSave(root)) {
  console.error(`${root} holds none of a save's stores or files`);
  process.exit(2);
}
const pidFile = path.join(keyDirOf(root), "server.pid");
if (!check && existsSync(pidFile)) {
  const pid = Number(readFileSync(pidFile, "utf8")) || 0;
  let alive = false;
  try {
    if (pid && pid !== process.pid) process.kill(pid, 0), (alive = true);
  } catch (e) {
    alive = e.code === "EPERM";
  }
  if (alive) {
    console.error(`a game server (pid ${pid}) runs on ${root}: stop it first (it migrates the save itself when it starts)`);
    process.exit(2);
  }
}
const hasRing = existsSync(path.join(keyDirOf(root), "keyring.json"));
const loose = walkFiles(root).filter((f) => !f.startsWith(keyDirOf(root) + path.sep) && statSync(f).mode & 0o077).length;
const where = (c) =>
  `${Object.entries(c.kids).map(([k, n]) => `${n} under data key ${k}`).join(", ") || "none under the keyring"}; ${c.plaintext} in the clear; ${c.legacy} under the old store keys; ${c.unreadable} no key opens` +
  (c.unmigrated.length ? `; not migrated yet: ${c.unmigrated.join(", ")}` : "");

if (check) {
  const keys = hasRing ? openKeyring(keyDirOf(root)) : ephemeralKeyring();
  console.log(`${root}: ${hasRing ? "has its keyring" : "no keyring yet"}; ${where(census(root, keys))}; ${loose} file(s) other accounts may read`);
  process.exit(0);
}
privateDir(root);
const keys = openKeyring(keyDirOf(root));
const before = plainDigest(root, keys);
const st = migrateSave(root, keys);
const after = plainDigest(root, keys);
const c = census(root, keys);
const same = before.sha === after.sha && JSON.stringify(before.counts) === JSON.stringify(after.counts);
console.log(`${root}: encrypted ${st.rewritten} value(s) (${st.plaintext} were in the clear, ${st.legacy} under the old store keys) in ${st.files} file(s) and the stores; moved ${st.flipped} index(es); derived ${st.derived}`);
console.log(`  now: ${where(c)}`);
console.log(`  plaintext digest ${same ? "unchanged" : "CHANGED"} (${Object.values(after.counts).reduce((a, b) => a + b, 0)} rows and records); data key ${keys.current} (${keys.fingerprint()}), index epoch ${keys.epoch}`);
process.exit(same && !st.unreadable && !c.plaintext && !c.legacy ? 0 : 1);
