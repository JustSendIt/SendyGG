// A kit world's islands dressed before anything draws them (the minimap at mount, the ground at install): each its
// biome's ground in the world's own colours (islands.js LOOKS) and its biome's plants, thinned to its size and its
// "plants" choice (biomes.js, read by props.js, flora.js, grass.js and trees.js).
import { setLook } from "../meta/islands.js";
import { BIOMES, setBiome } from "../meta/biomes.js";

const PLAIN = { top: "#3a4434", lip: "#4f5c47", rock: "#2a2f28", rock2: "#15180f", road: "#1c2119" };

export function dress(layout, doc) {
  const G = doc.theme.ground ?? {};
  for (const r of layout.regionIds) {
    const reg = layout.regions[r];
    const b = BIOMES[reg.biome] ?? null;
    // (a contained land's shore meets the water: no neon lip there, the rock's own colour)
    const lip = doc.theme.land === "contained" ? { trim: "#202326", trim2: "#202326" } : { trim: doc.theme.trim, trim2: doc.theme.trim2 };
    setLook(r, { ...(b?.ground ?? PLAIN), ...G, ...lip, line: doc.theme.accent }, b?.pattern ?? 0);
    if (!b || reg.plants === "none") {
      setBiome(r, null);
      continue;
    }
    const g = layout.islands[r];
    let area = 0;
    for (let i = 0; i < g.f.length; i++) if (g.f[i] < 0) area++;
    const k = Math.max(0.12, Math.min(1.2, area / 16000)) * (reg.plants === "lush" ? 1.4 : 0.7);
    setBiome(r, { ...b, plan: b.plan.map(([kind, n]) => [kind, Math.round(n * k)]), grass: b.grass ? { ...b.grass, density: b.grass.density * (reg.plants === "lush" ? 1 : 0.6) } : null });
  }
}
