// A season's own challenges, for the owner to set on a world that was built before they were written
// (contracts/seasons/SEASONS.md, "Season 2"). Read-only: it reads the chain and prints what to send; it never
// signs or sends anything.
//
//   node game/tools/season-challenges.mjs [--season 2] (--save <dir> | --diamond <0x...>) [--rpc <url>] [--json]
//
//   --save     a game save (game/.save, game/.testnet or SEND_GAME_SAVE): its world.json names the diamond
//   --rpc      the chain's JSON-RPC (default http://127.0.0.1:4747/rpc, a local game server's practice chain;
//              sendy.gg's practice chain is http://127.0.0.1:4800/rpc on its own Mac)
//   --json     only the list, one [selector, mode, word, week, xp, arg, min] per line, for Season Hall's
//              Owner's desk (Challenges: Season = 2, paste, "Set this season's")
//
// It reads what only that world knows (the SEND/ETH pool's LP id and the Gem's treasure id, as the seed does),
// whether AirDrop Parties are cut in, and the season's list as it stands; then prints the list and the calldata
// of seasonSetChallenges(season, list) for the diamond's owner to send to the diamond, or says it is already set.
// A season that has ended can't be given challenges (the contract refuses), and neither can one without a spec.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { Interface } from "ethers";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const { season2Challenges, challengeTuple, sameList } = await import(pathToFileURL(path.join(ROOT, "lib/seeds/seasons.ts")).href);
/** The seasons with their own challenge specs (each takes the world's ids and whether parties are in). */
const SPECS = { 2: season2Challenges };

const arg = (name, dflt = null) => {
  const i = process.argv.indexOf(`--${name}`);
  return i < 0 ? dflt : process.argv[i + 1];
};
const season = Number(arg("season", "2"));
const rpc = arg("rpc", "http://127.0.0.1:4747/rpc");
const jsonOnly = process.argv.includes("--json");
if (process.argv.includes("--help") || process.argv.includes("-h")) {
  console.log(fs.readFileSync(fileURLToPath(import.meta.url), "utf8").split("\nimport ")[0].replace(/^\/\/ ?/gm, ""));
  process.exit(0);
}
if (!SPECS[season]) throw new Error(`season ${season} has no challenge spec of its own (lib/seeds/seasons.ts)`);
let diamond = arg("diamond");
if (!diamond && arg("save")) diamond = JSON.parse(fs.readFileSync(path.join(arg("save"), "world.json"), "utf8")).diamond;
if (!diamond) throw new Error("name the world: --save <dir> or --diamond <address>");

// --- the ABIs, from the build
const artifacts = new Map();
(function walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p);
    else if (e.name.endsWith(".json") && !e.name.endsWith(".dbg.json") && path.basename(dir) === e.name.replace(/\.json$/, ".sol")) artifacts.set(e.name.replace(/\.json$/, ""), p);
  }
})(path.join(ROOT, "artifacts/contracts"));
const ifaces = new Map();
const iface = (name) => {
  if (!ifaces.has(name)) {
    const p = artifacts.get(name);
    if (!p) throw new Error(`no artifact for ${name} (run npx hardhat build)`);
    ifaces.set(name, new Interface(JSON.parse(fs.readFileSync(p, "utf8")).abi));
  }
  return ifaces.get(name);
};

let id = 0;
async function call(contract, fn, args = []) {
  const i = iface(contract);
  const res = await fetch(rpc, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: ++id, method: "eth_call", params: [{ to: diamond, data: i.encodeFunctionData(fn, args) }, "latest"] }) });
  const j = await res.json();
  if (j.error) throw new Error(`${contract}.${fn}: ${j.error.message}`);
  return i.decodeFunctionResult(fn, j.result);
}

const [now] = await call("SeasonsViewFacet", "seasonNow");
if (now > BigInt(season)) throw new Error(`season ${season} has ended (season ${now} is running): its challenges can no longer be set`);
const lp = (await call("AmmFacet", "ammPoolOf", [1n, 2n]))[0];
const gem = (await call("TreasureFacet", "treasureFind", ["Gem"]))[0];
if (!lp || !gem) throw new Error("this world has no SEND/ETH pool or no Gem: the standing challenges need both");
const partySel = iface("PartyViewFacet").getFunction("partyWalletOf").selector;
const party = BigInt((await call("DiamondLoupeFacet", "facetAddress", [partySel]))[0]) !== 0n;
const specs = SPECS[season]({ lp, gem }, { party });
const want = specs.map((c) => challengeTuple(iface, c));
const [list, own] = await call("SeasonsViewFacet", "seasonChallenges", [BigInt(season)]);
const lines = want.map((t) => "  " + JSON.stringify(t.map((v) => (typeof v === "bigint" ? String(v) : v))));
const desk = "[\n" + lines.join(",\n") + "\n]";
if (jsonOnly) {
  console.log(desk);
  process.exit(0);
}
const xp = specs.reduce((a, c) => a + c.xp, 0);
console.log(`World ${diamond} on ${rpc}: season ${now} is running; season ${season}'s list is ${own ? "its own" : "the standing set"} (${list.length} challenges).`);
console.log(`AirDrop Parties ${party ? "are" : "are not"} in this world; the pool's LP id is ${lp}, the Gem's treasure id ${gem}.`);
if (own && sameList(list.map((c) => [...c]), want)) {
  console.log(`Season ${season}'s own challenges are already set: nothing to send.`);
  process.exit(0);
}
console.log(`\nSeason ${season}'s own challenges (${specs.length}, ${xp.toLocaleString("en-US")} season XP):`);
for (const c of specs) console.log(`  week ${String(c.week).padStart(2)}  +${String(c.xp).padStart(5)}  ${c.key.padEnd(9)} ${c.title}`);
console.log(`\nFor Season Hall's Owner's desk (Challenges: Season ${season}, paste this, "Set this season's"):\n${desk}`);
console.log(`\nOr from the owner's wallet: to ${diamond}, data\n${iface("SeasonsAdminFacet").encodeFunctionData("seasonSetChallenges", [BigInt(season), want])}`);
