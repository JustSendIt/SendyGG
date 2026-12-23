// The 2D Sendy's acts, read from engine/sendy2d.js without loading it (it fetches its sheet as it loads): the
// celebration kit's test checks every act a kind names is one he has, and that its sprite sheet is on disk.
import { existsSync, readFileSync } from "node:fs";

const src = readFileSync(new URL("../../public/js/engine/sendy2d.js", import.meta.url), "utf8");
export const SENDY_ACTS = [...src.match(/export const SENDY_ACTS = \[([^\]]+)\]/)[1].matchAll(/"(\w+)"/g)].map((m) => m[1]).filter((a) => existsSync(new URL(`../../public/img/sendy/sendy-act-${a}.webp`, import.meta.url)));
