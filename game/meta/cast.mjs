// The server's one NPC draft (public/js/meta/npc-draft.js): Send Sports, Send Racing and the Sky Circuit all draw their
// CPU players from it, so no NPC plays in two matches or races at once on this server.
import { readFileSync } from "node:fs";
import { castOf, createDraft } from "../public/js/meta/npc-draft.js";

export const CAST = castOf(JSON.parse(readFileSync(new URL("./npcs.json", import.meta.url), "utf8")).npcs);
export const DRAFT = createDraft({ cast: CAST });
