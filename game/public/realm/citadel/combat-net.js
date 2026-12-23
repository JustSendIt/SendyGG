// The three server calls combat makes (SPEC.md "B. Server", POST /api/rh/meta/citadel/act): die, kill and loot.
// One small module on purpose: builder E's net.js can take them over with useNet({ die, kill, loot }), and every
// caller goes through NET, so nothing else changes. Guests (no Send ID) earn nothing, so they post nothing.
import { round1 as tile } from "../../js/helpers.js";

const API = '/api/rh/meta/citadel';
const netQ = () => {
  try { return sessionStorage.getItem('send.net.tab') === 'testnet' ? '?net=testnet' : ''; } catch (e) { return ''; }
};
async function act(body) {
  const res = await fetch(`${API}/act${netQ()}`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), credentials: 'same-origin',
  });
  const j = await res.json().catch(() => ({}));
  if (!res.ok || j.ok === false) throw Object.assign(new Error(j.error || `The server said ${res.status}`), { status: res.status, body: j });
  return j;
}
export const NET = {
  act,
  /** At 0 HP outside the walls: the pack becomes a grave at (x, y). `by`: the hero who downed you, on the rim. */
  die: (x, y, by) => act({ act: 'die', x: tile(x), y: tile(y), ...(by ? { by } : {}) }),
  /** A kill: the monster's catalogue key, where it fell, and the damage mix that splits its XP. */
  kill: (monster, x, y, dmg) => act({ act: 'kill', monster, x: tile(x), y: tile(y),
    dmg: { melee: Math.round(dmg?.melee || 0), magic: Math.round(dmg?.magic || 0), blocked: Math.round(dmg?.blocked || 0) } }),
  /** A monster hit you: your Sendling's pet goes for it. The server's answer: { pet: { dmg } } or { pet: { why } }. */
  pet: (monster, x, y) => act({ act: 'pet', monster, x: tile(x), y: tile(y) }),
  /** Take a grave's pack (yours, an old one, or one you downed on the rim). */
  loot: (grave) => act({ act: 'loot', grave }),
};
/** Swap in another implementation (builder E's net.js), keeping whatever it doesn't give. */
export function useNet(impl) { Object.assign(NET, impl); return NET; }
