/**
 * Test helpers for reads made at one block (T17/T18 of the a00ccec check): a chain stand-in that keeps every block's
 * state, and the public gate (gate/index.mjs createGate) in front of it on both nets, served over HTTP.
 *
 *   blockChain(state, answer)  eth_blockNumber is the head; eth_call answers at the block its tag names ("latest" and
 *                              "pending" the head, a hex number that block; one past the head is refused, as a node
 *                              refuses it), from answer(tx, stateOfThatBlock). move(change) mines one block whose state
 *                              is change(a copy of the head's); `after` hooks run right after each eth_call is answered
 *                              (a holder's move landing mid-look). rpc() is the practice chain's provider; listen() serves
 *                              the same chain as the testnet's RPC for testnet.mjs.
 *   gateOver({ practice, testnet, tmp })  createGate with practice.rpc = that provider and testnet.read = testnet.mjs's
 *                              real testnetRead (its 'latest' cache included), behind a server; visitorRpc(path, body)
 *                              posts as a visitor through the tunnel, as the page's fetch would.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { readConfig } from "../config.mjs";
import { createGate } from "../index.mjs";
import { raw, tunnel } from "./helpers.mjs";

const GAME = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const hex = (n) => "0x" + n.toString(16);
const fault = (code, message) => Object.assign(new Error(message), { code });

export function blockChain(state, answer) {
  const blocks = [state];
  const served = []; // every eth_call answered: { tag, block, data }
  const after = []; // (data, block) => void, after each eth_call is answered
  const head = () => blocks.length - 1;
  const blockOf = (tag) => {
    if (tag === undefined || tag === "latest" || tag === "pending") return head();
    const n = Number(BigInt(tag));
    if (n > head()) throw fault(-32000, `header not found: block ${n} is past the head (${head()})`);
    return n;
  };
  async function rpc(method, params = []) {
    switch (method) {
      case "eth_chainId":
        return "0x7a69";
      case "eth_blockNumber":
        return hex(head());
      case "eth_getBlockByNumber": {
        const n = blockOf(params[0]);
        return { number: hex(n), timestamp: hex(1_800_000_000 + n) };
      }
      case "eth_call": {
        const n = blockOf(params[1]);
        const data = params[0]?.data ?? params[0]?.input ?? "0x";
        served.push({ tag: params[1], block: n, data });
        const out = answer(params[0], blocks[n]);
        for (const f of [...after]) f(data, n);
        return out;
      }
    }
    throw fault(-32601, `the stand-in has no ${method}`);
  }
  return {
    blocks,
    served,
    after,
    head,
    rpc,
    /** Mines one block: its state is change(a copy of the head's). Returns its number. */
    move(change) {
      blocks.push(change(structuredClone(blocks[head()])) ?? blocks[head()]);
      return head();
    },
    /** This chain as an HTTP JSON-RPC endpoint: { url, close }. */
    async listen() {
      const server = createServer(async (req, res) => {
        let body = "";
        for await (const c of req) body += c;
        const { id, method, params } = JSON.parse(body);
        let out;
        try {
          out = { jsonrpc: "2.0", id, result: await rpc(method, params) };
        } catch (e) {
          out = { jsonrpc: "2.0", id, error: { code: e.code ?? -32603, message: e.message } };
        }
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify(out));
      });
      await new Promise((r) => server.listen(0, "127.0.0.1", r));
      return { url: `http://127.0.0.1:${server.address().port}`, close: () => new Promise((r) => server.close(r)) };
    },
  };
}

/**
 * The public gate over a practice provider and testnet.mjs (import it after pointing SEND_TESTNET_RPC / _DIR / _STATE at
 * a stand-in): { base, visitorRpc(path, body, ip), close }. Needs PUBLIC_ORIGIN set (util.mjs reads it per request).
 */
export async function gateOver({ practice, testnet, tmp, world = { diamond: "0x" + "d1".padStart(40, "0"), cast: [] } }) {
  const gate = createGate({
    cfg: readConfig({ PUBLIC_ORIGIN: process.env.PUBLIC_ORIGIN }),
    port: 4999,
    index: path.join(GAME, "public", "index.html"),
    practice: {
      rpc: practice,
      accounts: () => [],
      serialized: (fn) => fn(),
      sendTransaction: async () => {
        throw fault(-32602, "no moves on this stand-in");
      },
      fund: async () => {},
      world: async () => world,
      saveDir: () => tmp,
      saveId: () => "save-1",
      poke: () => {},
    },
    testnet: {
      world: () => testnet.testnetWorld().catch(() => null),
      read: testnet.testnetRead,
      fresh: testnet.upstream,
      castMove: async () => {
        throw fault(-32602, "no moves on this stand-in");
      },
      readPlayer: async () => ({ saveId: "tn" }),
      writePlayer: async () => {},
      stateDir: tmp,
    },
    rh: { net: () => ({ sessions: { current: () => null, accountFor: async () => 0 } }) },
    artifacts: async () => ({ world: { core: { facets: [] }, modules: [] }, contracts: {} }),
  });
  const server = createServer(async (req, res) => {
    gate.wrap(req, res);
    try {
      if (!gate.allowed(req)) return res.writeHead(403).end(JSON.stringify({ error: "forbidden" }));
      const url = new URL(req.url, "http://x");
      const net = url.searchParams.get("net") === "testnet" ? "testnet" : "local";
      if (await gate.handle(req, res, url, net)) return;
      res.writeHead(404, { "content-type": "application/json" }).end(JSON.stringify({ error: "not here" }));
    } catch (e) {
      const { status, body } = gate.error(req, e);
      res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body));
    }
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const visitorRpc = async (p, body, ip = "203.0.113.9") => (await raw(base, "POST", p, { ...tunnel(ip), "content-type": "application/json" }, typeof body === "string" ? body : JSON.stringify(body))).json;
  return { gate, base, visitorRpc, close: () => new Promise((r) => server.close(r)) };
}

/** A testnet world for testnet.mjs (SEND_TESTNET_DIR / SEND_TESTNET_STATE under `tmp`): no cast, so no keys. */
export function testnetEnv(tmp, rpcUrl) {
  const dir = path.join(tmp, "testnet");
  const state = path.join(tmp, "state");
  mkdirSync(dir, { recursive: true });
  mkdirSync(state, { recursive: true });
  writeFileSync(path.join(dir, "world.json"), JSON.stringify({ diamond: "0x" + "d1".padStart(40, "0"), chainId: 46630, cast: [], modules: {}, startBlock: 0 }));
  process.env.SEND_TESTNET_RPC = rpcUrl;
  process.env.SEND_TESTNET_DIR = dir;
  process.env.SEND_TESTNET_STATE = state;
}
