// Playtest steps for /citadel on the Universe's engine (land mode: js/meta/land/), the port of the realm engine's quest playtest
// to the real server (game/meta/citadel.mjs, started with CITADEL_TRUST_MOVES=1 so a test may teleport): as a fresh
// Send ID (signup-steps.js first), the first two main quests end to end through the land's own UI (The Flame Within:
// the Sage, the lesson learned by doing at the breathing stones, a meditation; Seeds of Patience: the Farming Guild in
// its workshop under the booth, its lesson learned at the seed tray, five Yield Blooms tended on the beat, three Doubt
// Slugs, the Meadows shrine), the HUD and the minimap, and every sheet once for the screenshots (the Menu's land section
// and its map too). A lesson is read and then learned by its drill (realm/citadel/rooms.js LESSON_AT): the drill's
// station worked where it stands, at its pace (meta.landRooms.workAt: its play ending as its last good tap would).
//   node game/tools/playtest.mjs --url http://127.0.0.1:4877/world --script game/tools/signup-steps.js \
//     --then /citadel --then-script game/tools/citadel-quest-steps.js --shots <dir> [--width 390 --height 844]
const out = { steps: [] };
const log = (s) => out.steps.push(s);
try {
await until(() => window.meta && window.meta.landReady, 60000);
await meta.landReady;
const host = await until(() => meta.landHost, 30000);
if (!host) throw new Error('the land systems never started');
const rooms = await until(() => meta.landRooms, 30000);
const C = host.sys, S = C.state(), cat = S.cat, P = meta.player.pos;
await until(() => host.presence.open, 15000); // the realm socket: the server sees where you are from its move frames
out.signedIn = !S.guest && host.presence.open;
const hudMod = await import('/js/engine/hud.js');
const closeAppSheets = () => { try { hudMod.closeSheet(true); } catch (e) {} };
await sleep(800);
closeAppSheets();
const skip = await until(() => [...document.querySelectorAll('button')].find((b) => /^Skip$/.test(b.textContent.trim())), 3000);
if (skip) skip.click(); // (the story's box)
// the land's foes hold still while the quests are walked (monsters.js pause/clear: the fight has its own playtest)
host.fight.land.foes?.pause?.(true);
host.fight.land.foes?.clear?.();
const geo = await import('/realm/citadel/geo.js');
const R = await import('/realm/citadel/rooms.js');
const acts = [];
const realFetch = window.fetch;
window.fetch = (u, o) => {
  if (!(/\/citadel\/act/.test(String(u)) && o && o.body)) return realFetch(u, o);
  let rec = null;
  try { acts.push((rec = JSON.parse(o.body))); } catch (e) {}
  return realFetch(u, o).then((r) => { if (rec) r.clone().json().then((j) => (rec.res = { status: r.status, error: j.error, quest: j.quest, learned: j.learned }), () => {}); return r; });
};
const dialog = (re, ms = 8000) => until(() => { const d = document.querySelector('.cit-dialog'); return d && (!re || re.test(d.innerText)) && d; }, ms);
async function choose(re, pick) {
  const d = await dialog(re);
  if (!d) throw new Error(`no dialogue ${re}`);
  const b = [...d.querySelectorAll('button')].find((x) => pick.test(x.textContent));
  if (!b) throw new Error(`no choice ${pick} in "${d.innerText.slice(0, 120)}"`);
  b.click();
  await sleep(300);
}
async function cardGo(re) {
  const c = await until(() => { const k = document.querySelector('.cit-card:not(.quiz):not(.out)'); return k && (!re || re.test(k.innerText)) && k; }, 8000);
  if (!c) throw new Error(`no card ${re}`);
  c.querySelector('.cit-go').click();
  await sleep(300);
}
const at = (x, y) => { host.ctx.tp(x, y); return sleep(1000); }; // (a moment for the move frame: the server checks where it saw you; in a room, onto its floor)
// a room: in by its door, out by its mat (js/meta/land/rooms-3d.js)
async function enter(id) {
  await at(...R.toWorld(R.ROOM_BY_ID.get(id), 0, -1.6));
  await rooms.enter(id);
  if (!(await until(() => rooms.inside() === id, 8000))) throw new Error(`couldn't go into ${id}`);
  await sleep(600);
}
async function leave() {
  if (!rooms.inside()) return;
  await at(...R.toWorld(R.ROOM_BY_ID.get(rooms.inside()), 0, 1.2));
  await rooms.leave();
  await until(() => !rooms.inside(), 6000);
  await sleep(400);
}
/** A station worked where it stands: its play's end, the server's answer. */
async function work(id) {
  const st = R.STATION_BY_ID.get(id);
  await at(st.x, st.y);
  const r = await rooms.workAt(id);
  if (!r || r.ok === false) throw new Error(`${id}: ${(r && r.error) || 'no answer'}`);
  return r;
}
/** A lesson read (its card's "To the drill"), then learned by working its drill's stations: the learn act's answer. */
async function learnByDoing(lessonId, stations) {
  const c = await until(() => { const k = document.querySelector('.cit-card:not(.quiz):not(.out)'); return k && /by doing/.test(k.innerText) && k; }, 8000);
  if (!c) throw new Error(`no lesson card for ${lessonId}`);
  out.quizShown = Boolean(document.querySelector('.cit-card.quiz'));
  c.querySelector('.cit-go').click();
  await sleep(400);
  for (const id of stations) await work(id);
  const a = await until(() => { const x = acts.filter((k) => k.act === 'learn' && k.lesson === lessonId).pop(); return x && x.res && x; }, 10000);
  (out.lessons ??= []).push({ lesson: lessonId, drill: a ? a.drill : null, ...(a ? a.res : { missing: true }) });
  return a;
}
/** Talk to whoever serves at `anchor` (inside its room: stand in front of them) and press Use. */
async function talkIn(anchor) {
  const [x, y] = R.SERVED.get(anchor) ?? geo.ANCHORS[anchor].at, room = R.roomAt(x, y);
  await at(...(room ? R.toWorld(room, ...R.toLocal(room, x, y).map((v, i) => (i ? v - 1.5 : v))) : [x + 1.5, y]));
  return actionText();
}
const prompt = () => document.querySelector('.meta-prompt.on')?.innerText?.trim() ?? '';
const actionText = () => (C.action() || {}).text || '';
const run = () => { const a = C.action(); if (!a) throw new Error(`nothing to do at ${P.x.toFixed(1)}, ${P.z.toFixed(1)}`); a.run(); };
const questOf = (k) => S.quests[k] || {};
// (as a real key comes: at the page, through the window's capture listeners first, the world's controls among them)
const keyDown = (code) => document.body.dispatchEvent(new KeyboardEvent('keydown', { code, key: code === 'Escape' ? 'Escape' : code.replace(/^Key/, '').toLowerCase(), bubbles: true, cancelable: true }));

// ——— the HUD inside the walls ———
await at(geo.ANCHORS.garden.at[0] + 3, geo.ANCHORS.garden.at[1]);
await sleep(600);
out.hud = { region: text('.meta-minimap-name'), card: text('#citHud'), mark: text('.cit-tag.giver'), prompt: prompt() };
await shot('01-citadel-hud');

// ——— The Flame Within ———
out.sageAction = actionText();
run();
await choose(/Every hero who comes/, /Accept/);
await cardGo(/The Flame Within/); // the chapter card
log('flame: accepted, chapter card');
await choose(/Every hero who comes|came back/, /Okay/); // the talk step
await choose(/Sit with me/, /Listen/);
await shot('02-lesson-card');
// the Sage's lesson is learned at the breathing stones (the garden's hedge pruned first)
await learnByDoing('spirit.1', ['garden:prune', 'garden:stones']);
await shot('03-stones');
await until(() => questOf('flame').step === 2, 6000);
log(`flame: step ${questOf('flame').step} after the breathing stones`);
await at(geo.ANCHORS.garden.at[0] + 3, geo.ANCHORS.garden.at[1]); // (back to the Sage)
await sleep(400);
out.meditateAction = actionText();
run();
const g = await until(() => C.games.state(), 5000);
if (!g || g.kind !== 'spirit') throw new Error('no breath game');
await until(() => C.games.state() && C.games.state().t >= C.games.state().tIn, 4000);
C.games.input('press');
await shot('04-breath');
await until(() => !C.games.state() || C.games.state().t >= C.games.state().tOut, 6000);
C.games.input('release');
await until(() => questOf('flame').done, 9000);
log(`flame: done=${!!questOf('flame').done}`);
await cardGo(/Quest complete/i);
await sleep(300);

// ——— Seeds of Patience: the Farming Guild's master is in its workshop, under the booth ———
await enter('guild_farming');
out.guildAction = await talkIn('tutor_farming');
run();
await choose(/Doubt Slugs chew/, /Accept/);
await cardGo(/Seeds of Patience/);
await shot('05-chapter-patience');
await choose(/Doubt Slugs|came back/, /Okay/);
await choose(/Sit with me/, /Listen/);
await learnByDoing('farming.1', ['guild_farming:drill']); // (the seed tray)
await shot('05b-seed-tray');
await until(() => questOf('patience').step === 2, 6000);
log(`patience: step ${questOf('patience').step} after the seed tray`);
await leave();
// five wild Yield Blooms, tended on the beat (a tended bloom rests a while for everyone: five different ones)
const { ms } = await import('/realm/citadel/world.js');
const blooms = geo.SITES.nodes.filter((n) => n.skill === 'farming' && n.tier === 1 && ms(S.world.nodes[n.id]) <= Date.now()).sort((a, b) => Math.hypot(a.x - geo.LAND.center[0], a.y - geo.LAND.center[1]) - Math.hypot(b.x - geo.LAND.center[0], b.y - geo.LAND.center[1])).slice(0, 5); // (the nearest the Citadel)
const qualities = [];
for (let i = 0; i < 5; i++) {
  await at(blooms[i].x + 1, blooms[i].y);
  if (!i) out.bloomAction = actionText(), out.bloomPrompt = prompt();
  await sleep(2900); // the skill's action time between gathers
  let game = null;
  for (let k = 0; k < 6 && !game; k++) { run(); game = await until(() => C.games.state(), 1500); } // ("Steady": the last gather's time not up yet)
  if (!game) throw new Error(`no tend game: ${[...document.querySelectorAll('#toast-zone .toast')].map((t) => t.innerText).join(' | ')}`);
  let beat = -1;
  while (C.games.state()) {
    const st = C.games.state();
    if (st.beat !== beat && Math.abs(st.r - 0.35) < 0.05) { beat = st.beat; C.games.input('press'); if (i === 0 && beat === 1) await shot('06-tend'); }
    await sleep(8);
  }
  await sleep(600);
  const last = acts.filter((a) => a.act === 'gather').pop();
  qualities.push(last ? last.quality : null);
}
out.tendQualities = qualities;
log(`patience: step ${questOf('patience').step}, count ${questOf('patience').counts} after tending`);
const bloom = blooms[0];
await at(bloom.x + 2, bloom.y + 1);
for (let i = 0; i < 3; i++) { C.onKill({ type: 'doubt_slug', x: bloom.x + 2, z: bloom.y + 1 }); await sleep(400); } // (as the combat layer reports a kill)
await until(() => questOf('patience').step === 4, 6000);
log(`patience: step ${questOf('patience').step} after three slugs`);
const sh = geo.SITE_BY_ID.get('meadows-shrine');
await at(sh.x + 1, sh.y + 1);
await until(() => questOf('patience').done, 8000);
if (!questOf('patience').done) out.reachDebug = { pos: [P.x, P.z], shrine: [sh.x, sh.y], spot: (await import('/realm/citadel/quests.js')).reachSpot?.((cat.quests.find((q) => q.key === 'patience').steps[questOf('patience').step] || {}).site), st: questOf('patience'), acts: acts.slice(-4) };
log(`patience: done=${!!questOf('patience').done}`);
out.hudOutside = { region: text('.meta-minimap-name'), card: text('#citHud') };
await shot('07-meadows-done');
await cardGo(/Quest complete/i).catch(() => {});

// ——— the sheets: K, J, the land's menu, the pack (B), the build wheel (G), Esc ———
closeAppSheets();
await sleep(300);
keyDown('KeyK');
await until(() => document.querySelector('[data-sheet="skills"]'), 3000);
await sleep(300);
await shot('08-skills');
document.querySelector('[data-skill="farming"]').click();
await sleep(200);
await shot('09-talents');
keyDown('KeyJ');
await until(() => document.querySelector('[data-sheet="quests"]'), 3000);
await sleep(300);
await shot('10-quests');
C.open('menu');
await sleep(300);
await shot('11-land-menu');
keyDown('KeyB');
await until(() => document.querySelector('[data-sheet="bag"] .cit-bag'), 3000);
await sleep(400);
out.bag = text('[data-sheet="bag"]');
await shot('12-bag');
keyDown('Escape');
await sleep(200);
out.escClosedSheet = !document.querySelector('.cit-sheet');
keyDown('KeyG');
await until(() => document.querySelector('.cit-radial'), 3000);
out.radial = [...document.querySelectorAll('.cit-radial [data-id]')].map((b) => b.dataset.id + (b.classList.contains('no') ? ':no' : ':ok'));
await shot('13-build');
keyDown('Escape');
await sleep(250);
out.escClosedRadial = !document.querySelector('.cit-radial');

// ——— the Universe's Menu: the land's section and its map (M) ———
keyDown('KeyM');
await until(() => document.querySelector('.meta-menu.open .meta-land-map canvas'), 4000);
await sleep(600);
out.menuLand = [...document.querySelectorAll('.meta-land-menu [data-feature]')].map((b) => b.dataset.feature);
await shot('14-menu-map');
document.querySelector('.meta-land-menu [data-feature="land:legends"]').click();
await until(() => document.querySelector('.cit-board'), 5000);
await shot('15-legends');
C.ui.closeSheet();
out.minimap = { layers: true, name: text('.meta-minimap-name') };
out.frames = meta.stats().fps;
out.quests = { flame: questOf('flame'), patience: questOf('patience') };
out.levels = { spirit: S.levels.spirit, farming: S.levels.farming, attack: S.levels.attack };
out.pos = meta.stats().pos;
window.fetch = realFetch;
} catch (e) { out.error = String(e && e.stack || e).slice(0, 500); out.at = out.steps.slice(-1)[0]; try { window.__shot('zz-error'); } catch (x) {} await sleep(1500); }
return out;
