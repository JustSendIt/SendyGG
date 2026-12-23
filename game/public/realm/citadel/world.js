// The Sendlands' world-state client (SPEC.md "World state", "E. World"): what players have changed, as GET / and the
// socket's `world` frames say, drawn through builder C's art hooks; the beacon hold wave; Noise; the radial build
// menu; waystone travel (E at a waystone you've lit, or a tap on another on the map: travelTo); graves and their
// timers; world bosses announced in chat; and the live state the maps show (mapLive, handed to the art's setLive:
// js/meta/land/map-live.js draws it).
//
// A frame is { type: 'world', payload: diff }: keys of the map parts (nodes, beacons, noise, plots, bosses) merge, a
// null value deletes; the list parts (structures, graves) come whole. Times are ms since the epoch (seconds are read
// too: anything under 1e12 is taken as seconds).

import { GATES, GATE_HALF, SITES, SITE_BY_ID, regionAt, isSafe } from './geo.js';
import { regionName } from './quests.js';
import { buildLive, litWaystones } from '../../js/meta/land/map-live.js';
import { mmss as clock } from '../../js/helpers.js';

const MAPS = ['nodes', 'beacons', 'noise', 'plots', 'bosses'], LISTS = ['structures', 'graves'];
export const ms = (v) => (v == null ? 0 : v < 1e12 ? v * 1000 : v);
export const emptyWorld = () => ({ nodes: {}, beacons: {}, noise: {}, structures: [], plots: {}, graves: [], bosses: {} });

/** Merges a diff into a world state (pure): returns { world, changed: { part: [ids] } }. */
export function mergeWorld(world, diff) {
  const w = { ...emptyWorld(), ...world }, changed = {};
  for (const k of MAPS) if (diff && diff[k] && typeof diff[k] === 'object') {
    w[k] = { ...w[k] };
    changed[k] = [];
    for (const [id, v] of Object.entries(diff[k])) { if (v === null) delete w[k][id]; else w[k][id] = v; changed[k].push(id); }
  }
  for (const k of LISTS) if (diff && Array.isArray(diff[k])) { w[k] = diff[k].slice(); changed[k] = diff[k].map((s) => s.id); }
  return { world: w, changed };
}
/** A structure kind's cost from the rules (the bridge's is a template on the site's tier): [[itemKey, n]]. */
export function costOf(rules, kind, tier = 1) {
  const c = rules && rules[kind] && rules[kind].cost;
  if (!c) return [];
  if (Array.isArray(c)) return c;
  try { return JSON.parse(String(c).replace(/\$\{tier\}/g, String(tier)).replace(/`/g, '"')); } catch (e) { return []; }
}
/** Is the pack holding a cost? */
/** The beacon's hold: how far from it you may stray (m), and how far out the wave comes from. */
const WAVE_HOLD = 32, WAVE_SPAWN = 15;
export const affords = (pack, cost) => cost.every(([k, n]) => ((pack && pack[k]) || 0) >= n);

export function createWorld(sys) {
  const { ctx, ui, cat, S } = sys;
  const art = sys.art;
  const call = (fn, ...a) => { try { if (art && typeof art[fn] === 'function') art[fn](...a); } catch (e) { /* the art's trouble never stops the systems */ } };
  let wave = null, waveEl = null;
  const bossName = (region) => { const list = cat.monsters.filter((m) => m.region === region); return (list.sort((a, b) => b.level - a.level)[0] || { name: 'Its boss' }).name; };

  /** Draws every part through the art hooks (once at start, and after a full reload). */
  function drawAll() {
    const now = Date.now(), w = S.world;
    for (const n of SITES.nodes) call('setNode', n.id, ms(w.nodes[n.id]) > now);
    for (const b of SITES.beacons) call('setBeacon', b.id, w.beacons[b.id] ? beaconState(w.beacons[b.id], now) : null);
    for (const s of w.structures) call('addStructure', s);
    for (const [id, p] of Object.entries(w.plots)) call('setPlot', id, p);
    for (const [r, v] of Object.entries(w.noise)) call('setNoise', r, v);
  }
  const beaconState = (b, now) => (ms(b.until) > now ? { ...b, mine: b.account === S.account } : null);
  /** A diff from a socket frame, an act's answer or a GET. */
  function apply(diff) {
    if (!diff || typeof diff !== 'object') return;
    const before = S.world, { world, changed } = mergeWorld(before, diff), now = Date.now();
    S.world = world;
    for (const id of changed.nodes || []) call('setNode', id, ms(world.nodes[id]) > now);
    for (const id of changed.beacons || []) call('setBeacon', id, world.beacons[id] ? beaconState(world.beacons[id], now) : null);
    for (const id of changed.plots || []) call('setPlot', id, world.plots[id] || null);
    for (const id of changed.noise || []) call('setNoise', id, world.noise[id] || 0);
    if (changed.structures) {
      const was = new Map(before.structures.map((s) => [s.id, s])), now2 = new Set(world.structures.map((s) => s.id));
      for (const s of before.structures) if (!now2.has(s.id)) call('removeStructure', s.id);
      for (const s of world.structures) if (!was.has(s.id) || JSON.stringify(was.get(s.id)) !== JSON.stringify(s)) { if (was.has(s.id)) call('removeStructure', s.id); call('addStructure', s); }
    }
    for (const r of changed.bosses || []) {
      const b = world.bosses[r], old = before.bosses[r];
      if (b && b.alive && !(old && old.alive)) {
        const line = `⚠ ${bossName(r)} walks ${regionName(r)}! The Noise there reached 100.`;
        ctx.chatLine('', line, true); ui.toast(`${bossName(r)} walks ${regionName(r)}!`);
        if (ctx.sfx) ctx.sfx('tell', 0.8);
      } else if (old && old.alive && !(b && b.alive)) ctx.chatLine('', `${bossName(r)} has fallen in ${regionName(r)}. The Noise there eases.`, true);
    }
  }
  /** The socket: the realm channel (room `citadel`) carries the server's `world` frames. */
  function listen() {
    const ch = ctx.mp && ctx.mp.channel;
    if (ch && ch.on) ch.on('broadcast', { event: 'world' }, ({ payload }) => apply(payload));
  }

  /* ---------- beacons: light, hold the wave, keep it 24 h ---------- */
  async function light(beacon) {
    if (wave) return ui.toast('Hold the beacon you lit first');
    const r = await sys.act('light', { beacon: beacon.id }, { quiet: true });
    if (!r || r.ok === false) return;
    const secs = (cat.rules.beacon && cat.rules.beacon.waveSecs) || 45;
    wave = { id: beacon.id, region: beacon.region, x: beacon.x, y: beacon.y, until: performance.now() + secs * 1000, kills: 0, spawnAt: 0, secs };
    ui.toast('The beacon flares! Hold it against the wave');
    if (ctx.sfx) ctx.sfx('tell', 0.7);
  }
  function waveSpawn() {
    const list = cat.monsters.filter((m) => m.region === wave.region).sort((a, b) => a.level - b.level).slice(0, 3);
    const m = list[Math.floor(Math.random() * list.length)];
    if (!m) return;
    const a = Math.random() * Math.PI * 2, x = wave.x + Math.cos(a) * WAVE_SPAWN, z = wave.y + Math.sin(a) * WAVE_SPAWN;
    if (isSafe(x, z)) return;
    if (typeof ctx.spawnAt === 'function') return void ctx.spawnAt(m.key, x, z); // builder D's spawn manager
    if (!ctx.MONSTERS || !ctx.MONSTERS[m.key]) return;
    ctx.spawnMonster(m.key);
    const f = ctx.monsters[ctx.monsters.length - 1];
    if (f) { f.x = x; f.z = z; f.vx = f.vz = 0; f.wave = true; }
  }
  async function waveTick(now) {
    if (!wave) { if (waveEl) waveEl.hidden = true; return; }
    if (!waveEl) { waveEl = document.createElement('div'); waveEl.className = 'panel cit-wave'; ui.root.appendChild(waveEl); }
    const left = wave.until - now, need = 3, P = ctx.P;
    waveEl.hidden = false;
    waveEl.innerHTML = `<b>Hold the beacon</b> <span>${clock(left)}</span> <em>Glitches ${Math.min(wave.kills, need)}/${need}</em>`;
    if (Math.hypot(P.x - wave.x, P.z - wave.y) > WAVE_HOLD) { ui.toast('You left the beacon: the wave put it out'); wave = null; return; }
    if (now >= wave.spawnAt) { wave.spawnAt = now + 7000; waveSpawn(); }
    if (left <= 0) {
      const w = wave; wave = null;
      if (w.kills < need) { ui.toast('The wave broke through. Light it again'); return; }
      const r = await sys.act('light', { beacon: w.id, done: true });
      if (r && r.ok !== false) { ui.toast('The beacon is yours for a day'); ui.levelUp('Beacon held!', '#ffcf3a'); }
    }
  }

  /* ---------- the radial build menu ---------- */
  const KINDS = [
    { id: 'campfire', icon: '🔥', label: 'Campfire' }, { id: 'shrine', icon: '🕯️', label: 'Shrine' },
    { id: 'bridge', icon: '🌉', label: 'Bridge' }, { id: 'sign', icon: '🪧', label: 'Sign' }, { id: 'water', icon: '💧', label: 'Water' },
  ];
  const near = (list, x, y, d) => list.filter((s) => Math.hypot(s.x - x, s.y - y) <= d).sort((a, b) => Math.hypot(a.x - x, a.y - y) - Math.hypot(b.x - x, b.y - y))[0] || null;
  /** What each kind would do here: { ok, why, site, cost }. */
  function buildPlan(kind, x, y) {
    const inside = isSafe(x, y), name = (k) => (cat.items.find((i) => i.key === k) || { name: k }).name;
    const costWords = (c) => (c.length ? c.map(([k, n]) => `${n} ${name(k)}`).join(', ') : 'free');
    if (inside && kind !== 'water') return { ok: false, why: 'Not inside the walls', cost: [] };
    let site = null, tier = 1;
    if (kind === 'shrine') { site = near(SITES.shrines, x, y, 3); if (!site) return { ok: false, why: 'Only at a shrine site', cost: costOf(cat.rules, 'shrine') }; }
    if (kind === 'bridge') { site = near(SITES.bridges, x, y, 3.5); if (!site) return { ok: false, why: 'Only at a broken bridge', cost: [] }; tier = site.tier || 1; }
    if (kind === 'water') {
      site = near(SITES.plots.map((p) => ({ ...p, x: p.x + p.w / 2, y: p.y + p.h / 2 })), x, y, 3.5);
      const p = site && S.world.plots[site.id];
      if (!p) return { ok: false, why: 'Only on a planted crop', cost: [] };
      if (p.account === S.account) return { ok: false, why: 'Water a crop that is not yours', cost: [] };
      if ((p.waters || 0) >= 3) return { ok: false, why: 'Watered enough', cost: [] };
    }
    const cost = costOf(cat.rules, kind, tier), ok = affords(S.pack, cost);
    return { ok, why: ok ? '' : `Needs ${costWords(cost)} in your pack`, site, cost, words: costWords(cost) };
  }
  async function buildMenu() {
    const P = ctx.P;
    const opts = KINDS.map((k) => { const p = buildPlan(k.id, P.x, P.z); return { ...k, ok: p.ok, why: p.why, sub: p.ok ? p.words : p.why }; });
    const id = await ui.pickRadial(opts, 'Build');
    if (!id) return;
    const plan = buildPlan(id, P.x, P.z);
    if (!plan.ok) return ui.toast(plan.why);
    const fields = { kind: id };
    if (plan.site) fields.site = plan.site.id;
    if (id === 'sign') {
      const phrases = (cat.rules.sign && cat.rules.sign.phrases) || [];
      const i = await ui.say('A blank sign', 'What should it say? Every sign in the land uses the same honest words.', [...phrases.slice(0, 10), 'Never mind']);
      if (i < 0 || i >= phrases.length) return;
      fields.phrase = phrases[i];
    }
    const r = await sys.act('build', fields);
    if (r && r.ok !== false) ui.toast(id === 'water' ? 'You watered a stranger\'s crop' : `Built a ${id}`);
  }

  /* ---------- waystones ---------- */
  // the server keeps the waystones a hero has lit (GET /: me.waystones, the Citadel's first; a lighting's answer: waystones)
  if (sys.on) sys.on('act', ({ r }) => { if (r && Array.isArray(r.waystones)) S.me = { ...(S.me || {}), waystones: ['citadel-waystone', ...r.waystones.filter((id) => id !== 'citadel-waystone')] }; });
  /** The waystones this hero has lit (the Citadel's is everyone's). */
  function myWaystones() {
    const lit = litWaystones(S);
    return SITES.waystones.filter((w) => lit.has(w.id));
  }
  const wayName = (w) => (w.id === 'citadel-waystone' ? 'The Citadel' : (w.village && (SITE_BY_ID.get(w.village) || {}).name) || regionName(w.region));
  const itemWords = (cost) => cost.map(([k, n]) => `${n} ${(cat.items.find((x) => x.key === k) || { name: k }).name}`).join(', ') || 'free';
  /** What a trip (or a lighting) costs this hero, in words: the rules' cost with its Bridging talents (as the server reckons it). */
  function travelCost() {
    const pct = (sys.fx && (sys.fx() || {}).waystoneCostPct) || 0;
    return itemWords(costOf(cat.rules, 'waystone').map(([k, n]) => [k, Math.max(1, Math.ceil(n * (1 + pct / 100)))]));
  }
  /** The lit waystone you stand at (within the server's reach), or null. */
  const waystoneHere = () => { const P = ctx.P; return myWaystones().find((w) => Math.hypot(w.x - P.x, w.y - P.z) <= 3) || null; };
  /** Travels to a waystone you've lit, from the lit one you stand at (the server's travel: its rules, its cost). */
  async function travelTo(id, from = waystoneHere()) {
    const to = SITES.waystones.find((w) => w.id === id);
    if (!to) return { ok: false, error: 'no such waystone' };
    if (!from) { ui.toast('Stand at a waystone you have lit to travel'); return { ok: false, error: 'not at a waystone' }; }
    if (from.id === to.id) { ui.toast('You are there already'); return { ok: false, error: 'there already' }; }
    const r = await sys.act('travel', { waystone: to.id, from: from.id });
    if (r && r.ok !== false) {
      const at = r.to || r.destination || to, x = Array.isArray(at) ? at[0] : at.x, y = Array.isArray(at) ? at[1] : at.y;
      ctx.tp(x + 1.5, y + 1.5);
      if (ctx.burst) ctx.burst(x + 1.5, 1, y + 1.5, '#7ae0ff', 18);
      ui.toast(`You step out at ${wayName(to)}`);
    }
    return r || { ok: false };
  }
  async function travelFrom(here) {
    const mine = myWaystones().filter((w) => w.id !== here.id);
    if (!myWaystones().some((w) => w.id === here.id)) {
      const i = await ui.say('Waystone', `This waystone is dark to you. Light it (${travelCost()}) and you can travel here from any other you have lit.`, ['Light it', 'Not now']);
      if (i === 0) { const r = await sys.act('build', { kind: 'waystone', site: here.id }); if (r && r.ok !== false) ui.toast('The waystone knows you now'); }
      return;
    }
    if (!mine.length) return ui.toast('Light another waystone to travel between them');
    const names = mine.map(wayName);
    const i = await ui.say('Waystone', `Where to? Each trip costs ${travelCost()}. (Or open the map, M, and tap a lit waystone.)`, [...names, 'Stay']);
    if (i < 0 || i >= mine.length) return;
    await travelTo(mine[i].id, here);
  }
  /** The maps' live state (js/meta/land/map-live.js buildLive): beacons, your waystones, graves, quests, you. */
  function mapLive() {
    const P = ctx.P;
    return buildLive({ S, cat, you: { x: P.x, z: P.z, yaw: ctx.yaw ? ctx.yaw() : null }, graves: graves() });
  }
  call('setLive', { live: mapLive, travel: (id) => travelTo(id), cost: travelCost });

  /* ---------- graves ---------- */
  /** Every grave this page knows of: the hero's own (GET graves) and the world's. */
  function graves() {
    const seen = new Map();
    for (const g of [...(S.graves || []), ...(S.world.graves || [])]) seen.set(g.id, { ...seen.get(g.id), ...g });
    return [...seen.values()].filter((g) => ms(g.until) > Date.now());
  }
  function graveWords(g, now) {
    const mine = g.owner === S.account;
    if (mine) return ms(g.publicAt) > now ? `Your pack · yours for ${clock(ms(g.publicAt) - now)}` : `Your pack · anyone's now · gone in ${clock(ms(g.until) - now)}`;
    const killer = g.killer && g.killer === S.account;
    if (killer || ms(g.publicAt) <= now) return `${g.ownerName || 'A hero'}'s pack · lootable${g.n ? ` · ${g.n} items` : ''}`;
    return `${g.ownerName || 'A hero'}'s pack · lootable in ${clock(ms(g.publicAt) - now)}`;
  }
  const canLoot = (g, now) => g.owner === S.account || g.killer === S.account || ms(g.publicAt) <= now;

  return {
    apply, drawAll, listen, light, buildMenu, buildPlan, myWaystones, travelFrom, travelTo, travelCost, mapLive, graves, graveWords, canLoot,
    wave: () => wave,
    noiseAt: (region) => (S.world.noise && S.world.noise[region]) || 0,
    /** A kill counts for the hold wave if it fell in the beacon's region. */
    onKill(x, z) { if (wave && regionAt(x, z) === wave.region) wave.kills++; },
    /** Each frame: the wave, and the tags over beacons and graves near the hero. */
    update(dt, now) {
      waveTick(now);
      const P = ctx.P, t = Date.now();
      for (const b of SITES.beacons) {
        if (Math.abs(b.x - P.x) > 80 || Math.abs(b.y - P.z) > 80) continue;
        const st = S.world.beacons[b.id], live = st && ms(st.until) > t;
        ui.tag(`b:${b.id}`, live ? `\u{1F525} ${ui.esc(st.name || 'A hero')}<small>holds this beacon</small>` : 'Beacon<small>unlit</small>', b.x, 9.2, b.y, 'beacon'); // (over its tower: twice the first land's)
      }
      for (const g of graves()) {
        if (Math.abs(g.x - P.x) > 40 || Math.abs(g.y - P.z) > 40) continue;
        ui.tag(`g:${g.id}`, ui.esc(graveWords(g, t)), g.x + 0.5, 1.8, g.y + 0.5, `grave${g.owner === S.account ? ' mine' : ''}`);
      }
      for (const s of S.world.structures) {
        if (s.kind !== 'sign' || Math.abs(s.x - P.x) > 22 || Math.abs(s.y - P.z) > 22) continue;
        ui.tag(`s:${s.id}`, `${ui.esc(s.phrase || '')}<small>${ui.esc(s.name || '')}</small>`, s.x + 0.5, 2.2, s.y + 0.5, 'sign');
      }
    },
    gateNear: (x, y) => GATES.find((g) => Math.hypot(g.at[0] - x, g.at[1] - y) < GATE_HALF + 4) || null,
    site: (id) => SITE_BY_ID.get(id),
  };
}
