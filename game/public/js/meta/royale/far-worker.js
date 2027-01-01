// A building's (or a car's) copies for afar, made off the page's thread (far.js starts it as a module worker). In: { id,
// cells, geo: { position, normal, color, finish, index } }; out: { id, out: [a copy for each of the cells, its arrays handed
// over] }.
import { fewer } from "./far.js";

self.onmessage = ({ data: { id, cells, geo } }) => {
  const out = cells.map((cell) => fewer(geo, cell));
  self.postMessage({ id, out }, out.flatMap((c) => Object.values(c).filter(Boolean).map((a) => a.buffer)));
};
