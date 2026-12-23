/**
 * Test helpers for public mode: requests with any Host header (fetch won't set one), a visitor's
 * tunnelled headers, and a scoped environment (util.mjs reads PUBLIC_ORIGIN / TRUST_PROXY per call).
 */
import { request } from "node:http";
import { Interface } from "ethers";

const ACCOUNT_OF = new Interface(["function rhAccountOf(address wallet) view returns (uint256)"]);
/**
 * A stub chain's answer to rhAccountOf for one of the practice chain's published `accounts` (1000 + its index), or null
 * for any other call: a world whose published accounts each hold a Send ID of their own, as every public world has
 * before it takes a visitor's move (round 5's (d): gate/index.mjs publishedReady).
 */
export function publishedAccountOf(data, accounts) {
  if (!String(data ?? "").startsWith(ACCOUNT_OF.getFunction("rhAccountOf").selector)) return null;
  const i = accounts.map((a) => String(a).toLowerCase()).indexOf(String(ACCOUNT_OF.decodeFunctionData("rhAccountOf", data)[0]).toLowerCase());
  return i < 0 ? null : ACCOUNT_OF.encodeFunctionResult("rhAccountOf", [1000n + BigInt(i)]);
}

/** One request: { status, headers: { get(name), raw }, json, text }. No keep-alive, so servers close at once. */
export function raw(base, method, p, headers = {}, body) {
  const u = new URL(base);
  return new Promise((ok, no) => {
    const r = request({ host: u.hostname, port: u.port, method, path: p, headers, agent: false }, (res) => {
      let t = "";
      res.setEncoding("utf8");
      res.on("data", (c) => (t += c));
      res.on("end", () => {
        let json = null;
        try {
          json = t ? JSON.parse(t) : null;
        } catch {}
        const get = (k) => {
          const v = res.headers[k.toLowerCase()];
          return Array.isArray(v) ? v.join(", ") : (v ?? null);
        };
        ok({ status: res.statusCode, headers: { get, raw: res.headers }, json, text: t });
      });
    });
    r.on("error", no);
    r.end(body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body));
  });
}

/** What Cloudflare's tunnel sends: the public Host and the visitor's address. */
export const tunnel = (ip = "203.0.113.9", host = "play.example.test") => ({ host, "cf-connecting-ip": ip });

/** Runs `fn` with these environment variables (undefined deletes one), then puts them back. */
export async function withEnv(env, fn) {
  const keep = {};
  for (const k of Object.keys(env)) {
    keep[k] = process.env[k];
    if (env[k] === undefined) delete process.env[k];
    else process.env[k] = env[k];
  }
  try {
    return await fn();
  } finally {
    for (const [k, v] of Object.entries(keep)) v === undefined ? delete process.env[k] : (process.env[k] = v);
  }
}

/** A cookie jar over raw(): keeps Set-Cookie values by name. */
export function jar() {
  const m = new Map();
  return {
    m,
    header: () => [...m].map(([k, v]) => `${k}=${v}`).join("; "),
    take(res) {
      const sc = res.headers.raw["set-cookie"] ?? [];
      for (const c of sc) {
        const [pair, ...attrs] = c.split(";").map((s) => s.trim());
        const i = pair.indexOf("=");
        const k = pair.slice(0, i);
        const v = pair.slice(i + 1);
        if (!v || attrs.some((a) => /^max-age=0$/i.test(a))) m.delete(k);
        else m.set(k, v);
      }
      return res;
    },
  };
}
