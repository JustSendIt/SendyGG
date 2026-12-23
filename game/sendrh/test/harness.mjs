/**
 * Test harness: one chain's SendRH half over the stub chain, behind a real HTTP
 * server on a free port, with a moveable clock and a cookie-keeping client.
 */
import { createServer } from "node:http";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fixedAbi } from "../abi.mjs";
import { createNet, serve } from "../index.mjs";
import { STUB_ABI, stubChain } from "./stub-chain.mjs";

/** `extraAbi` and `extra`: another module's functions on the stub's diamond (stubChain), in the server's ABI too.
 *  `refuseWallet`: the net's own refusal of a wallet (createNet), e.g. the practice chain's published keys.
 *  `net`: more of createNet's options. */
export async function harness({ chainId, extraAbi = [], extra = null, refuseWallet = null, net = {} } = {}) {
  const stub = stubChain({ chainId, extraAbi, extra });
  const base = process.env.SEND_RH_TEST_TMP ?? os.tmpdir();
  const dir = mkdtempSync(path.join(base, "sendrh-test-"));
  let t = Date.now();
  const clock = () => t;
  const logs = [];
  const n = createNet({ adapter: stub.adapter, abi: fixedAbi([...STUB_ABI, ...extraAbi]), dir: path.join(dir, "rh"), clock, log: (m) => logs.push(m), refuseWallet, ...net });
  const server = createServer((req, res) => serve(n, req, res, new URL(req.url, `http://${req.headers.host}`)));
  // an idle connection is kept for the whole test: node closes one after 5 s, and on a busy Mac a test can pause longer
  // than that between two requests, whose second one then dies on it ("read ECONNRESET")
  server.keepAliveTimeout = 600_000;
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const origin = `http://127.0.0.1:${server.address().port}`;

  /**
   * A cookie-keeping client. `visitor`: its requests carry a proxy header, so the server never takes them for
   * this machine's own page (util.isLocal), as a visitor through the tunnel.
   */
  function client({ visitor = false } = {}) {
    const jar = new Map();
    async function send(method, p, body, extra = {}) {
      const headers = { ...extra };
      if (visitor) headers["x-forwarded-for"] = "203.0.113.7";
      if (jar.size) headers.cookie = [...jar].map(([k, v]) => `${k}=${v}`).join("; ");
      const res = await fetch(origin + p, { method, headers, body });
      for (const c of res.headers.getSetCookie()) {
        const [pair, ...attrs] = c.split(";").map((s) => s.trim());
        const [k, v] = pair.split("=");
        if (attrs.some((a) => /^max-age=0$/i.test(a)) || !v) jar.delete(k);
        else jar.set(k, v);
      }
      return res;
    }
    async function call(method, p, body) {
      const res = await send(method, p, body === undefined ? undefined : JSON.stringify(body), body !== undefined ? { "content-type": "application/json" } : {});
      const text = await res.text();
      return { status: res.status, body: text ? JSON.parse(text) : null, headers: res.headers };
    }
    /** Any body and headers; the answer's bytes as they came. */
    async function raw(method, p, body, headers = {}) {
      const res = await send(method, p, body, headers);
      const buf = Buffer.from(await res.arrayBuffer());
      let json = null;
      if (String(res.headers.get("content-type")).startsWith("application/json")) json = JSON.parse(buf.toString("utf8"));
      return { status: res.status, headers: res.headers, buf, body: json };
    }
    return {
      jar,
      get: (p) => call("GET", p),
      post: (p, b = {}) => call("POST", p, b),
      del: (p, b) => call("DELETE", p, b),
      raw,
    };
  }

  /** Signs in with a wallet: challenge, personal_sign, verify. */
  async function walletSignIn(c, wallet, purpose = "signin") {
    const { body } = await c.post("/api/rh/auth/nonce", { address: wallet.address, purpose });
    const signature = await wallet.signMessage(body.message);
    return { ...(await c.post("/api/rh/auth/wallet", { address: wallet.address, signature })), message: body.message, signature };
  }

  return {
    stub,
    n,
    dir,
    origin,
    logs,
    clock,
    advance: (ms) => (t += ms),
    client,
    walletSignIn,
    async close() {
      await new Promise((r) => server.close(r));
      await n.keeper.stop();
      await n.duties.stop();
      await n.indexer.stop();
      n.db.close();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}
