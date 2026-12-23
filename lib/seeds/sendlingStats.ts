/**
 * Starting state for every Sendling's stats (contracts/sendlings/SENDLINGSTATS.md): the skill each wardrobe type raises,
 * from lib/seeds/wardrobe-skills.json, set once by the diamond's owner for every type the diamond has (a type's skill is
 * fixed for good once set). The init (SendlingStatsInit) moved the Sendlings already adopted; the live upgrade
 * (game/upgrade.mjs presentsStep) sets the types added since with `sendlingStatsCalls`, after the calls that add them.
 * Keys are `seed.sendlingStats.<step>`.
 */
import { readFileSync } from "node:fs";
import type { SeedContext } from "../forge-world.ts";
import type { Seed } from "./index.ts";

type Fit = { id: number; name: string; slot: string };
const HERE = new URL(".", import.meta.url);
const SKILLS_DOC = JSON.parse(readFileSync(new URL("wardrobe-skills.json", HERE), "utf8")) as { skills: string[]; bySlot: Record<string, string>; types: Record<string, string> };
const CATALOGUE = JSON.parse(readFileSync(new URL("wardrobe-catalogue.json", HERE), "utf8")) as { fits: Fit[] };

/** The Sendlands' skills in the contract's order (LibSendlingStats): a skill's index is its number on chain. */
export const SKILLS: readonly string[] = SKILLS_DOC.skills;
/** The most types one `sendlingStatsSetTypeSkills` call sets (LibSendlingStats.SET_MAX). */
export const SKILL_BATCH = 200;

/** The skill (its index) wardrobe type `fit` raises: wardrobe-skills.json's, else its slot's default. */
export function skillOfFit(fit: Fit): number {
  const name = SKILLS_DOC.types[String(fit.id)] ?? SKILLS_DOC.bySlot[fit.slot] ?? "spirit";
  const i = SKILLS.indexOf(name);
  if (i < 0) throw new Error(`wardrobe-skills.json: type ${fit.id} (${fit.name}) names "${name}", not a skill`);
  return i;
}

export interface StatsCall {
  key: string;
  label: string;
  contract: string;
  fn: string;
  args: unknown[];
  what: string;
}

/**
 * The owner's calls that set every catalogue type's skill not set yet: the types the diamond has, or, with `upTo`, the
 * catalogue's up to that id too (types an earlier call of the same run adds). [] when every one is set.
 */
export async function sendlingStatsCalls(read: (contract: string, fn: string, args?: unknown[]) => Promise<any>, opts: { upTo?: number } = {}): Promise<StatsCall[]> {
  const config = await read("WardrobeViewFacet", "wardrobeConfig").catch(() => null);
  if (!config) return []; // no wardrobe on this world (yet): no types to name
  const have = Number(config.types);
  const upTo = Math.max(have, opts.upTo ?? 0);
  const set = new Set<number>();
  for (let from = 1; from <= have; from += 500) {
    const r = await read("SendlingStatsViewFacet", "wardrobeTypeSkillsOf", [BigInt(from), 500n]);
    [...r.set].forEach((on: boolean, i: number) => on && set.add(from + i));
  }
  const todo = [...CATALOGUE.fits].filter((f) => f.id <= upTo && !set.has(f.id)).sort((a, b) => a.id - b.id);
  const calls: StatsCall[] = [];
  for (let k = 0; k < todo.length; k += SKILL_BATCH) {
    const batch = todo.slice(k, k + SKILL_BATCH);
    calls.push({
      key: `types.${batch[0].id}`,
      label: "Sendling stats",
      contract: "SendlingStatsAdminFacet",
      fn: "sendlingStatsSetTypeSkills",
      args: [batch.map((f) => BigInt(f.id)), batch.map(skillOfFit)],
      what: `the skill wardrobe types ${batch[0].id}–${batch[batch.length - 1].id} raise (${batch.length} types)`,
    });
  }
  return calls;
}

export const sendlingStats: Seed = {
  id: "sendlingStats",
  async run(ctx: SeedContext) {
    const { r } = ctx;
    const calls = await sendlingStatsCalls((contract, fn, args = []) => r.read(ctx.diamond, contract, fn, args));
    for (const c of calls) await r.send(`seed.sendlingStats.${c.key}`, { to: ctx.diamond, contract: c.contract, fn: c.fn, args: c.args });
    const m = (await r.read(ctx.diamond, "SendlingStatsViewFacet", "sendlingStatsMigration", [])) as readonly [boolean, bigint, bigint, bigint];
    return { migrated: m[0], moved: Number(m[1]), raised: Number(m[2]), typesSet: Number(m[3]) };
  },
};

export const SENDLING_STATS_SEEDS: Seed[] = [sendlingStats];
