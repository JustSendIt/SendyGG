// The Sendlands' path (UNIVERSE.md §12 "Always one next step"): from a hero's state, the one thing to do now, and where
// it is. Whatever they've done or not done there is always a goal, in a few plain words, with a place to go to, so
// nobody stands in the land wondering. Pure: the page's guide (js/meta/land/guide.js) draws it, the tests walk it.
//
//   goalOf(S, P, now, foes)  → { key, kind, chapter, title, sub, count, spot, near, act }
//     kind   'start' (go and ask someone for it), 'step' (the quest you're on), 'level' (grow a little first), 'daily',
//            'done' (nothing left today)
//     title  what to do, in a few words ("Defeat Doubt Slugs"); sub: the quest it's for, or why
//     count  [done, of] or null
//     spot   { x, y, r, name } where; near: you're there already (then the guide points at the thing itself)
//     foe    the kind of foe it's about, or null (monsters.js brings more of them round you)
//     act    what a tap on Go does besides pointing: 'study' (open the lesson), or null

import { ANCHORS, GATES, LEVELS, SITES, insideWall } from './geo.js';
import { LESSON_AT, ROOM_BY_ID, STATIONS, STATION_BY_ID, WORK_AFTER_MS, stationMatches } from './rooms.js';
import { cantStart, countOf, giverSpot, heroLevel, inSentence, isActive, reachSpot, regionName, siteName } from './quests.js';

const far = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const nearest = (P, list) => { let best = null, d = Infinity; for (const s of list) { const k = far(P, s); if (k < d) (d = k), (best = s); } return best; };
const RUN = 8.8; // m/s (js/meta/player.js)
const ms = (v) => (v < 1e12 ? v * 1000 : v); // (as world.js's: a time in seconds or milliseconds)
/** The gathering spot you'd be picking at first: the walk there, or the wait if it's been used up (`spent`: { id: until }). */
const soonest = (P, list, spent, now) => {
  let best = null, s = Infinity;
  for (const n of list) { const k = Math.max(far(P, n) / RUN, spent && spent[n.id] ? (ms(spent[n.id]) - now) / 1000 : 0); if (k < s) (s = k), (best = n); }
  return best;
};
const anchor = (id, name = null) => { const a = ANCHORS[id]; return a && { x: a.at[0], y: a.at[1], r: a.r + 1.5, name: name || a.name }; };
const plural = (n, word) => (n === 1 || /s$/.test(word) ? word : `${word}s`);

/** Where a region's work begins for one coming from the Citadel: its site of `kind` nearest them (never deep inside it). */
function into(region, P, kind = 'camps') {
  const list = SITES[kind].filter((s) => s.region === region);
  const s = nearest(P, list.length ? list : SITES.shrines.filter((k) => k.region === region));
  return s && { x: s.x, y: s.y, r: 60, name: regionName(region) };
}
/** The place a workshop's or a building's station is used from: its door in the street. */
function station(id) {
  const st = STATION_BY_ID.get(id), room = st && ROOM_BY_ID.get(st.room);
  if (!st) return null;
  return room && !room.open ? { x: room.door[0], y: room.door[1], r: 3, name: room.name, room: room.id, in: { x: st.x, y: st.y, r: st.r, name: st.name } } : { x: st.x, y: st.y, r: st.r + 1, name: st.name };
}

/** The station to work now for `id`: itself, or what has to be done before it (the hedge before the breathing stones),
 *  unless `did` ({ id, at }: the last station worked) has just done that. */
export function firstOf(id, did = null, now = Date.now()) {
  const last = did && now - did.at < WORK_AFTER_MS - 10_000 ? STATION_BY_ID.get(did.id) : null;
  let st = STATION_BY_ID.get(id);
  for (let k = 0; st && st.after && k < 6; k++) {
    const kinds = st.after.split('|');
    if (last && last.room === st.room && kinds.includes(last.kind)) break;
    const before = STATIONS.find((s) => s.room === st.room && s.kind === kinds[0]);
    if (!before || before === st) break;
    st = before;
  }
  return st || null;
}
/** A station's step: its own words, at the place it's worked. */
const workAt = (id, did, now) => { const st = firstOf(id, did, now); return { title: st ? st.verb : 'Lend a hand', spot: st && station(st.id) }; };

/**
 * One step of a quest as { title, spot, act }: plain words, and where to go for it from `P`. `foes` is what stands near
 * you now ([{ key, x, y }]): with one of the right kind in sight the spot is that one. `spent`: the gathering spots used
 * up and when each is back (the world's `nodes`), so you're sent on to a fresh one.
 */
export function stepGoal(step, q, P, cat, foes = [], did = null, now = Date.now(), spent = null) {
  const monster = (k) => cat.monsters.find((m) => m.key === k), skill = (id) => cat.skills.find((s) => s.id === id);
  switch (step.type) {
    case 'talk': { const g = giverSpot(step.npc); return { title: `Talk to ${inSentence(g ? g.name : step.npc)}`, spot: g }; }
    case 'learn': {
      const [sk] = step.lesson.split('.');
      return { ...workAt(LESSON_AT[sk], did, now), act: 'study' }; // (learned by doing: what the hands do next)
    }
    case 'kill': {
      const m = monster(step.monster), seen = nearest(P, foes.filter((f) => step.monster === '*' || f.key === step.monster));
      const region = m ? m.region : q.region;
      return { title: `Defeat ${m ? plural(step.n, m.name) : 'Glitches'}`, spot: seen ? { x: seen.x, y: seen.y, r: 3, name: m ? m.name : 'A Glitch' } : into(region === 'citadel' ? 'meadows' : region, P), foe: m ? step.monster : null };
    }
    case 'gather': {
      const s = skill(step.skill), all = SITES.nodes.filter((k) => k.skill === step.skill && k.tier === (step.tier || 1)), here = all.filter((k) => k.region === q.region), n = soonest(P, here.length ? here : all, spent, now);
      return { title: `Gather ${s && s.resource ? plural(step.n, s.resource.noun) : step.skill}`, spot: n && { x: n.x, y: n.y, r: 3, name: s && s.resource ? s.resource.noun : step.skill, node: n.id } };
    }
    case 'reach': { const r = reachSpot(step.site); return { title: `Reach ${r ? r.name : step.site}`, spot: r }; }
    case 'craft': { const it = cat.items.find((i) => i.key === step.item); return { title: `Craft ${it ? it.name : step.item}`, spot: anchor(it && /^ration|^tonic/.test(it.key) ? 'tavern' : 'forge') }; }
    case 'meditate': {
      const s = step.site ? SITES.shrines.find((k) => k.id === step.site) : nearest(P, SITES.shrines);
      return { title: 'Meditate', spot: s && { x: s.x, y: s.y, r: 4, name: siteName(s) } };
    }
    case 'build': return { title: step.kind === 'water' ? 'Water other heroes’ crops' : `Build a ${step.kind}`, spot: step.kind === 'bridge' ? nearSite(P, 'bridges', q.region, 'a broken span') : step.kind === 'water' ? nearSite(P, 'plots', null, 'the garden plots') : outside(P) };
    case 'light': return { title: 'Light a beacon', spot: nearSite(P, 'beacons', step.region || null, `a beacon${step.region ? ` in ${regionName(step.region)}` : ''}`) };
    case 'bank': return { title: 'Bank your pack', spot: anchor('vault') };
    case 'barter': return { title: 'Make a fair trade', spot: anchor('provisioner', 'Barter Row') };
    case 'work': { const st = nearest(P, STATIONS.filter((k) => stationMatches(step.station, k))); return workAt(st && st.id, did, now); }
    default: return { title: q.name, spot: giverSpot(q.giver) };
  }
}
function nearSite(P, kind, region, name) {
  const s = nearest(P, SITES[kind].filter((k) => !region || k.region === region)) || nearest(P, SITES[kind]);
  return s && { x: s.x, y: s.y, r: 5, name };
}
const outside = (P) => { const g = nearest(P, GATES.map((k) => ({ x: k.at[0], y: k.at[1], name: k.id }))); return { x: g.x, y: g.y, r: 8, name: `the ${g.name} gate` }; };

/** The one thing to do now (see the head of this file). */
export function goalOf(S, P, now = Date.now(), foes = []) {
  const cat = S.cat, mains = cat.quests.filter((q) => q.kind === 'main'), chapter = (q) => mains.indexOf(q) + 1;
  const out = (g) => ({ count: null, act: null, foe: null, chapter: null, of: mains.length, ...g, near: !!g.spot && far(P, g.spot) <= g.spot.r });
  // 1. the quest you're on: the one you track, else the Path's, else any
  const running = cat.quests.filter((q) => isActive(q, S.quests[q.key]));
  const on = running.find((q) => q.key === S.tracked) || running.find((q) => q.kind === 'main') || running[0];
  if (on) {
    const st = S.quests[on.key], step = on.steps[Math.min(st.step, on.steps.length - 1)], g = stepGoal(step, on, P, cat, foes, S.did, now, S.world && S.world.nodes);
    return out({ key: on.key, kind: 'step', chapter: on.kind === 'main' ? chapter(on) : null, sub: on.name, count: step.n > 1 ? [countOf(st), step.n] : null, ...g });
  }
  const ask = (q, kind, sub) => { const g = giverSpot(q.giver); return out({ key: q.key, kind, chapter: q.kind === 'main' ? chapter(q) : null, title: `Talk to ${inSentence(g ? g.name : q.giver)}`, sub: sub || q.name, spot: g }); };
  // 2. the Path's next chapter
  const next = mains.find((q) => !(S.quests[q.key] && S.quests[q.key].done));
  if (next && !cantStart(next, S.quests, S.levels, now)) return ask(next, 'start');
  // 3. not strong enough for it yet: whatever is nearest that a hero may start, a guild's first lesson before anything
  const open = cat.quests.filter((q) => !cantStart(q, S.quests, S.levels, now) && giverSpot(q.giver)), L = heroLevel(S.levels);
  const rank = { tutor: 0, side: 1, chain: 3, daily: 2 };
  open.sort((a, b) => rank[a.kind] - rank[b.kind] || far(P, giverSpot(a.giver)) - far(P, giverSpot(b.giver)));
  const grow = open.find((q) => q.kind !== 'chain');
  if (grow) return ask(grow, next ? 'level' : 'daily', next ? `Grow to level ${next.level} for “${next.name}” (you're ${L})` : grow.name);
  // 4. nothing to start: the wildest region they're ready for
  if (next) {
    const [r] = Object.entries(LEVELS).filter(([id, [lo]]) => id !== 'citadel' && lo <= L).sort((a, b) => b[1][0] - a[1][0])[0] || ['meadows'];
    return out({ key: next.key, kind: 'level', title: `Fight and gather in ${regionName(r)}`, sub: `“${next.name}” opens at level ${next.level} (you're ${L})`, spot: into(r, P) });
  }
  return out({ key: null, kind: 'done', title: 'The Path is walked', sub: 'New daily practices at midnight UTC', spot: null });
}

/**
 * The next point to walk to for `spot` from P: the gate between you when one of you is inside the walls and the other
 * isn't, the building's door from the street and the thing itself once you're in its room (`here`: the room you're in,
 * or null), else the spot. → { x, y, name, last } (last: it's the goal itself)
 */
export function wayTo(P, spot, here = null) {
  if (!spot) return null;
  if (here) return spot.room === here && spot.in ? { ...spot.in, last: true } : { out: true, name: 'the way out', last: false };
  const a = insideWall(P.x, P.y) > 0, b = insideWall(spot.x, spot.y) > 0;
  if (a !== b) {
    const g = nearest(P, GATES.map((k) => ({ x: k.at[0], y: k.at[1], name: `the ${k.id} gate`, more: Math.hypot(k.at[0] - spot.x, k.at[1] - spot.y) })).sort((m, n) => far(P, m) + m.more - far(P, n) - n.more).slice(0, 1));
    if (far(P, g) > 7) return { x: g.x, y: g.y, name: g.name, last: false };
  }
  return { x: spot.x, y: spot.y, name: spot.name, last: true };
}

/** What a level reached gives, and what the next one will: { now, next: { level, text, pct } } for the level-up card. */
export function rewardsAt(skillId, level, cat, every = 10) {
  const skill = cat.skills.find((s) => s.id === skillId), tier = [...cat.tiers].reverse().find((t) => t.level <= level), was = [...cat.tiers].reverse().find((t) => t.level <= level - 1);
  const got = [];
  if (tier && tier !== was) got.push(`${tier.name} ${skill && skill.kind === 'combat' ? 'gear' : 'tier'} unlocked`);
  if (level % every === 0) got.push('1 talent point');
  const at = Math.floor(level / every) * every + every, nt = cat.tiers.find((t) => t.level === at);
  return { now: got, next: at <= 99 && nt ? { level: at, text: `${nt.name} ${skill && skill.kind === 'combat' ? 'gear' : 'tier'} and a talent point`, pct: (level % every) / every } : null };
}
