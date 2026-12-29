// Gets a land's ground painted (ground.js) while the page builds everything else: helper threads (ground-worker.js)
// take the pieces, a few each at a time so a busy page never keeps them waiting. The page paints what they can't: in a
// browser without module workers, when one breaks, or when nothing has come for a while.
//
//   await paintGround(G, from, (i, { rgba, glow }) => …)   every piece, in the order they're done

const AHEAD = 3; // pieces a thread has waiting
const LATE = 5000; // ms without a piece: the page paints too
const threadsHere = () => Math.max(1, Math.min(3, (globalThis.navigator?.hardwareConcurrency || 4) - 2));
const start = () => new Worker(new URL('./ground-worker.js', import.meta.url), { type: 'module', name: 'ground' });

/** G: groundOf(grid). from: what the grid was built from ({ area, plot, caveRows }; null: no threads). done(i, piece). */
export function paintGround(G, from, done, { threads = threadsHere(), make = start, late = LATE, rest = () => new Promise((r) => setTimeout(r, 0)) } = {}) {
  const todo = G.pieces.map((_, i) => i), left = new Set(todo), hands = new Map(); // worker → the pieces it has
  let finish, timer = 0, here = false;
  const all = new Promise((r) => (finish = r));
  const watch = () => { clearTimeout(timer); if (!here) timer = setTimeout(page, late); };
  const got = (i, piece) => {
    if (!left.delete(i)) return; // (the page and a slow thread both painted it)
    done(i, piece);
    if (left.size) return watch();
    clearTimeout(timer);
    for (const w of hands.keys()) w.terminate();
    hands.clear();
    finish();
  };
  const feed = (w) => { const has = hands.get(w); while (has.size < AHEAD && todo.length) { const i = todo.shift(); if (left.has(i)) has.add(i), w.postMessage({ i }); } };
  /** A thread that can't go on: what it had goes to the others, or to the page when it was the last. */
  const drop = (w) => {
    if (!hands.has(w)) return;
    todo.unshift(...hands.get(w));
    hands.delete(w);
    w.terminate();
    if (!hands.size) return void page();
    for (const o of hands.keys()) feed(o);
  };
  async function page() {
    if (here) return;
    here = true;
    while (left.size) {
      const i = todo.find((k) => left.has(k)) ?? left.values().next().value;
      if (todo.includes(i)) todo.splice(todo.indexOf(i), 1);
      got(i, G.paint(i));
      await rest();
    }
  }
  if (from) try {
    for (let k = 0; k < Math.min(threads, G.pieces.length); k++) {
      const w = make();
      hands.set(w, new Set());
      w.onmessage = ({ data: m }) => {
        if (!hands.has(w)) return;
        if (m.error || (m.key && m.key !== G.key)) return drop(w);
        if (m.key) return feed(w);
        hands.get(w).delete(m.i);
        got(m.i, m);
        if (hands.has(w)) feed(w);
      };
      w.onerror = (e) => { e?.preventDefault?.(); drop(w); }; // (an old browser without module workers)
      w.postMessage({ from });
    }
  } catch {} // (no Worker at all)
  if (hands.size) watch(); else page();
  return all;
}
