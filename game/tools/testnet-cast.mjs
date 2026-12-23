/**
 * Makes the wallets of the game's cast (Sendy, Rugger, Paper Hands, Diamond
 * Dave, Farmer Send, Merlina, Pepe) for Robinhood Chain Testnet, once.
 *
 * The players sign with their own wallets; the cast are characters the game
 * plays for them (a rival bids, a borrower takes a loan offer), so the game
 * server signs their moves. Their keys are fresh, testnet-only and written to
 * game/.testnet/cast-keys.json (readable by this user only, never printed);
 * their addresses go to game/testnet/cast.json, which the deploy script funds
 * with a little test ETH and stand-in $SEND. Running it again keeps the keys
 * that are already there.
 *
 *   node game/tools/testnet-cast.mjs [--state game/.testnet] [--out game/testnet/cast.json]
 */
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Wallet } from "ethers";

const GAME = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const arg = (k, d) => {
  const i = process.argv.indexOf(`--${k}`);
  return i > 0 ? path.resolve(process.argv[i + 1]) : d;
};
const stateDir = arg("state", path.join(GAME, ".testnet"));
const out = arg("out", path.join(GAME, "testnet", "cast.json"));
const keysFile = path.join(stateDir, "cast-keys.json");
const NAMES = ["Sendy", "Rugger", "Paper Hands", "Diamond Dave", "Farmer Send", "Merlina", "Pepe the Hodler"];

mkdirSync(stateDir, { recursive: true, mode: 0o700 });
let keys = existsSync(keysFile) ? JSON.parse(readFileSync(keysFile, "utf8")).keys : [];
let made = 0;
while (keys.length < NAMES.length) {
  keys.push(Wallet.createRandom().privateKey);
  made++;
}
if (made) {
  writeFileSync(keysFile, JSON.stringify({ note: "Testnet-only wallets the Diamond Forge signs the cast's moves with. Never send real funds here.", keys }, null, 2) + "\n", { mode: 0o600 });
}
chmodSync(keysFile, 0o600);
const addresses = keys.map((k) => new Wallet(k).address);
mkdirSync(path.dirname(out), { recursive: true });
writeFileSync(out, JSON.stringify({ names: NAMES, addresses }, null, 2) + "\n");
console.log(made ? `made ${made} new cast wallet(s)` : "the cast's wallets already exist");
NAMES.forEach((n, i) => console.log(`  ${n.padEnd(16)} ${addresses[i]}`));
console.log(`addresses in ${path.relative(process.cwd(), out)}; keys stay in ${path.relative(process.cwd(), keysFile)}`);
