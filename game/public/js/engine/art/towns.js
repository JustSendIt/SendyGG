// Every building and landmark of the map on its spot, as pictures of the whole world (sheets.js lays them over the land).
import { ART_CSS, BUILDINGS } from "./buildings.js";
import { landmarkArt } from "./landmarks.js";
import { r1 } from "./kit.js";

/**
 * The `n`th of `of` pictures; they go on top of each other in order (north first, so what stands nearer covers what's
 * behind it, the way the page stacks its own). states: { id: "built" | "scaffold" | "ruin" }, the places the map shows.
 */
export function drawTowns(plan, states, phase = "day", n = 0, of = 1) {
  const all = [];
  for (const [id, st] of Object.entries(states)) {
    const p = plan.places[id], B = BUILDINGS[id];
    if (p && B) all.push({ x: p.x, y: p.y, s: p.scale, B, st, svg: () => B.draw(st), order: p.y });
  }
  for (const l of plan.landmarks) all.push({ x: l.x, y: l.y, s: l.scale, B: landmarkArt(plan, l.art), svg() { return this.B.svg; }, order: l.under ? -1 : l.y });
  all.sort((a, b) => a.order - b.order);
  const from = Math.round((all.length * n) / of), to = Math.round((all.length * (n + 1)) / of);
  const out = all.slice(from, to).map((o) => {
    const { w, h, anchor } = o.B, x = o.x - w * o.s * anchor[0], y = o.y - h * o.s * anchor[1];
    const own = o.st === "scaffold" || o.st === "ruin" ? ` filter="url(#${o.st})"` : "";
    return `<g transform="translate(${r1(x)} ${r1(y)}) scale(${o.s})"${own}>${o.svg().replace(/^<svg[^>]*>/, "").replace(/<\/svg>\s*$/, "")}</g>`;
  });
  const { width: W, height: H } = plan, lit = phase === "night" || phase === "dusk" ? ".lit{opacity:1}" : "";
  // (the drawings' own rules, everything at rest: a picture doesn't move)
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}"><style>${ART_CSS.replace(/@keyframes[^{]+\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g, "")}*{animation:none!important}${lit}</style><defs>`
    + `<filter id="scaffold" color-interpolation-filters="sRGB"><feColorMatrix type="saturate" values=".55"/><feComponentTransfer><feFuncR type="linear" slope=".85"/><feFuncG type="linear" slope=".85"/><feFuncB type="linear" slope=".85"/></feComponentTransfer></filter>`
    + `<filter id="ruin" color-interpolation-filters="sRGB"><feColorMatrix type="saturate" values=".1"/><feComponentTransfer><feFuncR type="linear" slope=".5"/><feFuncG type="linear" slope=".5"/><feFuncB type="linear" slope=".5"/></feComponentTransfer></filter>`
    + `</defs>${out.join("")}</svg>`;
}
