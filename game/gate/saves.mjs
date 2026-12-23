/**
 * Visitors' progress saves (public mode, game/PUBLIC.md). A visitor never names whose save they
 * read or write: the key comes from who they are.
 *
 *   testnet   the signed-in SendRH session: its wallet (lower case) for a wallet session, acct-<Send ID>
 *             for an email session (testnet.mjs files both in game/.testnet/players/, a wallet's beside
 *             the one this machine's page keeps for it). No session: the page keeps progress in the
 *             browser (localStorage) until the player signs in.
 *   practice  the visitor's own practice account (gate/visitors.mjs), one file per account in the
 *             practice save's visitors folder. This machine's own page keeps its one progress.json.
 *
 * Each save is a JSON object of at most cfg.saves.maxBytes, written whole and atomically, one write at
 * a time per file, at most cfg.saves.perMin a minute per key, encrypted under the save's keyring
 * (game/sendrh/atrest.mjs; a save from before it is read as it is and sealed at its next write).
 */
import { existsSync } from "node:fs";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { openText, sealText } from "../sendrh/atrest.mjs";
import { keyDirOf, openKeyring } from "../sendrh/keyring.mjs";
import { MIN, fail, lc, rateLimiter } from "../sendrh/util.mjs";

/** A testnet session's save key, or a refusal in words. */
export async function testnetSaveKey(sessions, req) {
  const s = sessions.current(req);
  if (!s) fail(401, "sign in to keep your progress on the server: until then it stays in this browser", { needSession: true });
  if (s.stale) fail(401, "your session ended: sign in again to load your progress", { needSession: true, stale: true });
  if (s.kind === "wallet" && /^0x[0-9a-f]{40}$/.test(lc(s.wallet))) return lc(s.wallet);
  const account = await sessions.accountFor(s);
  if (!account) fail(409, "your account is still being set up on-chain: your progress is kept in this browser for now", { needAccount: true });
  return `acct-${account}`;
}

/** Practice saves, one file per visitor account (`keys`: the save's keyring, default <save>/keys). */
export function createSaveStore({ dir, keys = openKeyring(keyDirOf(path.dirname(path.dirname(dir)))) }) {
  const writes = new Map();
  const fileOf = (key) => {
    if (!/^0x[0-9a-f]{40}$/.test(key)) fail(400, "bad save key");
    return path.join(dir, `${key}.json`);
  };
  return {
    async read(key, saveId) {
      const f = fileOf(lc(key));
      const text = existsSync(f) ? openText(keys, await readFile(f, "utf8")) : null;
      const saved = text ? JSON.parse(text) : {};
      return saved.saveId === saveId ? saved : { saveId }; // a save from before a world reset starts over
    },
    async write(key, body, saveId) {
      if (body?.saveId !== saveId) fail(409, "stale save: this page belongs to a world that was reset");
      const f = fileOf(lc(key));
      const text = sealText(keys, JSON.stringify(body));
      const next = (writes.get(f) ?? Promise.resolve()).catch(() => {}).then(async () => {
        await mkdir(dir, { recursive: true, mode: 0o700 });
        await writeFile(f + ".tmp", text, { mode: 0o600 });
        await rename(f + ".tmp", f);
      });
      writes.set(f, next);
      await next;
    },
  };
}

/** The per-key write limiter, and the body check: a plain object of at most `maxBytes`. */
export function saveLimits(cfg, clock = Date.now) {
  const limit = rateLimiter(clock);
  return {
    take(key) {
      if (!limit(`save:${key}`, cfg.saves.perMin, MIN)) fail(429, "saving too often: your progress is kept, try again in a moment");
    },
    check(body) {
      if (!body || typeof body !== "object" || Array.isArray(body)) fail(400, "a save is a JSON object");
    },
  };
}
