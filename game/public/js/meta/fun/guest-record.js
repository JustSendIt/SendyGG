// A guest's progress in this browser (localStorage `meta.fun.guest.<net>`): the shards, placed shards found,
// today's Send Blocks, stars and Glitchdex that progress.js keeps for a player with no Send ID signed in. Kept
// apart from progress.js so the sign-up screens (engine/guest.js, the title) can say what a guest found without
// loading SendRH's client. The record goes to a Send ID once, when it signs in (progress.js offerCarry,
// game/meta/carry.mjs).
import { NET } from "../../chain.js";

export const guestKey = () => `meta.fun.guest.${NET.id}`;
export function readLocal(k, d) {
  try {
    return JSON.parse(localStorage.getItem(k) || "null") ?? d;
  } catch {
    return d;
  }
}
export function writeLocal(k, v) {
  try {
    localStorage.setItem(k, JSON.stringify(v));
  } catch {}
}

/** This browser's guest record when it holds anything ({ shards, found, day, blocks, stars, dex }), else null. */
export function guestRecord() {
  const g = readLocal(guestKey(), null);
  if (!g || typeof g !== "object") return null;
  return (g.shards ?? 0) > 0 || g.found?.length || g.stars?.length || Object.keys(g.dex ?? {}).length ? g : null;
}

/** The guest record in counts: { shards, found, catches, species, stars, skyStars }, or null. */
export function guestSummary(g = guestRecord()) {
  if (!g) return null;
  const dex = Object.values(g.dex ?? {});
  const stars = (g.stars ?? []).filter((s) => typeof s === "string");
  return {
    shards: g.shards ?? 0,
    found: g.found?.length ?? 0,
    catches: dex.reduce((n, d) => n + (d?.count ?? 0), 0),
    species: dex.length,
    stars: stars.filter((s) => !s.startsWith("sky:")).length,
    skyStars: stars.filter((s) => s.startsWith("sky:")).length,
  };
}

export const plural = (n, one, many = one + "s") => `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;

/** "12 shards, 2 Glitchlings and 1 star": what a guest record holds, in words ("" for nothing). */
export function guestWords(s = guestSummary()) {
  if (!s) return "";
  const parts = [s.shards ? plural(s.shards, "shard") : "", s.catches ? plural(s.catches, "Glitchling") : "", s.stars + s.skyStars ? plural(s.stars + s.skyStars, "star") : ""].filter(Boolean);
  return parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}` : (parts[0] ?? "");
}
