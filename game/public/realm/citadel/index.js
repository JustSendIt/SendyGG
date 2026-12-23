// The Sendlands' systems (SPEC.md "E. Systems and UI"), started by world3d/main.js on the land's page with ctx.
// start(ctx) loads the catalogue and the hero's land state (GET /api/rh/meta/citadel), mounts the panels and the HUD
// rows, listens for the socket's world frames, and returns what main.js and builder D call:
//
//   update(dt, now)       every frame: the HUD rows, givers' marks, tags, the mini-game, the hold wave, the aura, saves
//   onKill(m)             a monster died: posts `kill` (catalogue key from m.citadel || m.key || m.type; m.dmg =
//                         { melee, magic, blocked } if D tracked it, else all melee) and counts for a beacon's wave
//   action()              what E (the Use button) does here, for main.js currentAction(): { text, btn, run }
//   act(name, fields)     the Proof of Play door (POST /act), its answer applied (XP, levels, items, pack, quests,
//                         world): D's death.js posts `die` and `loot` through it
//   levels(), xp(), fx()  skill levels, XP, and every held talent's effect summed ({ parryMs: 40, critPct: 5, … })
//   worn(), gearStats()   worn citadel gear (held, within the level gate) and its stats sum, for D's hero stats
//   wornLook()            { slot: realm item id } the worn gear is drawn as (sendy3d PIECE), for whoever dresses the hero
//   region(), noise(r)    where the hero is, and a region's Noise
//   open(panel)           'skills' | 'quests' | 'vault' | 'legends' | 'menu' | 'build' | 'bag' | 'practice'
//   job(), stationNote(st) the job a building's sheet prepared (done by hand at its stations: rooms.js JOBS), and what
//                         a room's station means for it now (js/meta/land/rooms-3d.js adds it to the Use button's words)
//
// A building is used by hand (rooms-3d.js): its sheet (the Vault, the Forge's bench, the Tavern's dishes, the
// Exchange) only prepares a job, which the server does on the job's last station; a tutor's lesson is read here and
// learned at its drill (rooms.js LESSON_AT); a stall's haggle opens its barter sheet with the change it won.
//
// Keys on the land: K skills, J quests, G build, B bag (the pack and Vault on top), E use. Swing stays on a click (or
// '), cast on a right-click. Gamepad: Select opens the menu; in a panel the d-pad moves, A picks, B closes.
//
// In the Universe's land mode the land's people are the Universe's NPCs (js/meta/social/npcs.js gives ctx.npcs:
// forSpot, line, chat, mark): E on one is still this page's talk (quests, shop, lessons, the server's `talk` steps),
// its dialogues speak in the NPC's name and offer "💬 Chat" (the NPC brain's dialogue box), and its giver's mark rides
// on the NPC's nameplate.

import * as geo from './geo.js';
import * as net from './net.js';
import * as Q from './quests.js';
import { loopChanged, setLoop } from '../../js/engine/questline.js';
import { celebrate } from '../../js/engine/celebrate.js';
import { firstOf, goalOf } from './path.js';
import { JOBS, LESSON_AT, ROOM_BY_ID, SERVED, STATION_BY_ID, atAnchor, roomAt } from './rooms.js';
import { levelUps, levelUpLine, levelsFrom, nextUnlock, progress, skillsHTML, tierLevel } from './skills.js';
import { canPick, effects, picked, skillEffects, treeHTML } from './talents.js';
import { createGames } from './gather.js';
import { createUI, esc } from './ui.js';
import { createWorld, emptyWorld, ms } from './world.js';
import { createVault } from './vault.js';
import { createLegends, trialTime } from './legends.js';
import { createSpirit } from './spirit.js';

const { ANCHORS, SITES, LEVELS, isSafe, isPvp, regionAt, nearAnchor } = geo;
const SKILL_GAME = { hashing: 'hashing', farming: 'farming', fishing: 'fishing', validating: 'validating', bridging: 'bridging', warding: 'warding', trading: 'trading', spirit: 'spirit' };

export async function start(ctx) {
  const cat = await fetch('/meta/citadel-catalogue.json').then((r) => r.json());
  const IDS = cat.skills.map((s) => s.id);
  const S = {
    cat, account: Number(ctx.ME && ctx.ME.account) || 0, guest: !ctx.SIGNED, offline: false, me: null,
    xp: {}, levels: Object.fromEntries(IDS.map((k) => [k, 1])), talents: {}, pack: {}, quests: {}, held: {}, graves: [],
    world: emptyWorld(), worn: {}, tracked: null, points: null, save: null,
    job: null, counter: {}, trial: null, lesson: null, haggle: null, // (the job on order, withdrawals at the Vault's counter, the trial's best, a lesson to learn by doing, the last haggle)
  };

  /* ---------- the modal: panels and mini-games hold the hero still (main.js's own `modal`) ---------- */
  const holders = new Set();
  const hold = (key) => (on) => { if (on) holders.add(key); else holders.delete(key); if (ctx.setModal) ctx.setModal(holders.size > 0); };
  const ui = createUI(ctx, hold('ui'));
  const games = createGames({ root: ui.root, sfx: (n, p) => ctx.sfx && ctx.sfx(n, p), setModal: hold('game'), modalOpen: () => !ctx.setModal || ctx.modalOpen() });

  /* ---------- the art hooks (builder C's art.js): no-ops until they exist (?noart skips the import) ---------- */
  let art = ctx.art || (ctx.A && ctx.A.art) || null;
  if (!art && !/[?&]noart\b/.test(location.search)) try { const m = await import('./art.js'); art = m.default && typeof m.default === 'object' ? { ...m, ...m.default } : m; } catch (e) { art = null; }

  // a tiny event bus for the systems that care about each other's moves
  const subs = {};
  const sys = {
    ctx, ui, cat, S, art: art || {}, busy: false,
    on: (ev, fn) => { (subs[ev] = subs[ev] || []).push(fn); },
    emit: (ev, d) => { for (const fn of subs[ev] || []) try { fn(d); } catch (e) {} },
    act, refresh, saveSoon: () => saveSoon(), safeHere: () => isSafe(ctx.P.x, ctx.P.z),
    fx: () => effects(cat, S.talents),
  };
  const world = createWorld(sys), vault = createVault(sys), legends = createLegends(sys), spirit = createSpirit(sys);

  /* ---------- the land state ---------- */
  function load(d) {
    if (!d) return;
    S.me = d.me || S.me;
    if (S.me && S.me.account != null) S.account = Number(S.me.account) || 0;
    if (d.guest != null) S.guest = !!d.guest; else if (S.me) S.guest = !(S.account > 0);
    if (d.xp) S.xp = { ...d.xp };
    S.levels = d.levels ? { ...S.levels, ...d.levels } : levelsFrom(S.xp, cat.xp, IDS);
    if (d.talents) S.talents = d.talents;
    if (d.pack) S.pack = { ...d.pack };
    if (d.quests) S.quests = { ...d.quests };
    if (d.held) S.held = { ...d.held };
    if (d.graves) S.graves = d.graves;
    if (d.points != null) S.points = d.points;
    if (d.job !== undefined) S.job = d.job;
    if (d.counter) S.counter = { ...d.counter };
    if (d.trial !== undefined) S.trial = d.trial;
    if (d.save) {
      S.save = d.save;
      const pr = d.save.prefs || {};
      if (pr.worn) S.worn = pr.worn;
      if (pr.tracked) S.tracked = pr.tracked;
    }
    if (d.world) { S.world = emptyWorld(); world.apply(d.world); }
    if (!S.tracked || !Q.isActive(null, S.quests[S.tracked])) S.tracked = pickTracked();
  }
  const pickTracked = () => { const run = cat.quests.filter((q) => Q.isActive(q, S.quests[q.key])); return (run.find((q) => q.kind === 'main') || run[0] || {}).key || null; };
  async function refresh() {
    try { load(await net.get()); S.offline = false; } catch (e) { if (e.status !== 401) S.offline = true; }
    vault.renderBag(); redrawPanel();
  }
  try { load(await net.get()); } catch (e) {
    S.offline = true;
    ctx.chatLine('', "The Sendlands' keepers aren't answering: you can look round, but nothing you do here counts yet.", true);
  }
  // the land's own save puts you back where you were (land mode: unless the Universe already did, or you came in by its portal)
  if (ctx.placeFromSave !== false && S.save && S.save.x != null && !geo.blockedAt(S.save.x, S.save.y) && !geo.waterAt(S.save.x, S.save.y)) ctx.tp(S.save.x, S.save.y);
  world.drawAll();
  world.listen();

  /* ---------- the Proof of Play door ---------- */
  async function act(name, fields = {}, opts = {}) {
    if (S.offline) { if (!opts.quiet) ui.toast("The land's keepers aren't answering: that didn't count"); return null; }
    let r;
    try { r = await net.act(name, fields); } catch (e) {
      if (!opts.quiet) ui.toast(e.message);
      return e.body && e.body.error ? { ok: false, error: e.body.error } : null;
    }
    if (r && r.ok === false && r.error && !opts.quiet) ui.toast(r.error);
    applyResult(r || {});
    sys.emit('act', { name, fields, r });
    return r;
  }
  function applyResult(r) {
    const P = ctx.P, before = { ...S.levels };
    let y = 2.2, top = null; // (the skill that grew most: its bar fills under the fight)
    for (const [k, n] of Object.entries(r.xp || {})) if (n > 0) {
      const from = S.xp[k] || 0;
      S.xp[k] = from + n;
      if (!top || n > top.n) top = { id: k, n, from };
      ctx.floatText(P.x, y, P.z, `+${Math.round(n)} ${(cat.skills.find((s) => s.id === k) || { name: k }).name} XP`, '#ffcf3a'); y += 0.45;
    }
    const hero = Q.heroLevel(before);
    S.levels = r.levels ? { ...S.levels, ...r.levels } : { ...S.levels, ...levelsFrom(S.xp, cat.xp, Object.keys(r.xp || {})) };
    for (const [k, n] of Object.entries(r.items || {})) if (n > 0) { const it = vault.BY[k]; ctx.floatText(P.x, y, P.z, `+${n} ${it ? `${it.emoji} ${it.name}` : k}`, '#c8ff2e'); y += 0.45; }
    if (r.pack) S.pack = { ...r.pack };
    if (r.held) S.held = { ...r.held };
    if (r.talents) S.talents = r.talents;
    if (r.points != null) S.points = r.points;
    if (r.graves) S.graves = r.graves;
    if (r.quest || r.quests) mergeQuests(r.quests || r.quest);
    if (r.world && typeof r.world === 'object') world.apply(r.world.changed && typeof r.world.changed === 'object' && !Array.isArray(r.world.changed) ? r.world.changed : r.world);
    // the hands-on work's answers: the job on order (gone once done, or refused), what the box wall carried out, the
    // trial's time, a haggle's change
    if (r.job !== undefined) { S.job = r.job && !r.job.done && !r.job.error ? r.job : null; if (r.job && (r.job.done || r.job.error)) vault.jobDone(r.job); }
    if (r.carried) { S.counter = {}; ui.toast(`Carried out to your pack: ${vault.listOf(r.carried)}`); }
    if (r.trial) trialDone(r.trial);
    if (r.haggle) vault.haggled(r.haggle);
    const ups = levelUps(before, S.levels, cat);
    if (Q.heroLevel(S.levels) > hero) S.rose = { level: Q.heroLevel(S.levels), at: Date.now() };
    if (top) {
      const s = cat.skills.find((k) => k.id === top.id) || { icon: '✨', name: top.id }, a = progress(top.from, cat.xp), b = progress(S.xp[top.id], cat.xp);
      ui.gain({ icon: s.icon, name: s.name, n: top.n, level: b.level, from: a.level < b.level ? 0 : a.pct, to: b.pct, left: b.span ? b.span - b.into : 0 });
    }
    for (const u of ups) leveled(u);
    vault.renderBag(); redrawPanel();
  }
  /** A level reached: Sendy celebrates it (a cut scene for a new tier), with what it gave and what the next one will. */
  function leveled(u) {
    const s = cat.skills.find((k) => k.id === u.skill) || { icon: '⭐', name: u.skill }, big = !!(u.tier && u.tier.level > 1), next = nextUnlock(s, u.level, cat);
    ctx.chatLine('', levelUpLine(u, cat), true);
    if (ctx.burst) { const P = ctx.P; ctx.burst(P.x, 1.2, P.z, '#ffcf3a', 26); ctx.burst(P.x, 2, P.z, '#ffffff', 14); }
    celebrate({ kind: 'level', tier: big ? 'big' : 'small', emoji: s.icon, title: `${s.name} ${u.level}!`, sub: big ? `${u.tier.name} tier unlocked, and a talent point` : next ? `Next: ${next.text.replace(/^Lv/, 'level')}` : 'The top of the craft' });
  }
  /** The server's quest answer: { key: state } (or one state with its key), each finished one celebrated. */
  function mergeQuests(qs) {
    if (!qs || typeof qs !== 'object') return;
    const map = qs.key && typeof qs.step === 'number' ? { [qs.key]: qs } : qs;
    for (const [k, st] of Object.entries(map)) {
      if (!st || typeof st !== 'object') continue;
      const was = S.quests[k];
      S.quests[k] = { ...was, ...st };
      if (st.done && !(was && was.done && (!st.at || was.at === st.at))) questDone(cat.quests.find((q) => q.key === k));
    }
    if (!S.tracked || !Q.isActive(null, S.quests[S.tracked])) S.tracked = pickTracked();
    saveSoon();
  }
  function questDone(q) {
    if (!q) return;
    if (ctx.sfx) ctx.sfx('crit', 0.7);
    if (q.kind === 'daily') return void celebrate({ kind: 'done', emoji: '🕯️', title: 'Daily done!', sub: `${q.name}: ${Q.rewardText(q, cat).join(', ')}` }); // (no card to close for a small one)
    ui.levelUp('Quest complete!', '#c8ff2e');
    const next = q.kind === 'main' ? cat.quests.find((k) => (k.after || []).includes(q.key) && k.kind === 'main') : null;
    const g = next && Q.giverSpot(next.giver);
    const n = q.kind === 'main' ? Q.chapterOf(cat, q.key) : 0, of = cat.quests.filter((k) => k.kind === 'main').length;
    setTimeout(async () => {
      const rose = S.rose && Date.now() - S.rose.at < 4000 ? S.rose.level : 0;
      await ui.showCard({ cls: 'won', kicker: n ? `Chapter ${n} of ${of} complete` : 'Quest complete', title: q.name, html: `<ul class="cit-won">${[...(rose ? [`⭐ Hero level ${rose}!`] : []), ...Q.rewardText(q, cat)].map((t) => `<li>${esc(t)}</li>`).join('')}</ul>${n ? `<div class="cit-path" role="img" aria-label="${n} of ${of} chapters">${Array.from({ length: of }, (_, i) => `<i class="${i < n ? 'on' : ''}"></i>`).join('')}</div>` : ''}${next ? `<p><b>Next:</b> ${esc(next.name)}. Find ${esc(Q.inSentence(g ? g.name : next.giver))}${next.level > 1 ? ` (level ${next.level})` : ''}.</p>` : ''}`, button: ctx.guide ? 'Show me the way' : 'Onward' });
      if (ctx.guide) ctx.guide.point();
    }, 900);
  }

  /* ---------- saves: position, hp, mana, prefs (≤ 8 KB) every ~10 s while moving ---------- */
  let lastSave = { x: 0, y: 0, at: 0 };
  function saveSoon() { lastSave.at = 0; }
  function maybeSave(now) {
    if (S.guest || S.offline) return;
    const P = ctx.P;
    if (lastSave.at && (now - lastSave.at < 10000 || Math.hypot(P.x - lastSave.x, P.z - lastSave.y) < 1)) return;
    lastSave = { x: P.x, y: P.z, at: now };
    net.save({ x: Math.round(P.x * 10) / 10, y: Math.round(P.z * 10) / 10, hp: ctx.hp(), mana: ctx.mana(), prefs: { worn: S.worn, tracked: S.tracked } });
  }

  /* ---------- panels ---------- */
  let panel = null; // what the open sheet shows, to redraw it after an answer
  function redrawPanel() {
    if (!panel || !ui.sheetOpen(panel.id)) return;
    const b = ui.sheetBody();
    if (panel.id === 'skills') b.innerHTML = panel.skill ? treeHTML(S, panel.skill, esc, atGuild(panel.skill)) : skillsHTML(S, esc);
    else if (panel.id === 'quests') b.innerHTML = Q.logHTML(S, esc);
  }
  const atGuild = (skill) => atAnchor(`tutor_${skill}`, ctx.P.x, ctx.P.z, 2); // (at its booth, or in its workshop below)
  function openSkills(skill = null) {
    panel = { id: 'skills', skill };
    ui.openSheet({ id: 'skills', title: '📈 Skills', sub: 'K', wide: true, html: skill ? treeHTML(S, skill, esc, atGuild(skill)) : skillsHTML(S, esc), onClick: onSkillsClick });
  }
  async function onSkillsClick(e) {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.skill) { panel.skill = b.dataset.skill; return redrawPanel(); }
    if (b.dataset.back) { panel.skill = null; return redrawPanel(); }
    if (b.dataset.talent && panel.skill) {
      const tree = cat.skills.find((s) => s.id === panel.skill).talents, have = picked(S.talents, panel.skill);
      const why = canPick(tree, have, b.dataset.talent, S.levels[panel.skill], cat.rules.talentEvery);
      if (why) return ui.toast(why);
      if (S.offline || S.guest) return ui.toast(S.guest ? 'Sign in to learn talents' : "The keepers aren't answering");
      try { const r = await net.talent(panel.skill, b.dataset.talent); applyResult(r); if (!r.talents) { addTalent(panel.skill, b.dataset.talent); redrawPanel(); } if (ctx.sfx) ctx.sfx('parry'); } catch (err) { ui.toast(err.message); }
    }
    if (b.dataset.respec) {
      try { const r = await net.respec(b.dataset.respec); applyResult(r); if (!r.talents) { S.talents = { ...S.talents, [b.dataset.respec]: [] }; redrawPanel(); } ui.toast('Talents returned: spend them again'); } catch (err) { ui.toast(err.message); }
    }
  }
  function addTalent(skill, id) {
    const v = S.talents[skill];
    S.talents = { ...S.talents, [skill]: Array.isArray(v) ? [...v, id] : v && typeof v === 'object' ? { ...v, [id]: 1 } : [id] };
  }
  function openQuests() {
    panel = { id: 'quests' };
    ui.openSheet({ id: 'quests', title: '📜 Quests', sub: 'J', wide: true, html: Q.logHTML(S, esc), onClick: (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      if (b.dataset.track) { S.tracked = b.dataset.track; saveSoon(); redrawPanel(); }
      if (b.dataset.study) study(cat.quests.find((q) => q.key === b.dataset.study));
    } });
  }
  function openMenu() {
    panel = null;
    const items = [
      ['skills', '📈 Skills', `Total level ${Object.values(S.levels).reduce((a, b) => a + b, 0)} · K`], ['quests', '📜 Quests', `${cat.quests.filter((q) => Q.isActive(q, S.quests[q.key])).length} running · J`],
      ['bag', '🎒 Pack and Vault', 'B'], ['build', '🛠️ Build', isSafe(ctx.P.x, ctx.P.z) ? 'Out past the walls · G' : 'Campfire, shrine, bridge, sign, water · G'],
      ['legends', '🏆 Hall of Legends', 'The top heroes'], ['practice', '🕯️ Daily practices', 'The Sage keeps them'],
      ['leave', "⟵ Sendy Universe", 'Leave the Sendlands'], ['hero', '🦸 Hero', 'Your Kingdom Realm hero'],
    ];
    ui.openSheet({ id: 'menu', title: '✦ The Sendlands', html: `<div class="cit-menu">${items.map(([k, l, s]) => `<button type="button" data-tip="Open ${esc(l)}" data-go="${k}">${l}<small>${esc(s)}</small></button>`).join('')}</div>
      ${S.guest ? `<p class="cit-note">Playing as a guest: <a href="/world" style="color:var(--lime)">sign in at Sendy Universe</a> to earn and keep anything here.</p>` : ''}`, onClick: (e) => { const b = e.target.closest('[data-go]'); if (b) open(b.dataset.go); } });
  }
  function openPractices() {
    panel = null;
    const rows = spirit.dailies().map(({ q, done, ready }) => `<div class="cit-row"><div class="ico">${done ? '✅' : '🕯️'}</div><div class="txt"><b>${esc(q.name)}</b><small>${esc(Q.stepText(q.steps[0], cat))} · ${esc(Q.rewardText(q, cat).join(', '))}</small></div>${done ? '<small>Done today</small>' : ready ? `<button type="button" class="cit-mini" data-tip="Begin this daily practice" data-start="${q.key}">Begin</button>` : Q.isActive(q, S.quests[q.key]) ? '<small>Under way</small>' : ''}</div>`).join('');
    const reset = 86400000 - (Date.now() % 86400000), h = Math.floor(reset / 3600000), m = Math.floor((reset % 3600000) / 60000);
    ui.openSheet({ id: 'practice', title: '🕯️ Daily practices', sub: `New in ${h} h ${m} min`, html: `<p class="cit-note">The Sage: "Small things, every day. That is the whole secret."</p>${rows}`, onClick: async (e) => { const b = e.target.closest('[data-start]'); if (b) { await startQuest(cat.quests.find((q) => q.key === b.dataset.start)); openPractices(); } } });
  }
  /** Barter Row's four stalls, from anywhere (the Menu): each opens its stall's sheet. */
  function openBarter() {
    panel = null;
    const stalls = ['provisioner', 'toolwright', 'armourer', 'curio'].filter((k) => ANCHORS[k]);
    ui.openSheet({ id: 'barter', title: '🛒 Barter Row', html: `<p class="cit-note">Sparks for Sparks, Vault items only, no change. The four stalls stand in the Citadel's market; the traveling merchants roam the land.</p><div class="cit-menu">${stalls.map((k) => `<button type="button" data-tip="Browse the ${esc(ANCHORS[k].name)} stall" data-shop="${k}">${esc(ANCHORS[k].name)}<small>${((cat.shops || []).find((x) => x.key === k) || { stock: [] }).stock.length} wares</small></button>`).join('')}</div>`,
      onClick: (e) => { const b = e.target.closest('[data-shop]'); if (b) vault.openShop(b.dataset.shop); } });
  }
  function open(what) {
    if (what === 'skills') return openSkills();
    if (what === 'quests') return openQuests();
    if (what === 'legends') return legends.open();
    if (what === 'practice') return openPractices();
    if (what === 'vault') return vault.openVault();
    if (what === 'menu') return openMenu();
    if (what === 'build') { ui.closeSheet(); if (isSafe(ctx.P.x, ctx.P.z)) return ui.toast('Nothing is built inside the walls: build out in the land'); return world.buildMenu(); }
    if (what === 'exchange') { panel = null; return vault.openExchange(); }
    if (what === 'barter') return openBarter();
    if (what === 'leave') return ctx.leave ? ctx.leave() : window.REALM ? REALM.go('/world') : (location.href = '/world');
    if (what === 'hero') return window.REALM ? REALM.go('/kingdomrealm') : (location.href = '/kingdomrealm');
    if (what === 'bag' && ctx.bagSheet) { panel = null; ui.openSheet({ id: 'bag', title: '🎒 Pack and Vault', sub: 'B', html: '' }); return vault.renderBag(); } // (land mode: a sheet of its own)
    if (what === 'bag') { ui.closeSheet(); const bp = document.getElementById('bagPanel'), btn = document.getElementById('bagBtn'); if (bp && bp.hidden && btn) btn.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true })); vault.renderBag(); }
  }
  ui.menuBtn.addEventListener('click', () => (ui.sheetOpen('menu') ? ui.closeSheet() : openMenu()));
  ui.track.addEventListener('click', () => (ui.track.classList.contains('lean') || !ctx.guide ? openQuests() : goNow())); // (where the strip has the step and its Go, the card is the quest log's)
  // the game's HUD quest row: the Sendlands' own quest you're on, first (the chapters are the Playground's:
  // js/engine/questline.js), the main Path of the Flame counted; its Go opens the quest log
  setLoop({
    id: 'sendlands', world: 'The Sendlands', title: 'Path of the Flame', first: true, kicker: 'Next step',
    objective() {
      if (ctx.guide) { // (the guide's goal: one thing to do now, and Go shows the way)
        const all = cat.quests.filter((q) => q.kind === 'main'), G = goalNow();
        return { n: all.filter((q) => S.quests[q.key] && S.quests[q.key].done).length, total: all.length, step: { title: `${G.title}${G.count ? ` (${G.count.join('/')})` : ''}`, text: G.sub }, done: G.kind === 'done' };
      }
      const t = Q.trackedLine(S, Date.now()), mains = cat.quests.filter((q) => q.kind === 'main');
      const n = mains.filter((q) => S.quests[q.key] && S.quests[q.key].done).length;
      if (n === mains.length && !t) return { n, total: mains.length, step: { title: 'The Path of the Flame is walked', text: 'Daily quests and the chains await in the quest log (J)' }, done: true };
      return { n, total: mains.length, step: t ? { title: `${t.name}: ${t.step}${t.count ? ` (${t.count})` : ''}`, text: t.step } : { title: 'Find the Sage west of the Flame: look for the !', text: 'Every quest starts with someone who has a ! over their head' } };
    },
    go: () => goNow(),
  });
  const goalNow = () => (ctx.guide && ctx.guide.goal()) || goalOf(S, { x: ctx.P.x, y: ctx.P.z });
  /** Go: the way to the goal; at a lesson's step the lesson opens (it is read here and learned at its drill). */
  function goNow() {
    if (!ctx.guide) return openQuests();
    const G = goalNow();
    if (G.act === 'study' && !(S.lesson && S.lesson.id)) return void study(cat.quests.find((q) => q.key === G.key));
    if (!G.spot) return openQuests();
    ctx.guide.point();
  }
  addEventListener('keydown', (e) => {
    if (e.repeat || (e.target && e.target.closest && e.target.closest('input, textarea, select, [contenteditable]')) || games.active()) return;
    if (ctx.chatOpen && ctx.chatOpen()) return;
    const k = { KeyK: 'skills', KeyJ: 'quests', KeyG: 'build', ...(ctx.bagSheet ? { KeyB: 'bag' } : {}) }[e.code];
    if (!k) return;
    if (ctx.modalOpen() && !holders.size) return void e.stopImmediatePropagation(); // a realm shop is open, or a panel is on its way out (the page's own J, its journal, waits too)
    e.preventDefault(); e.stopImmediatePropagation(); // J and K are the realm's swing and cast keys: on the land they open panels
    if (ui.sheetOpen(k)) ui.closeSheet(); else open(k);
  }, true);

  /* ---------- quests: talking, starting, lessons, chapters ---------- */
  async function startQuest(q) {
    if (!q) return false;
    const why = Q.cantStart(q, S.quests, S.levels, Date.now());
    if (why) { ui.toast(why); return false; }
    const r = await act('quest', { quest: q.key, start: true });
    if (!r || r.ok === false) return false;
    if (!(r.quest || r.quests)) mergeQuests({ [q.key]: { step: 0, counts: 0, done: false, at: Date.now() } });
    S.tracked = q.key; saveSoon();
    if (q.kind === 'main') await chapter(q);
    return true;
  }
  async function chapter(q) {
    const reg = cat.regions.find((x) => x.id === q.region) || {};
    if (ctx.sfx) ctx.sfx('tell', 0.6);
    await ui.showCard({ cls: 'chapter', kicker: `Chapter ${Q.chapterOf(cat, q.key)} · The Path of the Flame`, title: q.name, html: `<p class="virtue">${esc(reg.virtue || '')}</p><p>${esc(reg.line || '')}</p>`, button: 'Begin' });
  }
  async function study(q) {
    const st = q && S.quests[q.key], step = st && q.steps[st.step];
    if (!step || step.type !== 'learn') return;
    ui.closeSheet();
    await teach(step.lesson);
  }
  /* A lesson is read here and learned by doing: the drill at its skill's workshop (rooms.js LESSON_AT; the Forge's anvil,
     the Sage's breathing stones). The next drill there, finished, teaches it (onWorked); a running quest's lesson of
     that skill is taught by its drill too. A page with no rooms keeps the quiz. */
  async function teach(id) {
    const lesson = Q.lessonOf(cat, id), [sk] = id.split('.'), skill = cat.skills.find((s) => s.id === sk), at = STATION_BY_ID.get(LESSON_AT[sk]);
    if (!lesson) return;
    const kicker = `${skill ? `${skill.icon} ${skill.name}` : 'Lesson'} · a lesson`;
    if (!ctx.room || !at) {
      await ui.showCard({ kicker, title: lesson.title, html: `<p>${esc(lesson.text)}</p>`, button: 'Take the quiz' });
      const answers = await ui.quiz(lesson);
      if (!answers) return;
      const r = await act('learn', { lesson: id, answers });
      if (r && r.ok !== false) ui.toast(`Learned: ${lesson.title}`);
      return;
    }
    const where = ROOM_BY_ID.get(at.room), here = ctx.room() === at.room || (where.open && Math.hypot(at.x - ctx.P.x, at.y - ctx.P.z) < 20);
    const first = firstOf(at.id, S.did) || at, how = first === at ? at.verb.toLowerCase() : `${first.verb.toLowerCase()}, then ${at.verb.toLowerCase()}`;
    await ui.showCard({ kicker, title: lesson.title, html: `<p>${esc(lesson.text)}</p><p class="cit-note">Learn it by doing at ${esc(Q.inSentence(where.name).replace(/^The /, 'the '))}: ${esc(how)}.</p>`, button: 'Show me' });
    S.lesson = { id, skill: sk, title: lesson.title };
    ui.toast(here ? `${first.verb}: follow the golden light` : `The drill is at ${where.name}${where.open ? '' : ' (its door is under the booth)'}`);
  }
  /** A station's work the server took: a drill teaches the lesson waiting on it. */
  async function onWorked(station) {
    const sk = Object.keys(LESSON_AT).find((k) => LESSON_AT[k] === station);
    if (!sk) return;
    let id = S.lesson && S.lesson.skill === sk ? S.lesson.id : null;
    if (!id) {
      const q = cat.quests.find((k) => { const step = Q.isActive(k, S.quests[k.key]) && k.steps[S.quests[k.key].step]; return step && step.type === 'learn' && step.lesson.split('.')[0] === sk; });
      id = q ? q.steps[S.quests[q.key].step].lesson : null;
    }
    if (!id) return;
    const r = await act('learn', { lesson: id, drill: true });
    if (r && r.ok !== false) { S.lesson = null; ui.levelUp(`Learned by doing: ${(Q.lessonOf(cat, id) || { title: id }).title}`, '#c8ff2e'); }
  }
  sys.on('act', ({ name, fields, r }) => { if (name === 'work' && r && r.ok !== false) (S.did = { id: fields.station, at: Date.now() }), onWorked(fields.station); });
  /** The trial's run, as the server timed it (gate to bell): the time, and the best on the Hall of Legends' board. */
  function trialDone(t) {
    S.trial = t.best;
    if (t.record) ui.levelUp(`Trial: ${trialTime(t.ms)}, your best`, '#c8ff2e');
    ctx.chatLine('', `The Steward of Legends: "${trialTime(t.ms)}, gate to bell.${t.record ? ' Your best yet: it is on the board."' : ` Your best stands at ${trialTime(t.best)}."`}`, true);
  }
  /* The land's people are the Universe's NPCs when the page has them (land mode: js/meta/social/npcs.js gives ctx.npcs):
     each dialogue here then offers "💬 Chat" (their brain, social/talk.js) beside the quests, the shop and the lessons,
     and speaks in their name. Without them (the realm's own page) every dialogue is as it was. */
  const CHAT = '💬 Chat';
  const npcAt = (spot) => (ctx.npcs && ctx.npcs.forSpot(spot.id)) || null;
  /** Choices with Chat before the last one (its Goodbye), when someone is there to chat with. */
  const withChat = (spot, choices) => (npcAt(spot) ? [...choices.slice(0, -1), CHAT, choices[choices.length - 1]] : choices);
  const chatWith = (spot) => ctx.npcs.chat(spot.id);
  /** Talking to an anchor's NPC, a camp or a merchant: quests first, then what they do. */
  async function talkTo(spot) {
    const name = spot.giver || spot.npc, now = Date.now();
    const who = (npcAt(spot) && npcAt(spot).name) || (spot.camp ? 'Camp scout' : spot.npc); // (a camp's scout has a name now)
    // a running quest waits on them: that step is done by talking
    for (const q of Q.waitingOn(cat, name, S.quests, now)) {
      await ui.say(who, S.quests[q.key].step === 0 ? q.intro : 'You came back. Good. Here is what comes next.', ['Okay']);
      await act('talk', { npc: spot.id });
      const st = S.quests[q.key], step = st && q.steps[st.step];
      if (step && step.type === 'learn') { const go = await ui.say(who, 'Sit with me a moment. There is something you should know first.', ['Listen', 'Later']); if (go === 0) await study(q); }
      return;
    }
    const offers = Q.offered(cat, name, S.quests, S.levels, now);
    if (offers.length) {
      const q = offers[0], cs = withChat(spot, [`Accept: ${q.name}`, 'Not now']);
      const i = await ui.say(who, q.intro, cs);
      if (cs[i] === CHAT) return chatWith(spot);
      if (i !== 0) return;
      if (!(await startQuest(q))) return;
      const st = S.quests[q.key], step = st && q.steps[st.step];
      if (step && step.type === 'talk' && step.npc === name) { // (they've only just said it: that step is done, and on to the next)
        await act('talk', { npc: spot.id });
        const now2 = S.quests[q.key], next = now2 && q.steps[now2.step];
        if (next && next.type === 'learn') await study(q);
        return;
      }
      if (step && step.type === 'learn') await study(q);
      return;
    }
    // a running quest from them whose step is a lesson: offer it here
    const learning = cat.quests.find((q) => q.giver === name && Q.isActive(q, S.quests[q.key]) && (q.steps[S.quests[q.key].step] || {}).type === 'learn');
    if (learning) { const go = await ui.say(who, 'Ready for the lesson?', ['Yes', 'Later']); if (go === 0) await study(learning); return; }
    return roleOf(spot);
  }
  /** What an anchor's keeper does once no quest needs them (with a Universe NPC there, Chat too). */
  async function roleOf(spot) {
    const a = ANCHORS[spot.id] || {}, npc = npcAt(spot), who = (npc && npc.name) || a.npc || a.name;
    // a sheet of their own (the Vault, the Exchange, the board, a shop): straight to it, or a word first and Chat beside it
    const sheet = spot.id === 'vault' ? ['🏦 Open the Vault', () => vault.openVault()] : spot.id === 'exchange' ? ['⚖️ Trade', () => vault.openExchange()]
      : spot.id === 'legends' ? ['🏆 The board', () => legends.open()] : a.shop || spot.shop ? ['🛒 Trade', () => vault.openShop(a.shop || spot.shop)] : null;
    if (sheet) {
      if (!npc) return sheet[1]();
      const i = await ui.say(who, ctx.npcs.line(spot.id) || 'What can I do for you?', [sheet[0], CHAT, 'Goodbye']);
      return i === 0 ? sheet[1]() : i === 1 ? chatWith(spot) : undefined;
    }
    if (spot.id === 'forge') return vault.openCraft('forge');
    if (a.tutor && a.tutor !== 'spirit') {
      const s = cat.skills.find((k) => k.id === a.tutor), cs = withChat(spot, ['Talents', 'Lessons', 'Goodbye']);
      const i = await ui.say(who, `${s.summary} Your ${s.name} is ${S.levels[s.id]}.`, cs);
      if (cs[i] === CHAT) return chatWith(spot);
      if (i === 0) openSkills(s.id);
      if (i === 1) lessons(s.id, who);
      return;
    }
    if (spot.id === 'garden') {
      const reg = cat.regions.find((r) => r.id === regionAt(ctx.P.x, ctx.P.z)) || cat.regions[0], cs = withChat(spot, ['Meditate', 'Daily practices', 'Talents', 'Goodbye']);
      const i = await ui.say('The Sage', reg.line, cs);
      if (cs[i] === CHAT) return chatWith(spot);
      if (i === 0) return meditate({ id: 'citadel-shrine', x: a.at[0], y: a.at[1], region: 'citadel' });
      if (i === 1) return openPractices();
      if (i === 2) return openSkills('spirit');
      return;
    }
    if (spot.id === 'tavern') {
      const cs = withChat(spot, ['Cook', 'Daily practices', 'Goodbye']);
      const i = await ui.say(who, 'Sit by the fire as long as you like: it mends what the road takes. And there is always work on the board.', cs);
      if (cs[i] === CHAT) return chatWith(spot);
      if (i === 0) return vault.openCraft('campfire');
      if (i === 1) return openPractices();
      return;
    }
    if (spot.id === 'council') {
      if (npc) {
        const i = await ui.say(who, ctx.npcs.line(spot.id) || 'Hear the Council!', ['📜 The state of the land', CHAT, 'Goodbye']);
        if (i === 1) return chatWith(spot);
        if (i !== 0) return;
      }
      const lines = cat.regions.filter((r) => r.id !== 'citadel').map((r) => `${r.name}: Noise ${Math.round(world.noiseAt(r.id))}${S.world.bosses[r.id] && S.world.bosses[r.id].alive ? ' · its boss walks!' : ''}`);
      return ui.showCard({ kicker: 'The Council Hall', title: 'The state of the land', html: `<p>${lines.map(esc).join('<br>')}</p><p>Light beacons, purify shrines and clear the Glitches to bring the Noise down.</p>` });
    }
    if (spot.id === 'shrine') {
      const cs = withChat(spot, ['Thank you']);
      if (cs[await ui.say(who, 'Fall out there and you wake here, whole. Your pack stays where you fell for ten minutes: go back for it.', cs)] === CHAT) return chatWith(spot);
      return;
    }
    if (/^warden_/.test(spot.id)) {
      const g = geo.GATES.find((x) => `warden_${x.id}` === spot.id), out = geo.polar(g.dir, geo.LAND.wallR + 12), r = regionAt(out[0], out[1]), cs = withChat(spot, ['I will']);
      if (cs[await ui.say(who, `Past this gate lies ${Q.regionName(r)}, Glitches of level ${LEVELS[r][0]} to ${LEVELS[r][1]}. Carry only what you would be fine dropping.`, cs)] === CHAT) return chatWith(spot);
      return;
    }
    if (spot.camp) {
      const i = await ui.say(who, 'Rest a while. The fire is lit and the tents are dry.', ['Cook at the fire', 'Thanks']);
      if (i === 0) vault.openCraft('campfire');
      return;
    }
    if (spot.id === 'flame') return ui.say('The Send Flame', 'It burns in every hero. Out there, the Noise tries to make you forget it.', ['Remember']);
    return ui.toast(spot.npc);
  }
  async function lessons(skill, who) {
    const list = cat.lessons[skill] || [];
    const i = await ui.say(who, 'Which lesson? You learn it by doing it, at the drill.', [...list.map((l) => l.title), 'Never mind']);
    if (i < 0 || i >= list.length) return;
    await teach(`${skill}.${i + 1}`);
  }

  /* ---------- gathering, meditating, the rest of the land's acts ---------- */
  const lastGather = {};
  function gameOpts(skill, tier, extra = {}) {
    const fx = skillEffects(cat, S.talents, skill), tool = vault.toolFor(skill);
    const mul = (1 + (fx.qualityWindowPct || 0) / 100) * (1 + ((tool && tool.bonusBps) || 0) / 10000);
    return { tier, mul, tensionPct: fx.tensionPct || 0, biteMs: fx.biteMs || 0, ...extra };
  }
  async function gatherAt(node) {
    const skill = node.skill || 'trading', tier = node.tier || 1, s = cat.skills.find((k) => k.id === skill), need = tierLevel(tier);
    if ((S.levels[skill] || 1) < need) return ui.toast(`Needs ${s.name} ${need}`);
    const dep = ms(S.world.nodes[node.id]) - Date.now();
    if (dep > 0) return ui.toast(`Depleted: it regrows in ${Math.ceil(dep / 1000)} s`);
    const fx = skillEffects(cat, S.talents, skill), wait = ((s.actionSecs || [])[tier - 1] || 2.5) * (1 + (fx.actionPct || 0) / 100) * 1000 - (Date.now() - (lastGather[skill] || 0));
    if (wait > 0) return ui.toast(`Steady: ${Math.ceil(wait / 1000)} s`);
    const lake = skill === 'fishing' ? geo.LAKES.filter((l) => l.depth).sort((a, b) => Math.hypot(a.cx - node.x, a.cy - node.y) - Math.hypot(b.cx - node.x, b.cy - node.y))[0] : null;
    const res = await games.play(SKILL_GAME[skill], gameOpts(skill, tier, { depth: lake && Math.hypot(lake.cx - node.x, lake.cy - node.y) < 14 ? lake.depth + tier - 1 : tier, title: `${s.icon} ${s.name} · ${(cat.tiers[tier - 1] || {}).name || ''}` }));
    if (!res.ok) { if (!res.cancelled) ui.toast(res.note); return; }
    lastGather[skill] = Date.now();
    await act('gather', { node: node.id, quality: Math.round(res.quality * 1000) / 1000 });
  }
  async function meditate(site) {
    const res = await games.play('spirit', gameOpts('spirit', 1, { title: '🕯️ Breathe' }));
    if (!res.ok) { if (!res.cancelled) ui.toast(res.note); return; }
    await act('meditate', { site: site.id, quality: Math.round(res.quality * 1000) / 1000 });
  }
  async function atShrine(site) {
    const built = (S.world.structures || []).some((s) => s.kind === 'shrine' && (s.site === site.id || Math.hypot(s.x - site.x, s.y - site.y) < 2) && ms(s.until) > Date.now());
    const t = Math.max(1, ...cat.tiers.filter((x) => LEVELS[site.region] && x.level <= LEVELS[site.region][0]).map((x) => x.tier));
    const light = (vault.BY[`spirit_${t}`] || { name: 'Inner Light' }).name;
    const choices = ['Meditate', `Purify (1 ${light})`, ...(built ? [] : ['Build a shrine']), 'Leave'];
    const i = await ui.say('A shrine', `Noise here: ${Math.round(world.noiseAt(site.region))}. Breathe, or burn an Inner Light to push the Noise back.`, choices);
    if (i === 0) return meditate(site);
    if (i === 1) { const r = await act('purify', { region: site.region, site: site.id }); if (r && r.ok !== false) ui.toast('The Noise draws back'); return; }
    if (i === 2 && !built) { const r = await act('build', { kind: 'shrine', site: site.id }); if (r && r.ok !== false) ui.toast('A shrine stands here now'); }
  }
  async function atPlot(plot) {
    const p = S.world.plots[plot.id], now = Date.now();
    if (!p) {
      const seeds = Object.keys(S.pack).filter((k) => /^farming_\d+$/.test(k) && S.pack[k] > 0).sort().slice(0, 3);
      const i = await ui.say('A farm plot', 'Free soil. Plant something, then come back when it is ripe. Others may water it while you are gone.', ['Plant', ...seeds.map((k) => `Plant ${vault.BY[k].name}`), 'Leave']);
      if (i === 0) return void act('plant', { plot: plot.id });
      if (i > 0 && i <= seeds.length) return void act('plant', { plot: plot.id, item: seeds[i - 1] });
      return;
    }
    const tier = (vault.BY[p.crop] || { tier: 1 }).tier || 1, grow = 30 * tier * 60000 * (1 - 0.1 * Math.min(3, p.waters || 0)), ripe = ms(p.plantedAt) + grow;
    if (p.account === S.account) {
      if (now >= ripe) { const r = await act('harvest', { plot: plot.id }); if (r && r.ok !== false && ctx.sfx) ctx.sfx('crit', 0.5); }
      else ui.toast(`Growing: ripe in ${Math.ceil((ripe - now) / 60000)} min`);
      return;
    }
    if ((p.waters || 0) >= 3) return ui.toast('Watered enough already');
    const r = await act('build', { kind: 'water', site: plot.id });
    if (r && r.ok !== false) ui.toast("You watered a stranger's crop");
  }
  async function loot(g) {
    const r = await act('loot', { grave: g.id });
    if (r && r.ok !== false) ui.toast('You gathered the pack');
  }

  /* ---------- what E does here (main.js currentAction) ---------- */
  // spots: every NPC anchor, plus the sites, bucketed by 8 m cells for the per-frame look-up (no spot reaches further)
  const SPOTS = [];
  for (const [id, a] of Object.entries(ANCHORS)) {
    if (id === 'tutor_spirit') continue; // the garden itself
    const npc = a.npc || (a.tutor || a.station ? a.name : id === 'flame' ? 'The Send Flame' : null);
    if (!npc) continue;
    const inside = SERVED.get(id); // (served from inside its building: its door is the way in, js/meta/land/rooms-3d.js)
    if (inside) SPOTS.push({ kind: 'npc', id, x: inside[0], y: inside[1], r: 2.8, npc, room: roomAt(...inside).id });
    else SPOTS.push({ kind: 'npc', id, x: a.at[0], y: a.at[1], r: a.r + 1.6, npc });
  }
  for (const n of SITES.nodes) SPOTS.push({ kind: 'node', ...n, r: 2.6 });
  for (const p of SITES.posts) SPOTS.push({ kind: 'node', ...p, skill: 'trading', r: 3 });
  for (const b of SITES.beacons) SPOTS.push({ kind: 'beacon', ...b, r: 3 });
  for (const s of SITES.shrines) if (s.region !== 'citadel') SPOTS.push({ kind: 'shrine', ...s, r: 3 });
  for (const w of SITES.waystones) SPOTS.push({ kind: 'waystone', ...w, r: 2.6 });
  for (const p of SITES.plots) SPOTS.push({ kind: 'plot', ...p, x: p.x + p.w / 2, y: p.y + p.h / 2, r: 2.9 });
  for (const m of SITES.merchants) SPOTS.push({ kind: 'npc', ...m, npc: Q.siteName(m).replace(/^the /, 'The '), r: 3 });
  for (const c of SITES.camps) SPOTS.push({ kind: 'npc', ...c, npc: c.id, r: 3.5, camp: true });
  for (const b of SITES.bridges) SPOTS.push({ kind: 'bridge', ...b, r: 3 });
  const CELL = 8, GRID = new Map();
  for (const s of SPOTS) { const k = `${Math.floor(s.x / CELL)},${Math.floor(s.y / CELL)}`; if (!GRID.has(k)) GRID.set(k, []); GRID.get(k).push(s); }
  function nearSpots(x, y) {
    const out = [], cx = Math.floor(x / CELL), cy = Math.floor(y / CELL);
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) for (const s of GRID.get(`${cx + i},${cy + j}`) || []) out.push(s);
    return out;
  }
  // a quest's giver name: a camp gives by its id, a merchant by its id, everyone else by name
  const giverName = (s) => (s.camp || s.shop ? s.id : s.npc);
  function meditateStepAt(s) {
    for (const q of cat.quests) {
      const st = S.quests[q.key], step = Q.isActive(q, st) && q.steps[st.step];
      if (step && step.type === 'meditate' && step.site && (step.site === s.id || (step.site === 'citadel-shrine' && s.id === 'garden'))) return step;
    }
    return null;
  }
  function computeAction() {
    const P = ctx.P, x = P.x, y = P.z, now = Date.now(), here = ctx.room ? ctx.room() : null; // (the room you're in, or null)
    let best = null, bd = Infinity;
    for (const s of nearSpots(x, y)) { if ((s.room || null) !== here) continue; const d = Math.hypot(s.x - x, s.y - y); if (d <= s.r && d < bd) { bd = d; best = s; } }
    if (!here) for (const g of world.graves()) if (Math.hypot(g.x - x, g.y - y) <= 3) {
      const ok = world.canLoot(g, now);
      return { text: ok ? 'Press E to gather the pack' : world.graveWords(g, now), btn: '⚱️ Loot', run: () => (world.canLoot(g, Date.now()) ? loot(g) : ui.toast(world.graveWords(g, Date.now()))) };
    }
    if (!best) return null;
    const s = best;
    if (s.kind === 'npc') {
      const med = meditateStepAt(s);
      if (med && !Q.waitingOn(cat, giverName(s), S.quests, now).length) return { text: "Press E to meditate in the Sage's Garden", btn: '🕯️ Meditate', run: () => meditate({ id: med.site, x: s.x, y: s.y, region: 'citadel' }) };
      const mark = Q.markOf(cat, giverName(s), S.quests, S.levels, now), who = s.camp ? 'the camp' : (npcAt(s) && npcAt(s).name) || s.npc;
      return { text: `Press E to talk to ${Q.inSentence(who)}${mark === '!' ? ' · a quest' : mark === '?' ? ' · your quest' : ''}`, btn: '💬 Talk', run: () => talkTo({ ...s, giver: giverName(s) }) };
    }
    if (s.kind === 'node') {
      const sk = cat.skills.find((k) => k.id === s.skill), dep = ms(S.world.nodes[s.id]) > now, need = tierLevel(s.tier || 1);
      // (what you'd get, by the name your quest calls it: "gather a Yield Bloom", "gather a Neon Yield Bloom")
      const noun = (s.tier > 1 ? `${(cat.tiers[s.tier - 1] || {}).name} ` : '') + (sk.resource ? sk.resource.noun : sk.name);
      const verb = s.id.startsWith('post-') ? 'trade at the post' : s.skill === 'fishing' ? 'fish here' : s.skill === 'spirit' ? 'gather Inner Light' : `gather ${/^[aeiou]/i.test(noun) ? 'an' : 'a'} ${noun}`;
      return { text: dep ? `${noun}: used up, back soon` : `Press E to ${verb}${(S.levels[s.skill] || 1) < need ? ` · needs ${sk.name} ${need}` : ''}`, btn: `${sk.icon} ${sk.name}`, run: () => gatherAt(s) };
    }
    if (s.kind === 'beacon') { const b = S.world.beacons[s.id], live = b && ms(b.until) > now; return { text: live ? `${b.name || 'A hero'} holds this beacon${b.account === S.account ? ' (you)' : ''}: press E to relight it` : 'Press E to light the beacon', btn: '🔥 Light', run: () => world.light(s) }; }
    if (s.kind === 'shrine') return { text: 'Press E at the shrine', btn: '🕯️ Shrine', run: () => atShrine(s) };
    if (s.kind === 'waystone') return { text: 'Press E to use the waystone', btn: '🗿 Waystone', run: () => world.travelFrom(s) };
    if (s.kind === 'plot') { const p = S.world.plots[s.id]; return { text: !p ? 'Press E to plant' : p.account === S.account ? 'Press E to tend your crop' : "Press E to water someone's crop", btn: '🌱 Plot', run: () => atPlot(s) }; }
    if (s.kind === 'bridge') {
      const built = (S.world.structures || []).some((t) => t.kind === 'bridge' && (t.site === s.id || Math.hypot(t.x - s.x, t.y - s.y) < 2) && ms(t.until) > now);
      return built ? null : { text: 'Press E to mend the bridge', btn: '🌉 Mend', run: async () => { const p = world.buildPlan('bridge', s.x, s.y); if (!p.ok) return ui.toast(p.why); const r = await act('build', { kind: 'bridge', site: s.id }); if (r && r.ok !== false) ui.toast('The span holds'); } };
    }
    return null;
  }

  /* ---------- quest steps the server learns from where you stand: `reach` ---------- */
  const reached = new Map();
  function checkReach(now) {
    const P = ctx.P;
    for (const q of cat.quests) {
      const st = S.quests[q.key], step = Q.isActive(q, st) && q.steps[st.step];
      if (!step || step.type !== 'reach') continue;
      const spot = Q.reachSpot(step.site);
      if (!spot || Math.hypot(P.x - spot.x, P.z - spot.y) > spot.r) continue;
      if (now - (reached.get(step.site) || 0) < 8000) continue;
      reached.set(step.site, now);
      act('reach', { site: step.site }, { quiet: true }).then(async (r) => {
        if (!r || r.ok === false) return;
        ui.toast(`You reached ${spot.name}`);
        // the server may have moved the quest on already from your move frames (citadel.mjs onMove): then this answer
        // carries no quest, so ask for the land state again, and celebrate what finished meanwhile
        if (r.quest && Object.keys(r.quest).length) return;
        const was = { ...S.quests };
        await refresh();
        for (const [k, st] of Object.entries(S.quests)) if (st && st.done && !(was[k] && was[k].done)) questDone(cat.quests.find((q) => q.key === k));
      });
    }
  }

  /* ---------- the HUD, the givers' marks ---------- */
  const payOf = (key) => { const w = cat.quests.find((q) => q.key === key)?.rewards; return w ? [w.xp && `+${Object.values(w.xp).reduce((a, n) => a + n, 0).toLocaleString('en-US')} XP`, w.points && `${w.points} talent${w.points > 1 ? 's' : ''}`, w.items?.length && `${w.items.length} item${w.items.length > 1 ? 's' : ''}`].filter(Boolean).join(' · ') : ''; };
  let hudAt = 0, region = null, wasSafe = true, padPrev = false, trackedKey = null;
  /** Your hero's level (your best skill's), how far along the next one is, and what the quest you're on pays. */
  function heroNow() {
    const [id] = Object.entries(S.xp).sort((a, b) => b[1] - a[1])[0] || [], p = progress(S.xp[id] || 0, cat.xp), s = cat.skills.find((k) => k.id === id);
    return { level: Q.heroLevel(S.levels), pct: p.pct, skill: s && S.xp[id] ? s.name : '' };
  }
  function hudTick(now) {
    const P = ctx.P, r = regionAt(P.x, P.z), safe = isSafe(P.x, P.z), pvp = !safe && isPvp(P.x, P.z);
    if (r !== region) { region = r; spirit.enter(r); if (art && typeof art.setRegion === 'function') try { art.setRegion(r); } catch (e) {} }
    if (safe !== wasSafe) { wasSafe = safe; ui.toast(safe ? 'Inside the walls: safe' : 'Past the walls: your pack is at risk'); vault.renderBag(); }
    const reg = cat.regions.find((k) => k.id === r) || { name: r, levels: [1, 1] };
    const G = ctx.guide && ctx.guide.goal();
    const tracked = G ? { key: `${G.key}`, name: G.chapter ? `Chapter ${G.chapter}/${G.of} · ${G.sub}` : G.sub, step: G.title, count: G.count ? G.count.join('/') : '', pay: payOf(G.key) } : Q.trackedLine(S, Date.now()), tk = tracked ? `${tracked.key}|${tracked.step}|${tracked.count}` : '';
    ui.hud({ name: reg.name, levels: reg.levels, state: safe ? 'safe' : pvp ? 'pvp' : 'danger', noise: r === 'citadel' ? null : world.noiseAt(r), tracked, hero: heroNow(), lean: !!document.querySelector('.hud-obj-loop')?.getClientRects().length });
    if (tk !== trackedKey) { trackedKey = tk; loopChanged(); } // (the game's HUD row follows it)
  }
  const TAG_R = 70; // m: the givers' marks show this far off (the town is the Universe's size: its streets are long)
  function markTags() {
    const P = ctx.P, now = Date.now(), here = ctx.room ? ctx.room() : null;
    for (const s of SPOTS) {
      if (s.kind !== 'npc') continue;
      const door = s.room && !here; // a keeper inside, seen from the street: its mark over its door
      if (!door && (s.room || null) !== here) continue;
      const [tx, ty] = door ? ROOM_BY_ID.get(s.room).door : [s.x, s.y];
      if (Math.abs(tx - P.x) > TAG_R || Math.abs(ty - P.z) > TAG_R) continue;
      const mark = Q.markOf(cat, giverName(s), S.quests, S.levels, now), d = Math.hypot(tx - P.x, ty - P.z);
      if (!door && ctx.npcs && ctx.npcs.mark(s.id, mark)) continue; // (a Universe NPC there wears its mark on its nameplate)
      if (!mark && (door || d > 22 || !s.camp)) continue; // a building's own sign names it: a tag only for a quest mark or a camp
      ui.tag(`n:${s.id}`, `${mark ? `<span class="mk${mark === '?' ? ' q' : ''}">${mark}</span>` : ''}${esc(s.camp ? 'Camp' : s.npc)}`, tx, door ? 5.5 : 3, ty, 'giver');
    }
  }
  function pollMenuPad() {
    const list = navigator.getGamepads ? navigator.getGamepads() : null;
    let gp = null;
    if (list) for (const g of list) if (g && g.connected) { gp = g; break; }
    const on = !!(gp && gp.buttons[8] && gp.buttons[8].pressed);
    if (on && !padPrev && !games.active()) { if (ui.sheetOpen('menu')) ui.closeSheet(); else if (!ctx.modalOpen() || holders.size) openMenu(); }
    padPrev = on;
  }

  /* ---------- the bag: main.js draws it; the pack and Vault go on top whenever it opens ---------- */
  let bagWas = false;
  function bagTick() {
    const bp = document.getElementById('bagPanel'), open = !!bp && !bp.hidden;
    if (open && !bagWas) vault.renderBag();
    bagWas = open;
  }

  vault.renderBag();

  /* ---------- the words a room's station carries (rooms-3d.js): the job on order, a lesson, or where to order ---------- */
  const ORDER_WITH = { vault: 'the Vault Keeper takes deposits', forge: 'pick a recipe at the bench', tavern: 'the Tavern Keeper takes your dish', exchange: 'the Exchange Clerk takes orders' };
  const FIRST = new Set(Object.values(JOBS).map((J) => J.steps[0])); // (a job's first station: where a practice run begins)
  const memo = { st: null, job: null, lesson: null, counter: null, note: null }; // (asked every frame: worked out on a change only)
  function stationNote(st) {
    const j = S.job;
    if (memo.st === st && memo.job === j && memo.lesson === S.lesson && memo.counter === S.counter) return memo.note;
    Object.assign(memo, { st, job: j, lesson: S.lesson, counter: S.counter });
    if (j && j.room === st.room) return (memo.note = vault.jobWords(j));
    if (st.room === 'vault' && Object.keys(S.counter).length) return (memo.note = `carry out ${vault.listOf(S.counter)}`);
    if (S.lesson && LESSON_AT[S.lesson.skill] === st.id) return (memo.note = `the lesson: ${S.lesson.title}`);
    return (memo.note = FIRST.has(st.kind) && ORDER_WITH[st.room] ? `a practice run: ${ORDER_WITH[st.room]}` : null);
  }

  /* ---------- combat (builder D's ctx.combat): Noise, bosses, talents and the hero's stats come from here; falls and
     loot go through this page's act so the pack, the graves and the quests move with them ---------- */
  const C = ctx.combat;
  let statSig = '';
  function syncCombat() {
    if (!C) return;
    const fx = effects(cat, S.talents), gear = vault.gearStats() || {};
    for (const k of Object.keys(C.talents)) delete C.talents[k];
    Object.assign(C.talents, fx);
    const sig = JSON.stringify([S.levels, gear, fx]);
    if (sig === statSig) return;
    const first = !statSig;
    statSig = sig;
    C.setStats(C.CM.heroStats(C.baseStats(), { gear, levels: S.levels, talents: fx, perLevel: cat.rules.combat.perLevel }));
    if (first) ctx.setHp(ctx.stats().hp); // arrive whole: the levels' health counts from the start
  }
  if (C) {
    C.noise = (region) => world.noiseAt(region);
    C.bossDown = (region) => { const b = S.world.bosses && S.world.bosses[region]; return !!b && !b.alive && (!b.until || b.until > Date.now()); };
    const tile = (v) => Math.round(v * 10) / 10;
    const through = async (name, fields) => { const r = await net.act(name, fields); applyResult(r || {}); sys.emit('act', { name, fields, r }); return r; };
    C.net.die = (x, y, by) => through('die', { x: tile(x), y: tile(y), ...(by ? { by } : {}) });
    C.net.loot = (grave) => through('loot', { grave });
    syncCombat();
  }
  // a first visit: what this place is, in three lines, and the way to the first thing to do
  const SEEN = 'sendlands.welcome';
  let seen = true;
  try { seen = !!localStorage.getItem(SEEN); } catch (e) {}
  if (!S.tracked && !S.quests.flame && !seen) setTimeout(async () => {
    try { localStorage.setItem(SEEN, '1'); } catch (e) {}
    await ui.showCard({ cls: 'welcome', kicker: 'Welcome, hero', title: 'The Sendlands', html: `<ul class="cit-steps"><li><b>✨ Follow the light.</b> It always stands at your next step.</li><li><b>⭐ Everything levels you up:</b> fighting, fishing, farming, building.</li><li><b>🏦 Bank what you find.</b> Only the Citadel is safe.</li></ul>`, button: 'Show me the way' });
    if (ctx.guide) ctx.guide.point();
  }, 1800);

  const api = {
    update(dt, now) {
      if (now - (api.statAt || 0) > 500) { api.statAt = now; syncCombat(); }
      games.update(dt, now);
      ui.update();
      world.update(dt, now);
      spirit.update(dt, now);
      markTags();
      ui.sweepTags();
      bagTick();
      pollMenuPad();
      if (now - hudAt > 200) { hudAt = now; hudTick(now); checkReach(now); maybeSave(now); }
    },
    // the land's one kill report (monsters.js leaves it to this): m.type is the catalogue key, m.dmgLog the damage mix
    onKill(m) {
      world.onKill(m.x, m.z);
      const key = m.citadel || m.type, mon = cat.monsters.find((k) => k.key === key);
      if (!mon || m.add) return; // a boss's summoned adds pay nothing on their own
      const hp = (m.cfg && m.cfg.hp) || mon.hp;
      act('kill', { monster: mon.key, x: Math.round(m.x * 10) / 10, y: Math.round(m.z * 10) / 10, dmg: m.dmgLog || { melee: hp, magic: 0, blocked: 0 } }, { quiet: true });
    },
    action() {
      if (games.active() || ui.holding()) return null;
      return computeAction();
    },
    act, open, levels: () => ({ ...S.levels }), xp: () => ({ ...S.xp }), fx: () => effects(cat, S.talents),
    job: () => S.job, stationNote,
    worn: () => vault.worn(), gearStats: () => vault.gearStats(),
    wornLook: () => Object.fromEntries(vault.worn().map((it) => [it.slot, vault.lookOf(it)]).filter(([, v]) => v)),
    region: () => region, noise: (r) => world.noiseAt(r || region), world: () => S.world, pack: () => ({ ...S.pack }),
    state: () => S, games, ui, quests: Q, refresh,
  };
  window.__citadel = api; // tests and screenshots
  return api;
}
