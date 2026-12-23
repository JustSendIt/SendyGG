// A playtest tour of every building of the Sendlands (tools/playtest.mjs, the page at /citadel, a signed-in Send ID:
// js/meta/land/rooms-3d.js, realm/citadel/rooms.js). Each room in turn: walk to its door, go in, a screenshot, the
// draw calls, triangles, frame times (median and p95 of 60) and how many NPCs are about, then out again. The open
// rooms (the Sage's Garden, Barter Row, the Shrine of Return) the same from where they stand. And four real loops,
// worked station by station as the plays end (meta.landRooms.workAt: where you stand, in order, each station's pace):
//   - the Vault: one item banked (its sheet puts it on order; counter, dial, box wall: the server banks on the wall);
//   - the Forge: one recipe forged (its bench's sheet, then bellows, anvil, quench and the armsman's rack);
//   - the Hall of Legends: the trial run, gate to bell through its three arches (each taken as you go through, no
//     sooner than its lane can be run), and its time on the board (the "Trial time" tab);
//   - a guild's workshop: a lesson read with its master and learned by the drill.
// What the forge's recipe needs is gathered first if the pack lacks it (its nodes, a Doubt Slug for a Glitch Core).
//
// The server judges every move (game/meta/citadel.mjs): a position from far away is a jump, taken at most once a
// minute and holding acts 3 s after, and a hero's first position on a page is that jump. So the tour walks the town in
// short steps (as fast as a hero flies, never faster), and jumps out to the far trading posts and gathering spots no
// sooner than a minute apart. On a server started with CITADEL_TRUST_MOVES=1, add ?trust to the page's URL: it then
// teleports freely. A long run: give it the time.
//   node game/tools/playtest.mjs --url http://127.0.0.1:4877/world --script game/tools/signup-steps.js \
//     --then /citadel --then-script game/tools/citadel-rooms-steps.js --shots <dir> --timeout 2400000
const out = { rooms: [], loops: {}, steps: [] };
const log = (s) => out.steps.push(s);
try {
  const TRUSTED = /[?&]trust\b/.test(location.search);
  await until(() => window.meta && window.meta.landReady, 90000);
  await meta.landReady;
  const host = await until(() => meta.landHost, 60000);
  const rooms = await until(() => meta.landRooms, 30000);
  if (!host || !rooms) throw new Error('the land systems never started');
  const C = host.sys, S = C.state(), cat = S.cat, P = meta.player.pos;
  await until(() => host.presence.open, 15000);
  out.signedIn = !S.guest;
  const arrived = performance.now(); // (the page's first position: the server took it as a jump)
  try { (await import('/js/engine/hud.js')).closeSheet(true); } catch (e) {}
  const skip = await until(() => [...document.querySelectorAll('button')].find((b) => /^Skip$/.test(b.textContent.trim())), 2000);
  if (skip) skip.click();
  host.fight.land.foes?.pause?.(true);
  host.fight.land.foes?.clear?.();
  meta.daynight?.setClock?.({ hour: 13.5 });
  const geo = await import('/realm/citadel/geo.js');
  const R = await import('/realm/citadel/rooms.js');
  const { ms } = await import('/realm/citadel/world.js');
  // every act and the server's answer to it
  const acts = [];
  const realFetch = window.fetch;
  window.fetch = (u, o) => {
    if (!(/\/citadel\/act/.test(String(u)) && o && o.body)) return realFetch(u, o);
    let rec = null;
    try { acts.push((rec = JSON.parse(o.body))); } catch (e) {}
    return realFetch(u, o).then((r) => { if (rec) r.clone().json().then((j) => (rec.res = { status: r.status, error: j.error, job: j.job, trial: j.trial, learned: j.learned, quest: j.quest }), () => {}); return r; });
  };
  const lastAct = (name) => acts.filter((a) => a.act === name).pop();
  const toasts = () => [...document.querySelectorAll('#toast-zone .toast')].map((t) => t.innerText).join(' | ');
  const sheet = (id) => document.querySelector(`[data-sheet="${id}"]`);

  /* ---------- getting about as the server allows ---------- */
  const STEP = 6, STEP_MS = 260; // m a step, and its pace: 23 m/s, under a hero's fastest (40 m/s, citadel.mjs moveSpeed)
  const GLIDE_MAX = 450; // m: further than this is a jump
  let jumped = arrived;
  async function go(x, z) {
    const d = Math.hypot(x - P.x, z - P.z);
    if (d < 0.3) return;
    if (TRUSTED || d > GLIDE_MAX) {
      if (!TRUSTED) {
        const wait = jumped + 61000 - performance.now();
        if (wait > 0) { log(`waiting ${Math.ceil(wait / 1000)} s to jump`); await sleep(wait); }
        await sleep(1700); // (a jump is taken from standing: no frame in the last 1.5 s)
      }
      host.ctx.tp(x, z);
      jumped = performance.now();
      await sleep(TRUSTED ? 900 : 2000);
      if (!TRUSTED) { host.presence.flush(); await sleep(2200); } // (acts are held 3 s after a jump)
      return;
    }
    const x0 = P.x, z0 = P.z, n = Math.ceil(d / STEP);
    for (let i = 1; i <= n; i++) { host.ctx.tp(x0 + ((x - x0) * i) / n, z0 + ((z - z0) * i) / n); await sleep(STEP_MS); }
    await sleep(500);
  }
  if (!TRUSTED) await sleep(Math.max(0, arrived + 3600 - performance.now())); // (the arrival's hold)

  /* ---------- measuring ---------- */
  const frames = (n) => new Promise((r) => { let k = 0; const f = () => (++k >= n ? r() : requestAnimationFrame(f)); requestAnimationFrame(f); });
  const timing = async () => { const t = []; let last = performance.now(); for (let i = 0; i < 60; i++) { await frames(1); const now = performance.now(); t.push(now - last); last = now; } t.sort((a, b) => a - b); return { med: +t[30].toFixed(1), p95: +t[57].toFixed(1) }; };
  const npcCount = () => { let n = 0; meta.entities?.each?.((e, id) => { if (String(id).startsWith('npc:')) n++; }); return n; };
  async function measure(name, extra = {}) {
    await frames(40);
    const frame = await timing(), st = meta.stats();
    await shot(name);
    const row = { name, calls: st.scene.calls, tris: st.scene.triangles, frame, npcs: npcCount(), ...extra };
    out.rooms.push(row);
    return row;
  }

  /* ---------- rooms ---------- */
  const door = (room) => R.toWorld(room, 0, -1.6); // (just outside its door)
  async function enter(id) {
    const room = R.ROOM_BY_ID.get(id);
    await go(...door(room));
    await rooms.enter(id);
    if (!(await until(() => rooms.inside() === id, 8000))) throw new Error(`couldn't go into ${id}`);
    await sleep(600);
    return room;
  }
  async function leave() {
    if (!rooms.inside()) return;
    const room = R.ROOM_BY_ID.get(rooms.inside());
    await go(...R.toWorld(room, 0, 1.2)); // (the mat)
    await rooms.leave();
    await until(() => !rooms.inside(), 6000);
    await sleep(500);
  }
  /** Get to (x, z) and stay: a hazard of the trial's gauntlet knocks you back to its gate (the art's, on your screen
   *  only: the server's position follows the steps), so try again till you stand there. */
  async function reach(x, z, r = 1) {
    for (let k = 0; k < 5; k++) {
      await go(x, z);
      if (Math.hypot(P.x - x, P.z - z) <= r) return true;
      await sleep(1200);
    }
    return false;
  }
  /** Stand at a station (glided to) and finish its play: the server's answer. */
  async function work(id) {
    const st = R.STATION_BY_ID.get(id);
    await reach(st.x, st.y, st.r * 0.8);
    const r = await rooms.workAt(id);
    if (!r || r.ok === false) throw new Error(`${id}: ${(r && r.error) || 'no answer'}`);
    return r;
  }
  /** What the land shows that holds you still (a quest's "Quest complete" card, which comes 900 ms after its last step and
   *  stays till you go on; a dialogue; a sheet): dismissed as a player would, before pressing Use again (the Use button
   *  does nothing while one is up: index.js action()). */
  async function clearUi() {
    for (let k = 0; k < 5 && C.ui.holding(); k++) {
      const card = document.querySelector('.cit-card:not(.out)'), dlg = document.querySelector('.cit-dialog');
      if (card && card.querySelector('.cit-go')) { (out.cards ??= []).push(card.innerText.replace(/\s+/g, ' ').slice(0, 60)); card.querySelector('.cit-go').click(); }
      else if (dlg) [...dlg.querySelectorAll('button')].pop()?.click();
      else C.ui.closeSheet();
      await sleep(400);
    }
  }
  /** Talk to whoever serves at `anchor` (inside its room, or at its spot): stand in front of them and press Use. */
  async function talk(anchor) {
    const [x, y] = R.SERVED.get(anchor) ?? geo.ANCHORS[anchor].at, room = R.roomAt(x, y);
    const [fx, fy] = room ? R.toWorld(room, ...R.toLocal(room, x, y).map((v, i) => (i ? v - 1.5 : v))) : [x + 1.5, y];
    await go(fx, fy);
    await sleep(400);
    await clearUi();
    const a = C.action();
    if (!a) throw new Error(`nobody to talk to at ${anchor} (${C.ui.holding() ? 'something on screen holds you' : 'no one in reach'})`);
    a.run();
    await sleep(500);
  }
  /** The keeper's sheet: straight away, or through a word with them first (a Universe NPC there: its choice `pick`; a
   *  daily they offer is taken, then they're asked again). */
  async function sheetFrom(anchor, id, pick) {
    for (let k = 0; k < 3 && !sheet(id); k++) {
      await talk(anchor);
      const el = await until(() => sheet(id) || document.querySelector('.cit-dialog'), 4000);
      if (!el || sheet(id)) break;
      const bs = [...el.querySelectorAll('button')], b = bs.find((x) => pick.test(x.textContent.trim())) || bs.find((x) => /^Accept/.test(x.textContent.trim()));
      if (!b) throw new Error(`no ${pick} from ${anchor}: "${el.innerText.slice(0, 120)}"`);
      b.click();
      await sleep(600);
      const card = document.querySelector('.cit-card:not(.quiz):not(.out)'); // (a quest's chapter card)
      if (card) { card.querySelector('.cit-go')?.click(); await sleep(300); }
    }
    if (!(await until(() => sheet(id), 5000))) throw new Error(`no ${id} sheet from ${anchor}`);
    await sleep(300);
    return sheet(id);
  }

  /* ---------- the Vault: one item banked by hand ---------- */
  async function vaultLoop() {
    const pack = Object.entries(S.pack).filter(([k, n]) => n > 0 && !/^citadel_writ|^ascendant/.test(k));
    if (!pack.length) return { skipped: 'the pack is empty' };
    const [key] = pack[0], heldBefore = S.held[key] || 0;
    await enter('vault');
    await sheetFrom('vault', 'vault', /Open the Vault/);
    for (const el of sheet('vault').querySelectorAll('[data-bn]')) el.value = el.dataset.bn === key ? '1' : '0';
    sheet('vault').querySelector('[data-bank]').click();
    if (!(await until(() => S.job && S.job.job === 'bank', 5000))) throw new Error(`no bank job: ${toasts()}`);
    await work('vault:counter');
    await work('vault:dial');
    const r = await work('vault:shelf');
    await shot('loop-vault-banked');
    await leave();
    await until(() => (S.held[key] || 0) > heldBefore, 30000); // (minted: the server's refresh a moment later)
    return { item: key, job: r.job, heldBefore, heldAfter: S.held[key] || 0 };
  }

  /* ---------- the Forge: one recipe, by hand ---------- */
  const lv = (s) => S.levels[s] || 1;
  const short = (inputs) => inputs.map(([k, n]) => [k, Math.max(0, n - (S.pack[k] || 0))]).filter(([, n]) => n > 0);
  /** What a recipe still needs: gathered at its nodes (nearest the Citadel first), a Glitch Core from a Doubt Slug. */
  async function stock(inputs) {
    const [CX, CY] = geo.LAND.center;
    for (const [key, need] of short(inputs)) {
      if (/^core_1$/.test(key)) {
        const mon = cat.monsters.find((m) => !m.boss && m.drop.core === 1 && m.region === 'meadows') ?? cat.monsters.find((m) => !m.boss && m.drop.core === 1);
        const camp = geo.SITES.camps.filter((s) => s.region === mon.region).sort((a, b) => Math.hypot(a.x - CX, a.y - CY) - Math.hypot(b.x - CX, b.y - CY))[0];
        await go(camp.x + 2, camp.y + 2);
        for (let i = 0; i < 6 && (S.pack[key] || 0) < need; i++) { C.onKill({ type: mon.key, x: P.x, z: P.z }); await sleep(700); }
        continue;
      }
      const [skill] = key.split('_');
      const nodes = geo.SITES.nodes.filter((n) => n.skill === skill && n.tier === 1 && ms(S.world.nodes[n.id]) <= Date.now()).sort((a, b) => Math.hypot(a.x - CX, a.y - CY) - Math.hypot(b.x - CX, b.y - CY));
      const gap = ((cat.skills.find((s) => s.id === skill) || {}).actionSecs || [3])[0] * 1000 + 300;
      for (const n of nodes) {
        if ((S.pack[key] || 0) >= need) break;
        await go(n.x + 1, n.y);
        const r = await C.act('gather', { node: n.id, quality: 1 }, { quiet: true });
        if (!r || r.ok === false) log(`gather ${n.id}: ${r && r.error}`);
        await sleep(gap);
      }
    }
    return short(inputs);
  }
  async function forgeLoop() {
    const list = cat.recipes.filter((r) => r.station === 'forge' && r.level <= lv(r.skill)).sort((a, b) => short(a.inputs).reduce((s, [, n]) => s + n, 0) - short(b.inputs).reduce((s, [, n]) => s + n, 0));
    const rec = list[0];
    if (!rec) return { skipped: 'no recipe at this level' };
    const missing = await stock(rec.inputs);
    if (missing.length) return { skipped: `couldn't gather ${JSON.stringify(missing)}`, recipe: rec.key };
    const before = S.pack[rec.out[0]] || 0;
    await enter('forge');
    await sheetFrom('forge', 'craft', /Forge|Craft/); // (the bench: its sheet)
    const b = sheet('craft').querySelector(`[data-craft="${rec.key}"]`);
    if (!b || b.disabled) throw new Error(`can't pick ${rec.key} at the bench`);
    b.click();
    if (!(await until(() => S.job && S.job.job === 'forge', 5000))) throw new Error(`no forge job: ${toasts()}`);
    await work('forge:bellows');
    await work('forge:anvil');
    await work('forge:quench');
    const r = await work('forge:rack');
    await sleep(2600); // (the armsman racks it)
    await shot('loop-forge-racked');
    await leave();
    return { recipe: rec.key, job: r.job, made: (S.pack[rec.out[0]] || 0) - before };
  }

  /* ---------- the Hall of Legends: the trial, gate to bell, and the board ---------- */
  async function trialLoop() {
    const room = await enter('legends');
    await work('legends:start');
    const t0 = performance.now(); // (the server's own clock starts as it takes the gate)
    let leg = t0;
    // the gauntlet's arches, in order: up to each from its lane (2.5 m short), then through it once its lane's least
    // time is up; the arch is taken as you go through (rooms-3d.js `pass`), else worked where it stands
    for (const id of ['legends:arch1', 'legends:arch2', 'legends:arch3']) {
      const st = R.STATION_BY_ID.get(id);
      await reach(...R.toWorld(room, st.lx, st.ld - 2.5));
      await sleep(Math.max(0, leg + st.minSecs * 1000 + 400 - performance.now()));
      const before = rooms.worked(id);
      await reach(st.x, st.y, 1.2);
      if (!(await until(() => rooms.worked(id) > before, 4000))) await rooms.workAt(id);
      if (!(rooms.worked(id) > before)) throw new Error(`${id} wasn't taken: ${toasts()}`);
      leg = performance.now();
    }
    const fin = R.STATION_BY_ID.get('legends:finish');
    await reach(fin.x, fin.y);
    await sleep(Math.max(0, t0 + 14500 - performance.now(), leg + fin.minSecs * 1000 + 400 - performance.now())); // (no bell rings true before 12 s)
    const r = await work('legends:finish');
    await sleep(1500);
    await leave();
    C.open('legends');
    const board = await until(() => document.querySelector('[data-sheet="legends"] .cit-board'), 8000);
    await sleep(800);
    await shot('loop-legends-board');
    const rows = [...(board ? board.querySelectorAll('tbody tr') : [])].map((tr) => tr.innerText.replace(/\s+/g, ' ').trim());
    C.ui.closeSheet();
    return { trial: r.trial, tab: document.querySelector('[data-sheet="legends"] .cit-tabs .on')?.innerText ?? 'Trial time', mine: rows.find((x) => x.includes(S.me?.name ?? '@')) ?? null, top: rows.slice(0, 3) };
  }

  /* ---------- a guild's workshop: a lesson read with its master, learned at the drill ---------- */
  async function drillLoop(skill = 'attack') {
    const id = `guild_${skill}`, sid = `${id}:drill`;
    await enter(id);
    await talk(`tutor_${skill}`);
    // through whatever the master says: a quest's offer (its first step is the lesson), or Lessons and the first one
    const titles = (cat.lessons[skill] || []).map((l) => l.title);
    let read = false;
    for (let k = 0; k < 8 && !read; k++) {
      const el = await until(() => document.querySelector('.cit-card:not(.quiz):not(.out)') || document.querySelector('.cit-dialog'), 5000);
      if (!el) break;
      if (el.classList.contains('cit-card')) { read = /by doing/.test(el.innerText); if (read) await shot('loop-lesson-card'); el.querySelector('.cit-go').click(); await sleep(400); continue; }
      const bs = [...el.querySelectorAll('button')], pick = (re) => bs.find((b) => re.test(b.textContent.trim()));
      (pick(/^Accept/) || pick(/^(Listen|Yes|Okay)$/) || pick(/^Lessons$/) || bs.find((b) => titles.includes(b.textContent.trim())) || bs[bs.length - 1]).click();
      await sleep(400);
    }
    if (!read) throw new Error(`no lesson from the ${skill} master`);
    await sleep(600);
    const pending = { ...(S.lesson || {}) };
    const r = await work(sid);
    const learned = await until(() => { const a = lastAct('learn'); return a && a.res && a; }, 10000);
    await shot('loop-drill');
    await leave();
    return { lesson: pending.id ?? null, worked: r.worked, learn: learned ? { lesson: learned.lesson, drill: learned.drill, ...learned.res } : null };
  }

  /* ---------- the tour ---------- */
  const town = R.ROOMS.filter((r) => !r.open && !r.post), posts = R.ROOMS.filter((r) => r.post), open = R.ROOMS.filter((r) => r.open);
  for (const room of town) {
    try {
      await enter(room.id);
      await measure(`room-${room.id}`, { room: room.id, keeper: room.keeper?.npc ?? null, stations: R.STATIONS.filter((s) => s.room === room.id).length });
      await leave();
    } catch (e) { out.rooms.push({ name: `room-${room.id}`, error: String(e.message || e) }); await leave().catch(() => {}); }
  }
  for (const room of open) {
    try {
      const [x, z] = R.toWorld(room, 0, room.id === 'barter' ? 0 : -6);
      await go(x, z);
      await measure(`open-${room.id}`, { room: room.id, stations: R.STATIONS.filter((s) => s.room === room.id).length });
    } catch (e) { out.rooms.push({ name: `open-${room.id}`, error: String(e.message || e) }); }
  }
  log(`toured ${town.length} town rooms, ${open.length} open ones`);

  for (const [name, fn] of [['vault', vaultLoop], ['trial', trialLoop], ['drill', drillLoop], ['forge', forgeLoop]]) {
    try {
      out.loops[name] = await fn();
      log(`${name}: ${JSON.stringify(out.loops[name]).slice(0, 160)}`);
    } catch (e) {
      out.loops[name] = { error: String(e.message || e), toasts: toasts(), last: acts.slice(-3) };
      try { C.ui.closeSheet(); } catch (x) {}
      await leave().catch(() => {});
    }
  }

  // the trading posts' cellars, far out in the land: a jump each
  for (const room of posts) {
    try {
      await enter(room.id);
      await measure(`room-${room.id}`, { room: room.id, keeper: room.keeper?.npc ?? null, region: room.region });
      await leave();
    } catch (e) { out.rooms.push({ name: `room-${room.id}`, error: String(e.message || e) }); await leave().catch(() => {}); }
  }
  out.ok = { rooms: out.rooms.filter((r) => !r.error).length, of: R.ROOMS.length, loops: Object.entries(out.loops).filter(([, v]) => v && !v.error && !v.skipped).map(([k]) => k) };
  out.heap = performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : null;
  window.fetch = realFetch;
} catch (e) {
  out.error = String((e && e.stack) || e).slice(0, 600);
  try { window.__shot('zz-error'); } catch (x) {}
  await sleep(1500);
}
return out;
