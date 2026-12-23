// The Sendlands' skills (SPEC.md "Skills panel"): the XP and level maths, what each level unlocks, and the K panel.
// The maths is pure (Node imports it for the tests); the panel only touches the page when it is drawn.
//
//   levelOf(xp, table)   the highest L with table[L] <= xp (catalogue xp[]; xp[99] = 13,034,431)
//   tierLevel(t)         the level tier t needs: 1 for tier 1, else (t - 1) × 10
//   progress(xp, table)  { level, into, span, pct } toward the next level
//   nextUnlock(skill, L) what the next tier level brings ("Lv 30: Plasma tier")
//   levelUps(before, after) every skill whose level went up, with the unlock it reached

export const MAX_LEVEL = 99;
export const tierLevel = (t) => (t === 1 ? 1 : (t - 1) * 10);

/** The level `xp` total XP reaches on `table` (table[L] is the total XP to reach level L). */
export function levelOf(xp, table) {
  let lo = 1, hi = Math.min(MAX_LEVEL, table.length - 1);
  if (!(xp > 0)) return 1;
  while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (table[mid] <= xp) lo = mid; else hi = mid - 1; }
  return lo;
}
/** Where `xp` stands within its level: XP into it, the level's span, and the share done (1 at 99). */
export function progress(xp, table) {
  const level = levelOf(xp, table);
  if (level >= MAX_LEVEL) return { level, into: 0, span: 0, pct: 1 };
  const into = Math.max(0, xp - table[level]), span = table[level + 1] - table[level];
  return { level, into, span, pct: span ? Math.min(1, into / span) : 1 };
}
/** The total of every skill's level (13 to 1,287). */
export const totalLevel = (levels) => Object.values(levels || {}).reduce((n, l) => n + (l | 0), 0);

/** What a skill's next tier level brings (null past 90): { level, tier, text }. Talent points come every 10. */
export function nextUnlock(skill, level, cat) {
  const next = [1, 10, 20, 30, 40, 50, 60, 70, 80, 90].find((l) => l > level);
  if (!next) return null;
  const tier = (cat.tiers || []).find((t) => t.level === next) || { tier: next / 10 + 1, name: `Tier ${next / 10 + 1}` };
  return { level: next, tier: tier.tier, text: `Lv ${next}: ${tier.name} ${unlockNoun(skill)}${next >= 10 ? ' and a talent point' : ''}` };
}
function unlockNoun(skill) {
  if (!skill) return 'tier';
  if (skill.kind === 'combat') return skill.id === 'vitality' ? 'rations and tonics' : 'gear';
  if (skill.id === 'forging') return 'recipes';
  return skill.resource ? `${skill.resource.noun.toLowerCase()}s` : 'tier';
}
/** Every skill whose level rose from `before` to `after` ({skill: level}), with the tier that level opened. */
export function levelUps(before, after, cat) {
  const out = [];
  for (const [id, L] of Object.entries(after || {})) {
    const was = (before && before[id]) || 1;
    if (L > was) {
      const tier = [...(cat.tiers || [])].reverse().find((t) => t.level <= L && t.level > was);
      out.push({ skill: id, level: L, was, tier: tier || null });
    }
  }
  return out;
}
/** The line a level-up says: "Hashing 30! Plasma tier unlocked". */
export function levelUpLine(up, cat) {
  const s = (cat.skills || []).find((k) => k.id === up.skill);
  const name = s ? s.name : up.skill;
  return up.tier && up.tier.level > 1 ? `${name} ${up.level}! ${up.tier.name} tier unlocked` : `${name} ${up.level}!`;
}
/** Levels from an XP map (for a page that only has XP). */
export function levelsFrom(xp, table, ids) {
  const out = {};
  for (const id of ids) out[id] = levelOf((xp && xp[id]) || 0, table);
  return out;
}

/* ---------- the K panel ---------- */
/** The skills grid: icon, level, XP bar and next unlock for each of the 13, the total level and quest points. */
export function skillsHTML(S, esc) {
  const cat = S.cat, rows = cat.skills.map((s) => {
    const xp = (S.xp && S.xp[s.id]) || 0, p = progress(xp, cat.xp), nu = nextUnlock(s, p.level, cat);
    return `<button class="cit-skill" type="button" data-tip="Open the ${esc(s.name)} talent tree" data-skill="${s.id}" aria-label="${esc(s.name)} level ${p.level}">
      <span class="ico">${s.icon}</span><span class="nm"><b>${esc(s.name)}</b><small>${nu ? esc(nu.text) : 'Mastered'}</small></span>
      <span class="lv">${p.level}</span><i class="bar"><i style="width:${Math.round(p.pct * 100)}%"></i></i></button>`;
  }).join('');
  const qp = Object.entries(S.quests || {}).filter(([, q]) => q.done).reduce((n, [k]) => n + ((cat.quests.find((q) => q.key === k) || { rewards: {} }).rewards.points || 0), 0);
  return `<div class="cit-sum"><span>Total level <b>${totalLevel(S.levels)}</b></span><span>Quest points <b>${S.points ?? qp}</b></span></div><div class="cit-skills">${rows}</div>`;
}
