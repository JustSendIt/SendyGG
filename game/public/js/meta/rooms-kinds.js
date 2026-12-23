// The rooms inside the buildings (rooms-in.js): which of the nine archetypes each place's is. Pure, for the tests too.

/** The archetype of a place: by what it does (the manifest's category), Sendling Gardens' by their own. */
const STUDIO = new Set(["sendling", "wardrobe", "workshop", "rental", "prizeDraw", "rally", "daycare", "loom", "pocket"]);
export function archetypeOf(id, category) {
  if (STUDIO.has(id)) return "studio";
  return (
    {
      social: "hall", vote: "hall", id: "hall",
      market: "market", swap: "market", launch: "market",
      vault: "vault", lock: "vault", lend: "vault", time: "vault",
      craft: "workshop", mint: "workshop",
      games: "arcade",
      earn: "greenhouse",
      oracle: "observatory",
      battle: "barracks",
    }[category] ?? "hall"
  );
}
export const ARCHETYPES = ["hall", "market", "vault", "workshop", "arcade", "greenhouse", "observatory", "barracks", "studio"];
