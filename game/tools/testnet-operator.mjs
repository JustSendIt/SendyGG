/**
 * Makes the SendRH operator's wallet for Robinhood Chain Testnet, once.
 *
 * The operator is the game server's own wallet in Send Town (the SendRH
 * modules): it relays an account's social taps (`rhRelay`) and vouches for
 * email accounts. Its key is fresh, testnet-only and written to game/.testnet/operator-key.json (readable by this
 * user only, never printed). Its address goes to game/testnet/operator.json, which
 * the deploy's SendRH seed reads to give it the operator role and a little test
 * ETH for gas. Running it again keeps the key that is already there.
 *
 * The practice chain needs none of this: its operator is built-in test account 9.
 *
 *   node game/tools/testnet-operator.mjs [--state game/.testnet] [--out game/testnet/operator.json]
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
const stateDir = arg("state", process.env.SEND_TESTNET_STATE ?? path.join(GAME, ".testnet"));
const out = arg("out", path.join(process.env.SEND_TESTNET_DIR ?? path.join(GAME, "testnet"), "operator.json"));
const keyFile = path.join(stateDir, "operator-key.json");

mkdirSync(stateDir, { recursive: true, mode: 0o700 });
let made = false;
if (!existsSync(keyFile)) {
  const note = "Testnet-only wallet the Diamond Forge signs SendRH relays and vouches with. Never send real funds here.";
  writeFileSync(keyFile, JSON.stringify({ note, key: Wallet.createRandom().privateKey }, null, 2) + "\n", { mode: 0o600, flag: "wx" });
  made = true;
}
chmodSync(keyFile, 0o600);
const { key } = JSON.parse(readFileSync(keyFile, "utf8"));
const address = new Wallet(key).address;
mkdirSync(path.dirname(out), { recursive: true });
writeFileSync(out, JSON.stringify({ role: "SendRH operator", address }, null, 2) + "\n");
console.log(made ? "made the SendRH operator's wallet" : "the SendRH operator's wallet already exists");
console.log(`  operator ${address}`);
console.log(`address in ${path.relative(process.cwd(), out)}; the key stays in ${path.relative(process.cwd(), keyFile)}`);
