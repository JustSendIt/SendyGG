// Reads a profile the playtest tool saved (a script's prof(name, ms)): where the page's own work went.
//
//   node game/tools/prof.mjs shots/name.cpuprofile [--top 30] [--pictures 240] [--under tick]
//
// By file and by function, each thing's own time, in ms (a picture, with --pictures: how many were drawn meanwhile). --under
// name: only what that function brought about (and all it called), e.g. a frame loop's; the tree under it is told too.
import fs from "node:fs";

const [file] = process.argv.slice(2), arg = (k, d) => (process.argv.includes(`--${k}`) ? process.argv[process.argv.indexOf(`--${k}`) + 1] : d);
const P = JSON.parse(fs.readFileSync(file, "utf8")), TOP = Number(arg("top", 30)), per = Number(arg("pictures", 0)) || 1, under = arg("under");
const node = new Map(P.nodes.map((n) => [n.id, { ...n, self: 0, sum: 0 }]));
for (const n of node.values()) for (const c of n.children ?? []) node.get(c).up = n;
P.samples.forEach((id, i) => (node.get(id).self += (P.timeDeltas[i] ?? 0) / 1000));
const place = (n) => (n.callFrame.url || "(browser)").replace(/^https?:\/\/[^/]+/, "").replace(/\?.*/, "") || "(browser)", name = (n) => n.callFrame.functionName || "(no name)";
const total = (n) => (n.sum = n.self + (n.children ?? []).reduce((s, c) => s + total(node.get(c)), 0));
total(node.get(P.nodes[0].id));
const within = (n) => {
  if (!under) return !["(idle)", "(program)", "(root)"].includes(name(n));
  for (let k = n; k; k = k.up) if (name(k) === under) return true;
  return false;
};
const files = new Map(), fns = new Map();
let all = 0;
for (const n of node.values()) {
  if (!within(n)) continue;
  all += n.self;
  files.set(place(n), (files.get(place(n)) ?? 0) + n.self);
  const k = `${name(n)}  ${place(n)}:${n.callFrame.lineNumber + 1}`;
  fns.set(k, (fns.get(k) ?? 0) + n.self);
}
const list = (m, k = TOP) => [...m].sort((a, b) => b[1] - a[1]).slice(0, k).map(([what, ms]) => `  ${(ms / per).toFixed(3).padStart(8)}  ${((100 * ms) / all).toFixed(1).padStart(5)} %  ${what}`).join("\n");
console.log(`${(all / per).toFixed(2)} ms${per > 1 ? " a picture" : ""}, over ${((P.endTime - P.startTime) / 1e6).toFixed(1)} s\n\nby file\n${list(files, 22)}\n\nby function\n${list(fns)}`);
if (under) {
  // the tree under it: the same function reached the same way counted together
  const tree = (list, depth, floor) => {
    const by = new Map();
    for (const n of list) for (const c of (n.children ?? []).map((id) => node.get(id))) by.set(`${name(c)}  ${place(c)}:${c.callFrame.lineNumber + 1}`, [...(by.get(`${name(c)}  ${place(c)}:${c.callFrame.lineNumber + 1}`) ?? []), c]);
    return [...by].map(([k, ns]) => [k, ns, ns.reduce((s, n) => s + n.sum, 0)]).filter((x) => x[2] / per > floor).sort((a, b) => b[2] - a[2]).flatMap(([k, ns, ms]) => [`  ${(ms / per).toFixed(2).padStart(7)}  ${"· ".repeat(depth)}${k}`, ...(depth < Number(arg("depth", 6)) ? tree(ns, depth + 1, floor) : [])]);
  };
  console.log(`\nthe tree\n${tree([...node.values()].filter((n) => name(n) === under && name(n.up ?? n) !== under), 0, Number(arg("floor", 0.12))).join("\n")}`);
}
