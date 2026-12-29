/**
 * GET /api/abis: what every compiled contract can do (its ABI), with lib/world.json: 1.7 MB of JSON, 104 KB packed. The
 * page asks for it once per load (public/js/chain.js boot).
 * GET /api/artifacts: the same with their bytecode, 4.85 MB of it, 930 KB packed: only for deploying one (bytecodeOf).
 *
 * Each used to be turned into text again for every request (about 16 ms of the server's one thread each) and sent whole
 * with `no-store`, so a loop of requests stalled the game for everyone. Now:
 *
 *   - the text is made once per build, as one Buffer, with its gzip beside it (a page that takes gzip gets about a
 *     fifth of the bytes through the tunnel);
 *   - it carries an ETag (the build id and a hash of the bytes): a page that has it already gets a 304 and no body;
 *   - a visitor who asks with this server's own build (`?b=<build>`, as chain.js does) may keep it for five minutes (the ABIs
 *     a day: a new build is a new address), in the browser and at Cloudflare's edge. Any other address (no `b`, another build's) is revalidated every time, so a
 *     made-up `?b=` can't park one build's contracts at the edge under another build's name;
 *   - a visitor's address gets at most ARTIFACTS.perIpMin whole copies a minute (a 304 costs nothing and isn't
 *     counted). One page load is one copy at most, and none while the browser still holds it.
 */
import { createHash } from "node:crypto";
import { promisify } from "node:util";
import { gzip } from "node:zlib";
import { LIMIT, noteRefusal } from "../sendrh/util.mjs";

const gz = promisify(gzip);
export const ARTIFACTS = { perIpMin: 30, maxAge: 300, abiAge: 86400 };
const bare = (tag) => String(tag ?? "").trim().replace(/^W\//, "");

/**
 * @param o.artifacts () => Promise<object> (server.mjs gameArtifacts: the same object for as long as the server runs)
 * @param o.build     the build this server runs (game/.build), or null on this machine's own game
 */
export function createArtifactAnswer({ artifacts, build = null }) {
  const made = {}; // all, abis: { of, body: Promise<{ raw, gz, etag }> }
  const abisOf = ({ world, contracts }) => ({ world, contracts: Object.fromEntries(Object.entries(contracts ?? {}).map(([name, { abi }]) => [name, { abi }])) });
  function body(of, abis) {
    const kind = abis ? "abis" : "all";
    if (made[kind]?.of !== of) {
      made[kind] = {
        of,
        body: (async () => {
          const raw = Buffer.from(JSON.stringify(abis ? abisOf(of) : of));
          return { raw, gz: await gz(raw), etag: `W/"${build ?? "dev"}-${createHash("sha256").update(raw).digest("hex").slice(0, 16)}"` };
        })(),
      };
    }
    return made[kind].body;
  }
  /**
   * Answers the request. `abis`: without the bytecode; `visitor`: through the public origin; `take`: () => false when this visitor's address has had
   * its whole copies for the minute.
   */
  return async function answer(req, res, url, { abis = false, visitor = false, take = null } = {}) {
    const b = await body(await artifacts(), abis);
    const mine = Boolean(build) && url.searchParams.get("b") === build;
    const head = { "content-type": "application/json", "cache-control": visitor && mine ? `public, max-age=${abis ? ARTIFACTS.abiAge : ARTIFACTS.maxAge}` : "no-cache", etag: b.etag, vary: "accept-encoding" };
    if (String(req.headers["if-none-match"] ?? "").split(",").some((t) => bare(t) === bare(b.etag))) {
      res.writeHead(304, head);
      return void res.end();
    }
    if (take && !take()) {
      noteRefusal(LIMIT.artifacts);
      res.writeHead(429, { "content-type": "application/json", "cache-control": "no-store", "retry-after": "60" });
      return void res.end(JSON.stringify({ error: "slow down: the game's contracts were just sent to your address many times. Try again in a minute." }));
    }
    const zipped = /\bgzip\b/i.test(String(req.headers["accept-encoding"] ?? ""));
    const out = zipped ? b.gz : b.raw;
    res.writeHead(200, { ...head, ...(zipped ? { "content-encoding": "gzip" } : {}), "content-length": out.length });
    res.end(out);
  };
}
