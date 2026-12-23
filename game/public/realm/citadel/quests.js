// The Sendlands' quests (SPEC.md "Quests"): where each giver stands, which quests a hero may start, how an act moves
// a step on, the words for every step, and the J log, the givers' marks, the dialogue, the lesson cards, the quizzes
// and the chapter cards. The server (POST /act) is the judge of every step; the same matching here lets the page say
// what an act will do before it answers, and lets the tests check the rules. The top half is pure (Node imports it).
//
// A quest's state, as GET / sends it: { step, counts, done, at }. `counts` may be a number (the current step's) or a
// list per step; `at` is when it began (or, for a daily, when it was last done).

import { ANCHORS, ASCENDANT, LAKES, SITE_BY_ID } from './geo.js';
import { ROOM_BY_ID, STATIONS, stationMatches } from './rooms.js';

const DAY = 86400000;
export const utcDay = (ms) => Math.floor(ms / DAY);

/* ---------- where things are ---------- */
/** The anchor id for an NPC name ("The Sage" → garden, "Farming Guild" → tutor_farming, "Vault Keeper" → vault). */
export function anchorOf(name) {
  for (const [id, a] of Object.entries(ANCHORS)) if (a.npc === name && !a.tutor) return id;
  for (const [id, a] of Object.entries(ANCHORS)) if (a.name === name) return id;
  for (const [id, a] of Object.entries(ANCHORS)) if (a.npc === name) return id;
  return null;
}
/** Where a quest's giver stands: { id, x, y, name } (an anchor, a camp or a merchant), or null. */
export function giverSpot(giver) {
  const id = anchorOf(giver);
  if (id) { const a = ANCHORS[id]; return { id, x: a.at[0], y: a.at[1], r: a.r, name: a.npc || a.name }; }
  const s = SITE_BY_ID.get(giver);
  if (s) return { id: s.id, x: s.x, y: s.y, r: 2, name: siteName(s) };
  return null;
}
/** Where a `reach` step points: a site, a lake ('oasis'), or the Ascendant Gate. */
export function reachSpot(site) {
  if (site === 'ascendant') return { x: ASCENDANT.at[0], y: ASCENDANT.at[1], r: ASCENDANT.r, name: ASCENDANT.name };
  const s = SITE_BY_ID.get(site);
  if (s) return { x: s.x, y: s.y, r: 3, name: siteName(s) };
  const l = LAKES.find((k) => k.id === site);
  if (l) return { x: l.cx, y: l.cy, r: Math.max(l.rx, l.ry) + 3, name: l.name || site };
  const a = ANCHORS[site];
  return a ? { x: a.at[0], y: a.at[1], r: a.r + 1.5, name: a.name } : null;
}
const REGION_NAME = {
  citadel: 'the Citadel', meadows: 'Genesis Meadows', lakes: 'Liquidity Lakes', hashrock: 'Hashrock Hills', whisperwood: 'Whisperwood',
  gorge: 'Bridgewater Gorge', spires: 'the Ledger Spires', dunes: 'Mirage Dunes', ruins: 'the Rug Ruins', mire: 'the Fomo Mire',
  peaks: 'Greed Peaks', reef: 'the Abyssal Reef', void: 'the Void Edge',
};
export const regionName = (id) => REGION_NAME[id] || id;
const MERCHANT_NAME = { caravan: 'the Dune Caravan', ferryman: 'the Ferryman', bogtrader: 'the Bog Trader', riftmonger: 'the Riftmonger', reefhand: 'the Reefhand' };
/** A site's words: "the Genesis Meadows shrine", "a camp in Whisperwood". */
export function siteName(s) {
  if (!s) return '';
  if (MERCHANT_NAME[s.id]) return MERCHANT_NAME[s.id];
  if (/-shrine$/.test(s.id)) return s.region === 'citadel' ? "the Sage's Garden" : `the ${regionName(s.region).replace(/^the /, '')} shrine`;
  if (/-camp-/.test(s.id)) return `a camp in ${regionName(s.region)}`;
  if (/-beacon-/.test(s.id)) return `a beacon in ${regionName(s.region)}`;
  if (/-waystone$/.test(s.id)) return `the ${regionName(s.region).replace(/^the /, '')} waystone`;
  return s.id;
}

/* ---------- state ---------- */
/** The count toward a quest state's current step. */
export function countOf(st) {
  if (!st) return 0;
  if (typeof st.counts === 'number') return st.counts;
  if (Array.isArray(st.counts)) return st.counts[st.step] || 0;
  if (st.counts && typeof st.counts === 'object') return st.counts[st.step] || 0;
  return 0;
}
/** The hero level a quest's `level` is held against: the best of their skills. */
/** Someone's name in a sentence: a guild is "the Farming Guild". */
export const inSentence = (name) => (/^(the|a|an) /i.test(name) || !/(^| )(guild|keeper|herald|trader|clerk|warden|provisioner|toolwright|armorer|steward of legends|caravan|workshop)$/i.test(name) ? name : `the ${name}`);
export const heroLevel = (levels) => Math.max(1, ...Object.values(levels || {}).map((l) => l | 0));
/** Is a daily already done this UTC day? */
export const doneToday = (st, now) => !!(st && st.done && st.at && utcDay(st.at) === utcDay(now));
/** Is the quest running (started, not finished)? A daily done on an earlier day may be started again (cantStart). */
export const isActive = (q, st) => !!st && !st.done;
/** Why a hero can't start `q` now (null = they can). */
export function cantStart(q, quests, levels, now) {
  const st = quests && quests[q.key];
  if (st && !st.done) return 'Already on it';
  if (st && st.done && q.kind !== 'daily') return 'Done';
  if (q.kind === 'daily' && doneToday(st, now)) return 'Done today';
  if (heroLevel(levels) < (q.level || 1)) return `Needs level ${q.level}`;
  for (const k of q.after || []) if (!(quests && quests[k] && quests[k].done)) return 'Not yet';
  return null;
}
/** The quests `giver` offers that a hero may start now. */
export const offered = (cat, giver, quests, levels, now) => cat.quests.filter((q) => q.giver === giver && !cantStart(q, quests, levels, now));
/** The quests running whose current step is to talk to `npc`. */
export function waitingOn(cat, npc, quests, now) {
  return cat.quests.filter((q) => { const st = quests && quests[q.key], s = st && q.steps[st.step]; return isActive(q, st, now) && s && s.type === 'talk' && s.npc === npc; });
}
/** A giver's mark: '?' a quest waits on them, '!' they have one to give, '' nothing. */
export function markOf(cat, giver, quests, levels, now) {
  if (waitingOn(cat, giver, quests, now).length) return '?';
  return offered(cat, giver, quests, levels, now).length ? '!' : '';
}

/* ---------- matching an act to a step ---------- */
/**
 * Does event `ev` count toward `step`? ev: { type, npc (name), lesson, monster, noise, skill, tier, site, item, kind,
 * region, n }. The type names are the steps' own (talk, learn, kill, gather, reach, craft, meditate, build, chain,
 * bank, barter, light).
 */
export function stepMatches(step, ev) {
  if (!step || !ev || step.type !== ev.type) return false;
  switch (step.type) {
    case 'talk': return ev.npc === step.npc;
    case 'learn': return ev.lesson === step.lesson;
    case 'kill': return (step.monster === '*' || ev.monster === step.monster) && (!step.noisy || (ev.noise || 0) >= step.noisy);
    case 'gather': return ev.skill === step.skill && (ev.tier || 1) >= (step.tier || 1);
    case 'reach': return ev.site === step.site;
    case 'craft': return ev.item === step.item;
    case 'meditate': return !step.site || ev.site === step.site;
    case 'build': return ev.kind === step.kind;
    case 'chain': return ev.kind === step.kind;
    case 'light': return !step.region || ev.region === step.region;
    case 'work': return stationMatches(step.station, ev);
    default: return true; // bank, barter
  }
}
/** A quest state after `ev`: the step's count grows; a full step moves on; the last one finishes it. Pure. */
export function advance(st, q, ev, now = Date.now()) {
  if (!st || st.done) return st;
  const step = q.steps[st.step];
  if (!stepMatches(step, ev)) return st;
  const n = countOf(st) + (ev.n || 1);
  if (n < step.n) return { ...st, counts: n };
  const next = st.step + 1;
  return next >= q.steps.length ? { ...st, step: next, counts: 0, done: true, at: now } : { ...st, step: next, counts: 0 };
}
/** Every running quest the event moves, as { key: newState } (the page's guess until the server answers). */
export function advanceAll(cat, quests, ev, now = Date.now()) {
  const out = {};
  for (const q of cat.quests) {
    const st = quests && quests[q.key];
    if (!isActive(q, st, now)) continue;
    const nx = advance(st, q, ev, now);
    if (nx !== st) out[q.key] = nx;
  }
  return out;
}

/* ---------- words ---------- */
const plural = (n, one, many) => (n === 1 ? one : many || `${one}s`);
/** One step in words ("Defeat 3 Doubt Slugs", "Learn: The breath"). */
export function stepText(step, cat) {
  const itemName = (k) => (cat.items.find((i) => i.key === k) || { name: k }).name;
  const monName = (k) => (cat.monsters.find((m) => m.key === k) || { name: k }).name;
  const skill = (id) => cat.skills.find((s) => s.id === id) || { name: id, resource: { noun: id } };
  const tier = (t) => (cat.tiers.find((x) => x.tier === t) || { name: `Tier ${t}` }).name;
  switch (step.type) {
    case 'talk': return `Talk to ${inSentence(step.npc)}`;
    case 'learn': { const [sk, n] = step.lesson.split('.'), l = cat.lessons[sk] && cat.lessons[sk][n - 1]; return `Learn: ${l ? l.title : step.lesson}`; }
    case 'kill': return step.monster === '*' ? `Defeat ${step.n} Glitches${step.noisy ? ` where the Noise is past ${step.noisy}` : ''}` : `Defeat ${step.n} ${plural(step.n, monName(step.monster))}`;
    case 'gather': { const s = skill(step.skill), noun = s.resource ? s.resource.noun : s.name; return `Gather ${step.n} ${plural(step.n, noun)}${(step.tier || 1) > 1 ? ` (${tier(step.tier)} or better)` : ''}`; }
    case 'reach': { const r = reachSpot(step.site); return `Reach ${r ? r.name : step.site}`; }
    case 'craft': return `Craft ${step.n > 1 ? `${step.n} ` : ''}${itemName(step.item)}`;
    case 'meditate': { const s = step.site && SITE_BY_ID.get(step.site); return `Meditate${step.n > 1 ? ` ${step.n} times` : ''}${s ? ` at ${siteName(s)}` : ''}`; }
    case 'build': return step.kind === 'water' ? `Water ${step.n} ${plural(step.n, 'crop')} that ${step.n === 1 ? "isn't" : "aren't"} yours` : `Build ${step.n > 1 ? `${step.n} ${step.kind}s` : `a ${step.kind}`}`;
    case 'chain': return `On the practice chain: ${step.kind.replace(/^game\./, '').replace(/\./g, ' ')}`;
    case 'bank': return 'Bank your pack at the Vault';
    case 'barter': return `Make ${step.n > 1 ? `${step.n} fair trades` : 'a fair trade'} at Barter Row`;
    case 'light': return `Light ${step.n > 1 ? `${step.n} beacons` : 'a beacon'}${step.region ? ` in ${regionName(step.region)}` : ''}`;
    case 'work': return workText(step);
    default: return step.type;
  }
}
/** A `work` step in words: the station's verb, where (one room's, or any of a kind's), how many. */
function workText(step) {
  const all = STATIONS.filter((st) => stationMatches(step.station, st)), st = all[0];
  if (!st) return step.station;
  if (step.distinct) return st.kind === 'guild:drill' ? `Run a drill in ${step.n} guilds' workshops` : st.kind === 'barter:haggle' ? `Haggle at ${step.n} stalls on Barter Row` : `${st.verb} at ${step.n} places`;
  const where = all.length > 1 ? (st.kind.startsWith('post:') ? " in a trading post's cellar" : '') : ` · ${(ROOM_BY_ID.get(st.room) || {}).name || ''}`;
  return `${st.verb}${step.n > 1 ? ` (${step.n} times)` : ''}${where}`;
}
/** A quest's rewards in words. */
export function rewardText(q, cat) {
  const r = q.rewards || {}, out = [];
  for (const [s, n] of Object.entries(r.xp || {})) out.push(`${n.toLocaleString('en-US')} ${(cat.skills.find((k) => k.id === s) || { name: s }).name} XP`);
  for (const [k, n] of r.items || []) { const it = cat.items.find((i) => i.key === k); out.push(`${n > 1 ? `${n} × ` : ''}${it ? `${it.emoji} ${it.name}` : k}`); }
  if (r.talent) out.push(`${r.talent} talent point`);
  if (r.points) out.push(`${r.points} quest point${r.points === 1 ? '' : 's'}`);
  if (r.title) out.push(`the title “${r.title}”`);
  return out;
}
/** A lesson by its id ("spirit.1"): { title, text, quiz }. */
export function lessonOf(cat, id) {
  const [sk, n] = String(id).split('.');
  return (cat.lessons[sk] && cat.lessons[sk][(n | 0) - 1]) || null;
}
/** Are all of a quiz's answers right? */
export const quizRight = (lesson, answers) => !!lesson && lesson.quiz.every(([, , right], i) => answers[i] === right);
/** The main quests in order, and the chapter number of one. */
export const chapterOf = (cat, key) => cat.quests.filter((q) => q.kind === 'main').findIndex((q) => q.key === key) + 1;

/* ---------- the J log ---------- */
const KIND_LABEL = { main: 'The Path of the Flame', tutor: 'Guilds', side: 'The regions', chain: 'On the practice chain', daily: 'Daily practices' };
/** The quest log: running quests first (the tracked one on top), then what may be started. */
export function logHTML(S, esc, now = Date.now()) {
  const cat = S.cat, running = cat.quests.filter((q) => isActive(q, S.quests[q.key], now));
  running.sort((a, b) => (b.key === S.tracked) - (a.key === S.tracked));
  const card = (q) => {
    const st = S.quests[q.key];
    const steps = q.steps.map((s, i) => {
      const cls = i < st.step ? 'done' : i === st.step ? 'now' : '';
      const cnt = i === st.step && s.n > 1 ? ` <em>${countOf(st)}/${s.n}</em>` : '';
      const study = i === st.step && s.type === 'learn' ? ` <button type="button" class="cit-mini" data-tip="Study to finish this step" data-study="${q.key}">Study</button>` : '';
      return `<li class="${cls}">${esc(stepText(s, cat))}${cnt}${study}</li>`;
    }).join('');
    return `<article class="cit-quest${q.key === S.tracked ? ' tracked' : ''}"><header><b>${esc(q.name)}</b><small>${esc(KIND_LABEL[q.kind] || q.kind)} · ${esc(regionName(q.region))}</small>
      <button type="button" class="cit-mini" data-tip="Show this quest on your screen" data-track="${q.key}">${q.key === S.tracked ? 'Tracked' : 'Track'}</button></header>
      <ol>${steps}</ol><p class="cit-rew">${rewardText(q, cat).map(esc).join(' · ')}</p></article>`;
  };
  const open = cat.quests.filter((q) => !cantStart(q, S.quests, S.levels, now)).slice(0, 12);
  const doneN = cat.quests.filter((q) => S.quests[q.key] && S.quests[q.key].done && q.kind !== 'daily').length;
  return `${running.length ? running.map(card).join('') : `<p class="cit-note">No quest running. Look for a <b class="cit-bang">!</b> over a head${S.quests.flame && S.quests.flame.done ? '' : ': the Sage by the garden is a good start'}.</p>`}
    ${open.length ? `<h4>Ready to start</h4><ul class="cit-open">${open.map((q) => { const g = giverSpot(q.giver); return `<li><b>${esc(q.name)}</b> <small>from ${esc(g ? g.name : q.giver)}${q.kind === 'daily' ? ' · daily' : ''}</small></li>`; }).join('')}</ul>` : ''}
    <p class="cit-note">${doneN} of ${cat.quests.filter((q) => q.kind !== 'daily').length} quests done.</p>`;
}
/** The tracked quest's line for the HUD: { name, step, count } or null. */
export function trackedLine(S, now = Date.now()) {
  const q = S.cat.quests.find((k) => k.key === S.tracked), st = q && S.quests[q.key];
  if (!q || !isActive(q, st, now)) return null;
  const s = q.steps[st.step];
  return s ? { key: q.key, name: q.name, step: stepText(s, S.cat), count: s.n > 1 ? `${countOf(st)}/${s.n}` : '', target: s } : null;
}
