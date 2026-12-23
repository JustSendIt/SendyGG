// The Hall of Legends (SPEC.md "The Hall of Legends"): the board at its anchor (and in the Menu), from GET /legends:
// the top 50 by the trial's best run (the gauntlet under the hall, gate to bell, as the server timed it: fastest
// first), by total level, by quest points and by vault worth in Sparks. The server caches it for 60 s.

import * as net from './net.js';

// [tab, label, the answer's names for it, how a value reads]
const BOARDS = [['trial', 'Trial time', ['trial'], 'time'], ['level', 'Total level', ['level', 'total', 'levels']], ['quests', 'Quest points', ['points', 'quests']], ['worth', 'Vault worth ✦', ['worth', 'sparks', 'value']]];
/** One board's rows from the answer, whichever of its names the server used: [{ name, account, value }]. */
export function boardRows(data, names) {
  const list = names.map((k) => data && data[k]).find(Array.isArray) || [];
  return list.slice(0, 50).map((r) => ({ name: r.name || `Send ID ${r.account}`, account: r.account, value: r.value ?? r.total ?? r.level ?? r.points ?? r.worth ?? 0 }));
}
/** A trial time (ms) as the board reads it: "34.52 s". */
export const trialTime = (ms) => `${(Number(ms) / 1000).toFixed(2)} s`;

export function createLegends(sys) {
  const { ui, S } = sys, esc = ui.esc;
  let tab = 'trial', data = null, err = '';
  const html = () => {
    const tabs = `<div class="cit-tabs">${BOARDS.map(([k, l]) => `<button type="button" data-tip="Show the ${esc(l)} board" data-tab="${k}" class="${tab === k ? 'on' : ''}">${l}</button>`).join('')}</div>`;
    if (!data) return `${tabs}<p class="cit-empty">${err ? `The Steward can't read the board just now (${esc(err)}).` : 'The Steward unrolls the scroll…'}</p>`;
    const [, label, names, how] = BOARDS.find(([k]) => k === tab), rows = boardRows(data, names), show = (v) => (how === 'time' ? trialTime(v) : Number(v).toLocaleString('en-US'));
    const note = tab === 'trial'
      ? `The Steward of Legends: "Run the trial under this hall: through the gate, past the sweepers, the pendulums and the pillars, to the champion's bell. I time every run myself; your fastest is the one written here."${S.trial ? ` Your best: ${trialTime(S.trial)}.` : ''}`
      : 'The Steward of Legends: "Every name here earned it by playing. Nothing on this wall was bought."';
    return `${tabs}<p class="cit-note">${esc(note)}</p>
      <table class="cit-board"><thead><tr><th>#</th><th>Hero</th><th>${label}</th></tr></thead><tbody>${rows.length ? rows.map((r, i) => `<tr class="${r.account === S.account ? 'me' : ''}"><td>${i + 1}</td><td>${esc(r.name)}</td><td>${show(r.value)}</td></tr>`).join('') : `<tr><td></td><td colspan="2">${tab === 'trial' ? 'Nobody has rung the bell yet. Yours could be the first time.' : 'No legends yet. Yours could be the first name.'}</td></tr>`}</tbody></table>`;
  };
  async function open() {
    ui.openSheet({ id: 'legends', title: '🏆 The Hall of Legends', html: html(), wide: true, onClick: (e) => { const b = e.target.closest('[data-tab]'); if (b) { tab = b.dataset.tab; ui.sheetBody().innerHTML = html(); } } });
    try { data = await net.legends(); err = ''; } catch (e) { data = null; err = e.message; }
    if (ui.sheetOpen('legends')) ui.sheetBody().innerHTML = html();
  }
  return { open };
}
