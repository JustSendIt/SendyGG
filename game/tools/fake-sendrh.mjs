#!/usr/bin/env node
// A stand-in for SendRH.com's "Sign in with Send" provider (JustSendIt lib/oidc.js), for playtests of "Sign in with
// SendRH.com" and the Send Power plan on a throwaway server: it lets every trip in (no sign-in page, no boxes), names a
// made-up member, and answers the token endpoint (authorization_code with PKCE, and refresh_token, rotating: a used one
// presented again ends the chain, as sendrh.com does), userinfo (the member's Send Power climbs by `FAKE_SENDRH_STEP` at
// each read, so a live re-read shows), the handles check (no name is a member's) and the wallet sign-in (no account).
// Never point a real server at it: it is for this machine's playtests only, and it binds 127.0.0.1.
//
//   node game/tools/fake-sendrh.mjs --port 4862 --client <file>     the client file the game reads (SENDRH_CLIENT_FILE):
//                                                                   written here, 0600, with a made-up secret
//   then start the game with SENDRH_CONNECT_BASE=http://127.0.0.1:4862 SENDRH_CLIENT_FILE=<file> PUBLIC_ORIGIN=…
//
//   POST /__fake/offline?on=0|1   stop (or start again) giving refresh tokens: a member who left "Stay up to date" unticked
//   POST /__fake/verified?on=0|1|none  the one-box trip's answer: passed the holder check, not yet, or the box left unticked
//   POST /__fake/revoke           end every refresh chain (as a member revoking the game at sendrh.com)
//   GET  /__fake/state            the members, codes and chains (counts only)
import { createHash, randomBytes } from "node:crypto";
import { chmodSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";

const arg = (k, d) => {
  const i = process.argv.indexOf(`--${k}`);
  return i > 0 ? process.argv[i + 1] : d;
};
const PORT = Number(arg("port", 4862));
const CLIENT_FILE = arg("client");
const STEP = Number(process.env.FAKE_SENDRH_STEP ?? 250);
const secret = randomBytes(32).toString("hex");
if (CLIENT_FILE) {
  writeFileSync(CLIENT_FILE, JSON.stringify({ client_id: "sendy.gg", secret }) + "\n", { mode: 0o600 });
  chmodSync(CLIENT_FILE, 0o600);
}
const b64url = (b) => Buffer.from(b).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const S = { offline: true, verified: true, codes: new Map(), access: new Map(), refresh: new Map(), members: 0 };
/** A made-up member per trip (each sign-up in a playtest is someone new). */
function member() {
  const n = ++S.members;
  return { sub: `fake-sub-${n}-${randomBytes(8).toString("hex")}`, preferred_username: `FakeMember${n}`, send_id: 900 + n, send_power: 120_000 + 1_111 * n, send_level: 23, send_title: "Rocket Rider 🚀" };
}
const json = (res, code, o) => (res.writeHead(code, { "content-type": "application/json", "cache-control": "no-store" }), res.end(JSON.stringify(o)));
const okClient = (req) => req.headers.authorization === "Basic " + Buffer.from(`sendy.gg:${secret}`).toString("base64");
const scopes = (s) => String(s ?? "").split(" ").filter(Boolean);
/** The game's one-box trip ("has your wallet passed the holder check?"): the member who was last here, and only that yes or no. */
const oneBox = (list) => list.includes("send.verified") && !list.includes("send.power");

createServer(async (req, res) => {
  const u = new URL(req.url, `http://127.0.0.1:${PORT}`);
  let body = "";
  for await (const c of req) body += c;
  if (u.pathname === "/oauth/authorize") {
    // let every trip in: a code for a made-up member, bound to the PKCE challenge, straight back to the app
    const q = u.searchParams;
    const code = randomBytes(16).toString("hex");
    const granted = scopes(q.get("scope")).filter((s) => s !== "offline_access" || S.offline);
    S.codes.set(code, { challenge: q.get("code_challenge"), redirect: q.get("redirect_uri"), claims: oneBox(granted) && S.last ? S.last : (S.last = member()), scope: granted.join(" ") });
    const back = new URL(q.get("redirect_uri"));
    back.searchParams.set("code", code);
    back.searchParams.set("state", q.get("state") ?? "");
    res.writeHead(302, { Location: back.toString() });
    return res.end();
  }
  if (u.pathname === "/oauth/token" && req.method === "POST") {
    if (!okClient(req)) return json(res, 401, { error: "invalid_client" });
    const f = new URLSearchParams(body);
    const issue = (claims, scope, chain) => {
      const at = randomBytes(16).toString("hex");
      S.access.set(at, { claims, only: oneBox(scopes(scope)) });
      const out = { access_token: at, token_type: "Bearer", expires_in: 3600, scope };
      if (scopes(scope).includes("offline_access")) {
        const rt = randomBytes(24).toString("hex");
        S.refresh.set(rt, { chain, used: false });
        out.refresh_token = rt;
      }
      return out;
    };
    if (f.get("grant_type") === "refresh_token") {
      const r = S.refresh.get(f.get("refresh_token"));
      if (!r || r.used || r.chain.revoked) {
        if (r) r.chain.revoked = true;
        return json(res, 400, { error: "invalid_grant", error_description: "that refresh token was already used or revoked: sign in again" });
      }
      r.used = true;
      return json(res, 200, issue(r.chain.claims, r.chain.scope, r.chain));
    }
    const c = S.codes.get(f.get("code"));
    if (!c || f.get("redirect_uri") !== c.redirect) return json(res, 400, { error: "invalid_grant" });
    if (b64url(createHash("sha256").update(f.get("code_verifier") ?? "").digest()) !== c.challenge) return json(res, 400, { error: "invalid_grant", error_description: "PKCE" });
    S.codes.delete(f.get("code"));
    return json(res, 200, { ...issue(c.claims, c.scope, { claims: c.claims, scope: c.scope, revoked: false }), id_token: "fake.fake.fake" });
  }
  if (u.pathname === "/oauth/userinfo") {
    const { claims, only } = S.access.get(String(req.headers.authorization ?? "").replace(/^Bearer /, "")) ?? {};
    if (!claims) return json(res, 401, { error: "invalid_token" });
    claims.send_power += STEP; // the member keeps posting on sendrh.com: a live re-read shows it
    return json(res, 200, only ? { sub: claims.sub, ...(S.verified === null ? {} : { send_verified: S.verified }) } : claims);
  }
  if (u.pathname === "/oauth/handles" && req.method === "POST") {
    if (!okClient(req)) return json(res, 401, { error: "invalid_client" });
    const hs = JSON.parse(body || "{}").handles ?? [];
    return json(res, 200, { handles: Object.fromEntries(hs.map((h) => [String(h).toLowerCase(), false])), taken: [] });
  }
  if (u.pathname === "/oauth/wallet" && req.method === "POST") return json(res, 404, { error: "no_account", error_description: "this wallet is not on a Send account" });
  if (u.pathname === "/__fake/offline" && req.method === "POST") return (S.offline = u.searchParams.get("on") !== "0"), json(res, 200, { offline: S.offline });
  if (u.pathname === "/__fake/verified" && req.method === "POST") return (S.verified = { 0: false, 1: true }[u.searchParams.get("on")] ?? null), json(res, 200, { verified: S.verified });
  if (u.pathname === "/__fake/revoke" && req.method === "POST") {
    for (const r of S.refresh.values()) r.chain.revoked = true;
    return json(res, 200, { revoked: S.refresh.size });
  }
  if (u.pathname === "/__fake/state") return json(res, 200, { offline: S.offline, members: S.members, codes: S.codes.size, access: S.access.size, refresh: S.refresh.size });
  json(res, 404, { error: "no such route" });
}).listen(PORT, "127.0.0.1", () => console.log(`fake sendrh.com on http://127.0.0.1:${PORT}${CLIENT_FILE ? ` (client file ${CLIENT_FILE})` : ""}`));
