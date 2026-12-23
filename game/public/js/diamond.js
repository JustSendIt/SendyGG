// Draws the diamond from its loupe: a top-down brilliant cut where every
// registered function selector is one facet, coloured by the district its
// facet belongs to. Rings grow as the diamond gains functions.
const NS = "http://www.w3.org/2000/svg";
const s = (tag, attrs = {}, ...kids) => {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  for (const k of kids) el.append(k);
  return el;
};

/** Colour families per district (hue ranges in HSL). */
const FAMILY = {
  core: [190, 210, 62, 70],
  send: [72, 86, 92, 52],
  kingdoms: [24, 48, 95, 58],
  farms: [96, 160, 72, 50],
  frontier: [300, 340, 90, 70],
  sendlings: [270, 300, 78, 64],
  lab: [270, 330, 80, 66],
  immutable: [45, 52, 100, 82],
  unknown: [0, 0, 0, 55],
};

export function facetColour(group, i, n) {
  const [h0, h1, sat, light] = FAMILY[group] ?? FAMILY.unknown;
  const t = n > 1 ? i / (n - 1) : 0.5;
  return `hsl(${Math.round(h0 + (h1 - h0) * t)} ${sat}% ${light - (i % 2) * 6}%)`;
}

/**
 * @param facets   [{ facet, selectors, group, label }]
 * @param opts.fresh  Set of selectors to flash
 * @param opts.onFacet (info) => void, on click
 * @param opts.center  text for the table (e.g. owner crown)
 */
export function drawDiamond(facets, { fresh = new Set(), onFacet, center = "", sealed = false } = {}) {
  const faces = [];
  const groupCounts = {};
  for (const f of facets) groupCounts[f.group] = (groupCounts[f.group] ?? 0) + 1;
  const groupSeen = {};
  for (const f of facets) {
    const gi = (groupSeen[f.group] = (groupSeen[f.group] ?? -1) + 1);
    const colour = facetColour(f.group, gi, groupCounts[f.group]);
    for (const sel of f.selectors) faces.push({ ...f, selector: sel, colour });
  }

  // rings: ring k holds 8(k+1) faces; enough rings for every face, at least four
  let rings = 4, cap = 0;
  for (let k = 0; ; k++) {
    cap += 8 * (k + 1);
    if (cap >= faces.length && k + 1 >= 4) {
      rings = k + 1;
      break;
    }
  }
  const W = 520, cx = 260, cy = 260, rTable = 54, rMax = 250;
  const thick = (rMax - rTable) / rings;
  const svg = s("svg", { viewBox: `0 0 ${W} ${W}`, role: "img", "aria-label": `Diamond with ${faces.length} functions on ${facets.length} facets` });
  const defs = s("defs");
  defs.append(
    s("radialGradient", { id: "dia-sheen", cx: "40%", cy: "35%", r: "70%" },
      s("stop", { offset: "0%", "stop-color": "#ffffff", "stop-opacity": "0.35" }),
      s("stop", { offset: "55%", "stop-color": "#ffffff", "stop-opacity": "0.04" }),
      s("stop", { offset: "100%", "stop-color": "#000000", "stop-opacity": "0.35" })),
    s("radialGradient", { id: "dia-glow", cx: "50%", cy: "50%", r: "50%" },
      s("stop", { offset: "60%", "stop-color": "#9fe0ff", "stop-opacity": "0.0" }),
      s("stop", { offset: "100%", "stop-color": "#9fe0ff", "stop-opacity": "0.22" })),
  );
  svg.append(defs, s("circle", { cx, cy, r: rMax + 8, fill: "url(#dia-glow)" }));

  const spin = s("g", { class: sealed ? "" : "spin" });
  let idx = 0;
  for (let k = 0; k < rings; k++) {
    const n = 8 * (k + 1);
    const rIn = rTable + k * thick, rOut = rIn + thick;
    const step = (Math.PI * 2) / n, off = (k % 2 ? step / 2 : 0) - Math.PI / 2;
    for (let j = 0; j < n; j++) {
      const a0 = off + j * step, a1 = a0 + step, shear = step * 0.35;
      const p = [
        [rIn, a0], [rOut, a0 + shear], [rOut, a1 + shear], [rIn, a1],
      ].map(([r, a]) => `${(cx + r * Math.cos(a)).toFixed(2)},${(cy + r * Math.sin(a)).toFixed(2)}`).join(" ");
      const face = faces[idx++];
      if (!face) {
        spin.append(s("polygon", { points: p, class: "facet empty" }));
        continue;
      }
      const poly = s("polygon", { points: p, fill: face.colour, class: `facet${fresh.has(face.selector) ? " fresh" : ""}` });
      poly.append(s("title", {}, document.createTextNode(`${face.signature ?? face.selector}\n${face.label} · ${face.selector}`)));
      if (onFacet) poly.addEventListener("click", () => onFacet(face));
      spin.append(poly);
    }
  }
  // the table
  const oct = [];
  for (let i = 0; i < 8; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 4 + Math.PI / 8;
    oct.push(`${(cx + rTable * Math.cos(a)).toFixed(2)},${(cy + rTable * Math.sin(a)).toFixed(2)}`);
  }
  svg.append(spin);
  svg.append(s("polygon", { points: oct.join(" "), fill: sealed ? "#3a3a3a" : "#0a1a24", stroke: "#9fe0ff", "stroke-width": "1.5" }));
  svg.append(s("circle", { cx, cy, r: rMax, fill: "url(#dia-sheen)", "pointer-events": "none" }));
  const lines = String(center).split("\n");
  lines.forEach((line, i) => {
    svg.append(s("text", { x: cx, y: cy + (i - (lines.length - 1) / 2) * 20 + 6, class: "dia-center", "text-anchor": "middle", fill: i === 0 ? "#c6f000" : "#b6beac", "font-family": "Luckiest Guy, Rubik, cursive", "font-size": i === 0 ? 20 : 15, "pointer-events": "none" }, document.createTextNode(line)));
  });
  // drawn small (a phone), the table's words would be under the text floor: they step out (the page says the count in words)
  if (lines.some(Boolean) && typeof ResizeObserver === "function") new ResizeObserver(([e]) => svg.classList.toggle("dia-small", e.contentRect.width < 490)).observe(svg);
  // sparkles
  if (!sealed) {
    for (let i = 0; i < 7; i++) {
      const a = i * 2.4, r = rTable + ((i * 37) % (rMax - rTable));
      const x = cx + r * Math.cos(a), y = cy + r * Math.sin(a);
      const star = s("path", { d: `M${x} ${y - 9}L${x + 2} ${y - 2}L${x + 9} ${y}L${x + 2} ${y + 2}L${x} ${y + 9}L${x - 2} ${y + 2}L${x - 9} ${y}L${x - 2} ${y - 2}Z`, fill: "#ffffff", class: "sparkle", "pointer-events": "none" });
      star.style.animationDelay = `${(i * 0.53) % 3.6}s`;
      svg.append(star);
    }
  }
  return { svg, faceCount: faces.length, capacity: cap };
}
