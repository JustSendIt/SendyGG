/**
 * Sendy's Universe: the off-chain fun on the way (UNIVERSE.md §4, §6). Shards, stars and
 * Glitchlings are the game's own: never tokens, never money, never on the chain.
 *
 *   Send Blocks   hit from below: 1-3 shards (a lucky 5), once per UTC day per block, rolled here
 *   shards        placed ones are found once ever; every placed shard of a region is a star
 *   encounters    signed by the server (HMAC-SHA256 with the net's own secret), short-lived and
 *                 single-use: species by region and rarity, a level, the creature's max HP
 *   catches       rolled here from the species' rarity and the HP the creature has left; every
 *                 species of a type caught is a star
 */
import { createHmac, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import { readFileSync } from "node:fs";

export const ENCOUNTER_MS = 5 * 60_000;
export const TYPES = ["pump", "hodl", "dump"]; // pump > hodl > dump > pump
export const RARE_CHANCE = 0.1;

/** The world's items and Glitchlings, from public/meta/world-items.json. */
export function loadWorldItems(file) {
  const doc = JSON.parse(readFileSync(file, "utf8"));
  const items = new Map(doc.items.map((it) => [it.id, it]));
  const species = new Map(doc.glitchlings.map((g) => [g.id, g]));
  const shardsByRegion = new Map();
  for (const it of doc.items) if (it.kind === "shard") (shardsByRegion.get(it.region) ?? shardsByRegion.set(it.region, []).get(it.region)).push(it.id);
  return { doc, items, species, shardsByRegion, regions: [...new Set(doc.items.map((it) => it.region))] };
}

/** Shards a Send Block gives: 1-3, a 1-in-20 jackpot of 5 (`roll` is (n) => an integer below n). */
export function rollBlock(roll = randomInt) {
  return roll(20) === 0 ? 5 : 1 + roll(3);
}

const b64 = (buf) => Buffer.from(buf).toString("base64url");

/**
 * A signed encounter in `region` for `who` (a Send ID, or 0 for a guest).
 * Token: base64url(JSON) "." base64url(HMAC-SHA256(secret, that JSON)).
 */
export function makeEncounter({ secret, world, region, who, net, now = Date.now(), roll = randomInt }) {
  const here = [...world.species.values()].filter((g) => g.regions.includes(region));
  if (!here.length) return null;
  const rare = here.filter((g) => g.rarity === "rare");
  const common = here.filter((g) => g.rarity !== "rare");
  const pool = rare.length && (roll(1000) < RARE_CHANCE * 1000 || !common.length) ? rare : common;
  const g = pool[roll(pool.length)];
  const level = 2 + roll(9) + (g.rarity === "rare" ? 4 : 0) + (region === "frontier" ? 2 : 0);
  const hp = g.hp + 2 * level;
  const body = { v: 1, net, sp: g.id, lvl: level, hp, who: who || 0, iat: now, exp: now + ENCOUNTER_MS, n: randomBytes(12).toString("hex") };
  const json = JSON.stringify(body);
  const token = `${b64(json)}.${b64(createHmac("sha256", secret).update(json).digest())}`;
  return { encounter: token, species: g.id, name: g.name, type: g.type, rarity: g.rarity, level, maxHp: hp, expiresAt: body.exp };
}

/** The encounter's body if `token` is ours, for this net and caller, and not expired; else { error }. */
export function readEncounter({ secret, token, net, who, now = Date.now() }) {
  const parts = String(token ?? "").split(".");
  if (parts.length !== 2 || parts[0].length > 1024) return { error: "not an encounter" };
  let json;
  try {
    json = Buffer.from(parts[0], "base64url").toString("utf8");
  } catch {
    return { error: "not an encounter" };
  }
  const want = createHmac("sha256", secret).update(json).digest();
  const got = Buffer.from(parts[1], "base64url");
  if (got.length !== want.length || !timingSafeEqual(got, want)) return { error: "that encounter was not signed here" };
  let body;
  try {
    body = JSON.parse(json);
  } catch {
    return { error: "not an encounter" };
  }
  if (body.v !== 1 || body.net !== net) return { error: "that encounter belongs to another world" };
  if ((body.who || 0) !== (who || 0)) return { error: "that encounter is someone else's" };
  if (!(body.exp > now)) return { error: "that Glitchling got away: the encounter expired", expired: true };
  return { body };
}

/** The chance (0..1) to catch a creature of `rarity` with `hp` of `maxHp` left. */
export function catchChance(rarity, hp, maxHp) {
  const left = Math.min(1, Math.max(0, hp / maxHp));
  const base = rarity === "rare" ? 0.3 : 0.6;
  return Math.min(0.92, Math.max(0.05, base * (1.5 - 1.2 * left)));
}

/** Rolls a catch: { caught, chance }. A creature already fainted (hp 0) can't be caught. */
export function rollCatch({ rarity, hp, maxHp, roll = randomInt }) {
  if (hp <= 0) return { caught: false, chance: 0, fainted: true };
  const chance = catchChance(rarity, hp, maxHp);
  return { caught: roll(10_000) < Math.round(chance * 10_000), chance };
}
