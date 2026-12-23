// The pocket diamonds earlier builds forged (V11 of the 27fd58f check). The cast takes or hands back a pocket diamond's
// crown only when its runtime code is a pocket's (game/gate/cast.mjs isPocket, H1): this build's Send or ImmutableSend,
// or one a build that ran on the same save recorded in its pocket-code.json. A save made before that rule (sendy.gg's,
// built by 5965e75) has no such record, so its pockets would keep the door only if that build happened to compile to the
// same bytes. lib/pocket-code.json records those builds explicitly, each entry derived from that build's own artifacts
// (never typed by hand), and the guard seeds every save's pocket-code.json with them.
//
//   node game/tools/pocket-code.mjs --add <artifactsDir> --commit <sha> [--profile production]
//        records that build: lib/pocket-code.json gets its Send and ImmutableSend runtime code hashes, and
//        game/gate/test/fixtures/pocket-<sha7>.json its bytecode, so the tests forge a pocket with exactly that code
//   node game/tools/pocket-code.mjs --check
//        exits 1 when an entry is malformed or a fixture's code doesn't hash to its entry
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { keccak256 } from "ethers";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
export const RECORD = path.join(ROOT, "lib/pocket-code.json");
export const FIXTURES = path.join(ROOT, "game/gate/test/fixtures");
/** The contracts game.js forgePocket deploys (game/gate/cast.mjs POCKET_CONTRACTS), and where each artifact lives. */
const POCKETS = { Send: "contracts/Send.sol/Send.json", ImmutableSend: "contracts/mocks/ImmutableSend.sol/ImmutableSend.json" };
const COMMENT =
  "Runtime code hashes of the pocket diamonds (Send, ImmutableSend) that earlier builds of the game forged, one entry per build, derived from that build's artifacts by game/tools/pocket-code.mjs --add (V11 of the 27fd58f check). The cast guard (game/gate/cast.mjs) knows these besides the running build's own, so a pocket forged before a save recorded its builds keeps its crown door. Never edit by hand.";

const hex32 = (h) => /^0x[0-9a-f]{64}$/.test(String(h));
const read = (p, d = null) => {
  try {
    return JSON.parse(fs.readFileSync(p, "utf8"));
  } catch {
    return d;
  }
};
export const fixtureOf = (commit) => path.join(FIXTURES, `pocket-${String(commit).slice(0, 7)}.json`);

/** One build's entry and fixture, from its artifacts directory. */
export function deriveBuild(dir, commit, profile) {
  const entry = { commit, profile, code: {}, buildInfo: {} };
  const fixture = { comment: `The pocket contracts' bytecode as build ${commit} (${profile} profile) compiled them: game/tools/pocket-code.mjs --add. A test forges a pocket with exactly this code.`, commit, profile, contracts: {} };
  for (const [name, rel] of Object.entries(POCKETS)) {
    const a = JSON.parse(fs.readFileSync(path.join(dir, rel), "utf8"));
    if (!/^0x[0-9a-fA-F]+$/.test(a.deployedBytecode ?? "") || Object.keys(a.deployedLinkReferences ?? {}).length || Object.keys(a.immutableReferences ?? {}).length) {
      throw new Error(`${name} in ${dir}: no runtime code, or it has link or immutable references (every pocket of a build must share one code hash)`);
    }
    entry.code[name] = keccak256(a.deployedBytecode).toLowerCase();
    entry.buildInfo[name] = a.buildInfoId ?? null;
    fixture.contracts[name] = { bytecode: a.bytecode, deployedBytecode: a.deployedBytecode };
  }
  return { entry, fixture };
}

/** The record's problems ([] when sound): each entry's shape, and each fixture's code against its entry. */
export function checkRecord(record = read(RECORD)) {
  const problems = [];
  if (!record || !Array.isArray(record.builds)) return ["lib/pocket-code.json has no builds list"];
  const seen = new Set();
  for (const b of record.builds) {
    const who = `build ${b?.commit ?? "?"}`;
    if (!/^[0-9a-f]{40}$/.test(String(b?.commit))) problems.push(`${who}: commit must be a full 40-hex sha`);
    if (seen.has(b?.commit)) problems.push(`${who}: listed twice`);
    seen.add(b?.commit);
    for (const name of Object.keys(POCKETS)) if (!hex32(b?.code?.[name])) problems.push(`${who}: no ${name} runtime code hash`);
    const fx = read(fixtureOf(b?.commit ?? ""));
    if (fx) {
      for (const name of Object.keys(POCKETS)) {
        const c = fx.contracts?.[name];
        if (!c) {
          problems.push(`${who}: its fixture lacks ${name}`);
          continue;
        }
        if (keccak256(c.deployedBytecode).toLowerCase() !== b.code[name]) problems.push(`${who}: the fixture's ${name} runtime code doesn't hash to the entry`);
        if (!String(c.bytecode).toLowerCase().includes(String(c.deployedBytecode).slice(2).toLowerCase())) problems.push(`${who}: the fixture's ${name} creation code doesn't carry its runtime code`);
      }
    }
  }
  return problems;
}

/** The record's hashes as the guard reads them: [{ contract, hash, from }]. */
export function earlierPocketCode(record = read(RECORD)) {
  const out = [];
  for (const b of record?.builds ?? []) for (const [contract, hash] of Object.entries(b.code ?? {})) if (hex32(hash)) out.push({ contract, hash, from: `lib/pocket-code.json: ${String(b.commit).slice(0, 7)}` });
  return out;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const arg = (k) => {
    const i = process.argv.indexOf(k);
    return i < 0 ? null : process.argv[i + 1];
  };
  if (process.argv.includes("--add")) {
    const dir = path.resolve(arg("--add"));
    const commit = String(arg("--commit") ?? "").toLowerCase();
    if (!/^[0-9a-f]{40}$/.test(commit)) {
      console.error("--commit must be the build's full 40-hex sha");
      process.exit(2);
    }
    const { entry, fixture } = deriveBuild(dir, commit, arg("--profile") ?? "production");
    const before = read(RECORD, { builds: [] });
    const record = { comment: COMMENT, builds: [...(before.builds ?? []).filter((b) => b.commit !== commit), entry] };
    fs.writeFileSync(RECORD, JSON.stringify(record, null, 2) + "\n");
    fs.mkdirSync(FIXTURES, { recursive: true });
    fs.writeFileSync(fixtureOf(commit), JSON.stringify(fixture, null, 1) + "\n");
    console.log(`recorded ${commit.slice(0, 7)}: Send ${entry.code.Send}, ImmutableSend ${entry.code.ImmutableSend}`);
  } else {
    const problems = checkRecord();
    if (problems.length) {
      for (const p of problems) console.error(`✗ ${p}`);
      process.exit(1);
    }
    console.log(`lib/pocket-code.json is sound (${read(RECORD).builds.length} earlier build(s))`);
  }
}
