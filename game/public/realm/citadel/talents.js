// The Sendlands' talent trees (SPEC.md "Skills panel"): every skill has two branches of three ranks. A skill earns
// floor(level / 10) points (rules.talentEvery); a talent costs its rank, and needs the rank below it in its branch.
// A respec costs rules.respecCost from the pack, at the skill's guild. The server (POST /talent, /respec) decides;
// this is the same rule for the panel and the tests. Pure: no page.
//
//   picked(talents, skill)   the Set of talent ids a hero holds in a skill (the GET's talents, any of its shapes)
//   pointsOf(level, every)   points a level gives            spentOf(tree, have)  points spent
//   canPick(tree, have, id, level, every) → null | the reason it can't be picked
//   effects(cat, talents)    every held talent's effect summed: { qualityWindowPct: 15, doublePct: 8, … }

export const pointsOf = (level, every = 10) => Math.floor((level | 0) / every);

/** The talent ids held in `skill`: the GET may send { skill: [ids] }, { skill: { id: rank | true } } or { 'skill.id': 1 }. */
export function picked(talents, skill) {
  const v = talents && talents[skill];
  if (Array.isArray(v)) return new Set(v);
  if (v && typeof v === 'object') return new Set(Object.keys(v).filter((k) => v[k]));
  const out = new Set();
  for (const [k, on] of Object.entries(talents || {})) if (on && k.startsWith(`${skill}.`)) out.add(k.slice(skill.length + 1));
  return out;
}
/** The talent tree of a skill: [{ name, talents: [{ id, rank, cost, effect, desc }] } × 2]. */
export const treeOf = (cat, skill) => ((cat.skills.find((s) => s.id === skill) || {}).talents) || [];
export function spentOf(tree, have) {
  let n = 0;
  for (const b of tree) for (const t of b.talents) if (have.has(t.id)) n += t.cost;
  return n;
}
/** Why talent `id` can't be picked now (null = it can). */
export function canPick(tree, have, id, level, every = 10) {
  for (const b of tree) {
    const i = b.talents.findIndex((t) => t.id === id);
    if (i < 0) continue;
    const t = b.talents[i];
    if (have.has(id)) return 'Already learned';
    if (i > 0 && !have.has(b.talents[i - 1].id)) return `Needs ${b.talents[i - 1].name} first`;
    const left = pointsOf(level, every) - spentOf(tree, have);
    if (left < t.cost) return `Needs ${t.cost} point${t.cost === 1 ? '' : 's'} (${Math.max(0, left)} left)`;
    return null;
  }
  return 'No such talent';
}
/** Every held talent's effect, summed across all skills (numbers add; flags count). */
export function effects(cat, talents) {
  const out = {};
  for (const s of cat.skills) {
    const have = picked(talents, s.id);
    for (const b of s.talents) for (const t of b.talents) if (have.has(t.id)) for (const [k, v] of Object.entries(t.effect)) out[k] = (out[k] || 0) + v;
  }
  return out;
}
/** One skill's held effects (a mini-game's window is its own skill's talents only). */
export function skillEffects(cat, talents, skill) {
  const out = {}, have = picked(talents, skill);
  for (const b of treeOf(cat, skill)) for (const t of b.talents) if (have.has(t.id)) for (const [k, v] of Object.entries(t.effect)) out[k] = (out[k] || 0) + v;
  return out;
}

/* ---------- the tree as a page ---------- */
export function treeHTML(S, skill, esc, atGuild) {
  const cat = S.cat, s = cat.skills.find((k) => k.id === skill), level = (S.levels && S.levels[skill]) || 1;
  const every = (cat.rules && cat.rules.talentEvery) || 10, tree = s.talents, have = picked(S.talents, skill);
  const spent = spentOf(tree, have), total = pointsOf(level, every);
  const cost = ((cat.rules && cat.rules.respecCost) || []).map(([k, n]) => `${n} ${esc((cat.items.find((i) => i.key === k) || { name: k }).name)}`).join(', ');
  const branches = tree.map((b) => `<div class="cit-branch"><h4>${esc(b.name)}</h4>${b.talents.map((t) => {
    const why = canPick(tree, have, t.id, level, every), on = have.has(t.id);
    return `<button type="button" class="cit-talent${on ? ' on' : ''}" data-tip="Spend points to learn this talent" data-talent="${t.id}" ${on || why ? 'aria-disabled="true"' : ''} title="${esc(why || 'Learn it')}">
      <b>${esc(t.name)} <em>rank ${t.rank} · ${t.cost} pt</em></b><small>${esc(t.desc)}</small>${on ? '<i>Learned</i>' : why ? `<i class="no">${esc(why)}</i>` : '<i>Learn</i>'}</button>`;
  }).join('')}</div>`).join('');
  return `<div class="cit-tree-head"><button type="button" class="cit-back" data-tip="Go back to your skills" data-back="skills">&#8592; Skills</button><b>${s.icon} ${esc(s.name)} ${level}</b>
    <span>${total - spent} of ${total} point${total === 1 ? '' : 's'} left</span></div>
    <p class="cit-note">${esc(s.summary || '')}</p><div class="cit-branches">${branches}</div>
    <div class="cit-respec">${atGuild ? `<button type="button" data-tip="Undo your talents and get the points back" data-respec="${skill}" ${spent ? '' : 'disabled'}>Respec (${cost || 'free'})</button>` : `<small>Respec at the ${esc(s.name)} Guild${cost ? ` for ${cost}` : ''}.</small>`}</div>`;
}
