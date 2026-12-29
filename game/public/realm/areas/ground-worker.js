// Paints a land's ground off the page's thread (ground-paint.js starts it as a module worker). In: { from: { area,
// plot, caveRows } } first (the same land, built here again from its data), then { i } for each piece. Out: { key }
// (the layout this one paints), { i, rgba, glow } a piece (its dots handed over, not copied), { error }.
import { realmAreas } from './data.js';
import { areaGrid } from './grid.js';
import { groundOf } from './ground.js';

let G = null;
self.onmessage = ({ data: m }) => {
  try {
    if (m.from) {
      G = groundOf(areaGrid(realmAreas({ plot: m.from.plot }), m.from.area, { caveRows: m.from.caveRows }));
      return void self.postMessage({ key: G.key });
    }
    const { rgba, glow } = G.paint(m.i);
    self.postMessage({ i: m.i, rgba, glow }, glow ? [rgba.buffer, glow.buffer] : [rgba.buffer]);
  } catch (e) {
    self.postMessage({ error: String(e?.message ?? e) });
  }
};
