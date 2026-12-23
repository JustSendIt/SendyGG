// Playtest steps for the Sendlands' economy loop on the Universe's engine (land mode) and the real server
// (game/meta/citadel.mjs with CITADEL_TRUST_MOVES=1, the practice chain). The buildings are used by hand
// (js/meta/land/rooms-3d.js): a sheet puts a job on order and the room's stations do it, each worked where it stands,
// in order and at its pace (meta.landRooms.workAt: a station's play ending as its last good tap would):
//   gather (the Proof of Play door: Yield Blooms, a Liquidfin, Spark Hash, and a Glitch Core off a Doubt Slug);
//   cook a ration at the Lantern Tavern (the keeper's dish, then the orders and the hearth);
//   forge a pickaxe at the Forge (the bench's recipe, then bellows, anvil, quench and the armsman's rack);
//   bank at the Vault (its sheet's choice, carried from the counter through the strongroom door to the box wall: the
//     server banks there, citadelBank);
//   barter at a stall of Barter Row (haggle at its scale, then its sheet: Vault goods worth the Sparks, citadelBarter;
//     the haggle's change back with `bartered`);
//   withdraw one back (the Vault's Withdraw tab: citadelDeposit; it waits at the counter till a run carries it out);
//   die out past the walls with it (death.js's fall: the pack drops in a grave), and loot it back with E.
// Run it as a Send ID that has played a little (after citadel-quest-steps.js in the same browser):
//   node game/tools/playtest.mjs --url http://127.0.0.1:4877/world --script game/tools/signup-steps.js \
//     --then /citadel --then-script game/tools/citadel-quest-steps.js --then /citadel --then-script game/tools/citadel-economy-steps.js \
//     --timeout 1200000
const out = { steps: [] };
const log = (s) => out.steps.push(s);
try {
  const host = await until(() => window.meta && window.meta.landHost, 90000);
  if (!host) throw new Error('the land systems never started');
  const rooms = await until(() => meta.landRooms, 30000);
  const C = host.sys, S = C.state(), P = meta.player.pos, cat = S.cat;
  await until(() => host.presence.open, 15000);
  out.arrivedAt = meta.stats().pos; // (a reload: the spot you left)
  host.fight.land.foes?.pause?.(true);
  host.fight.land.foes?.clear?.();
  try { (await import('/js/engine/hud.js')).closeSheet(true); } catch (e) {}
  const skip = await until(() => [...document.querySelectorAll('button')].find((b) => /^Skip$/.test(b.textContent.trim())), 2000);
  if (skip) skip.click();
  const geo = await import('/realm/citadel/geo.js');
  const R = await import('/realm/citadel/rooms.js');
  const { ms } = await import('/realm/citadel/world.js');
  const acts = [];
  const realFetch = window.fetch;
  window.fetch = (u, o) => {
    if (!(/\/citadel\/act/.test(String(u)) && o && o.body)) return realFetch(u, o);
    let rec = null;
    try { acts.push((rec = JSON.parse(o.body))); } catch (e) {}
    return realFetch(u, o).then((r) => { if (rec) r.clone().json().then((j) => (rec.res = { status: r.status, error: j.error, grave: j.grave, graves: j.graves && j.graves.length, job: j.job, barter: j.barter, carried: j.carried }), () => {}); return r; });
  };
  const lastAct = (name) => acts.filter((a) => a.act === name).pop();
  const at = (x, y) => { host.ctx.tp(x, y); return sleep(1000); }; // (CITADEL_TRUST_MOVES: a test may teleport; in a room, onto its floor)
  const count = (o) => Object.values(o || {}).reduce((a, b) => a + (b > 0 ? b : 0), 0);
  const BY = Object.fromEntries(cat.items.map((i) => [i.key, i]));
  const sheet = (id) => document.querySelector(`[data-sheet="${id}"]`);
  const toastText = () => [...document.querySelectorAll('#toast-zone .toast')].map((t) => t.innerText).join(' | ');
  const [CX, CY] = geo.LAND.center;

  // ——— the rooms: in by the door, out by the mat; a station worked where it stands; a keeper talked to ———
  async function enter(id) {
    const room = R.ROOM_BY_ID.get(id);
    await at(...R.toWorld(room, 0, -1.6));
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
  async function work(id) {
    const st = R.STATION_BY_ID.get(id);
    await at(st.x, st.y);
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
  async function talk(anchor) {
    const [x, y] = R.SERVED.get(anchor) ?? geo.ANCHORS[anchor].at, room = R.roomAt(x, y);
    await at(...(room ? R.toWorld(room, ...R.toLocal(room, x, y).map((v, i) => (i ? v - 1.5 : v))) : [x + 1.5, y]));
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

  // ——— gather: the server's own door, at the nodes nearest the Citadel ———
  async function gather(skill, n) {
    const nodes = geo.SITES.nodes.filter((x) => x.skill === skill && x.tier === 1 && ms(S.world.nodes[x.id]) <= Date.now()).sort((a, b) => Math.hypot(a.x - CX, a.y - CY) - Math.hypot(b.x - CX, b.y - CY));
    const gap = ((cat.skills.find((s) => s.id === skill) || {}).actionSecs || [3])[0] * 1000 + 300;
    let got = 0;
    for (const nd of nodes) {
      if (got >= n) break;
      await at(nd.x + 1, nd.y);
      const r = await C.act('gather', { node: nd.id, quality: 0.9 }, { quiet: true });
      if (r && r.ok !== false) got++;
      else log(`gather ${nd.id}: ${r && r.error}`);
      await sleep(gap); // (the skill's action time)
    }
    return got;
  }
  const packBefore = count(S.pack);
  out.gather = { farming: await gather('farming', 3), fishing: await gather('fishing', 1), hashing: await gather('hashing', 5) };
  // a Glitch Core: a Doubt Slug at a Meadows camp (as the combat layer reports a kill)
  const slug = cat.monsters.find((m) => m.key === 'doubt_slug');
  const camp = geo.SITES.camps.filter((s) => s.region === slug.region).sort((a, b) => Math.hypot(a.x - CX, a.y - CY) - Math.hypot(b.x - CX, b.y - CY))[0];
  await at(camp.x + 2, camp.y + 2);
  for (let i = 0; i < 4 && !(S.pack.core_1 > 0); i++) { C.onKill({ type: slug.key, x: P.x, z: P.z }); await sleep(800); }
  out.gather.core = S.pack.core_1 || 0;
  out.gather.pack = count(S.pack) - packBefore;
  log(`gathered ${JSON.stringify(out.gather)}`);

  // ——— cook: the Tavern Keeper's dish, then the orders and the hearth ———
  const dish = cat.recipes.find((r) => r.key === 'ration_1');
  const rations = S.pack.ration_1 || 0;
  await enter('tavern');
  const cook = await sheetFrom('tavern', 'craft', /^Cook$/);
  cook.querySelector(`[data-craft="${dish.key}"]`).click();
  if (!(await until(() => S.job && S.job.job === 'cook', 5000))) throw new Error(`no dish on order: ${toastText()}`);
  await work('tavern:orders');
  const cooked = await work('tavern:hearth');
  out.cook = { job: cooked.job, rations: (S.pack.ration_1 || 0) - rations };
  log(`cooked: ${out.cook.rations} ${dish.key}`);
  await shot('e0-cooked');
  await leave();

  // ——— forge: the bench's recipe, then the bellows, the anvil, the quench and the armsman's rack ———
  const tool = cat.recipes.find((r) => r.key === 'pickaxe_1');
  const tools = S.pack.pickaxe_1 || 0;
  await enter('forge');
  const bench = await sheetFrom('forge', 'craft', /Forge|Craft/);
  bench.querySelector(`[data-craft="${tool.key}"]`).click();
  if (!(await until(() => S.job && S.job.job === 'forge', 5000))) throw new Error(`no recipe on order: ${toastText()}`);
  for (const id of ['forge:bellows', 'forge:anvil', 'forge:quench']) await work(id);
  const forged = await work('forge:rack');
  await sleep(2600); // (the armsman racks it)
  out.forge = { job: forged.job, made: (S.pack.pickaxe_1 || 0) - tools };
  log(`forged: ${out.forge.made} ${tool.key}`);
  await shot('e0-forged');
  await leave();

  // ——— bank: the Vault's sheet puts the pack on order; the box carried to the box wall banks it ———
  const heldBefore = count(S.held);
  await enter('vault');
  out.vaultAction = (C.action() || {}).text;
  const vs = await sheetFrom('vault', 'vault', /Open the Vault/);
  await shot('e1-vault');
  vs.querySelector('[data-bank]').click();
  if (!(await until(() => S.job && S.job.job === 'bank', 5000))) throw new Error(`no bank on order: ${toastText()}`);
  await work('vault:counter');
  await work('vault:dial');
  const banked = await work('vault:shelf');
  await until(() => count(S.held) > heldBefore, 30000);
  await until(() => !S.pack || Object.keys(S.pack).filter((k) => S.pack[k] > 0 && !(BY[k] && BY[k].bound)).length === 0, 10000);
  out.bank = { job: banked.job, heldBefore, heldAfter: count(S.held), pack: { ...S.pack }, toast: toastText() };
  log(`banked: held ${heldBefore} → ${count(S.held)}`);
  await leave();

  // ——— barter: haggle at a stall's scale (its sheet opens), give Vault goods worth the Sparks, its change back ———
  const sparks = Object.entries(S.held).reduce((s, [k, n]) => s + ((BY[k] && !BY[k].bound && BY[k].value) || 0) * n, 0);
  let traded = null;
  for (const shop of cat.shops.slice(0, 4)) { // (Barter Row's four stalls: they haggle)
    const want = shop.stock.map((k) => BY[k]).filter((it) => it && it.value < sparks && Math.max(S.levels[it.skill] || 1, S.levels.trading || 1) >= it.level && !(S.held[it.key] > 0)).sort((x, y) => x.value - y.value)[0];
    if (!want) continue;
    const h = await work(`barter:${shop.key}`); // (begun on the server, its seed; tapped dead level: rooms-3d workAt)
    if (!(await until(() => sheet('shop'), 5000))) throw new Error(`no stall sheet after the haggle at ${shop.key}`);
    sheet('shop').querySelector(`[data-want="${want.key}"]`).click();
    await sleep(150);
    for (let i = 0; i < 40 && sheet('shop').querySelector('[data-barter]')?.disabled; i++) {
      const plus = sheet('shop').querySelector('[data-give][data-d="1"]:not([disabled])');
      if (!plus) break;
      plus.click();
      await sleep(40);
    }
    const more = sheet('shop').querySelector('[data-give][data-d="1"]:not([disabled])'); // (one over the price: a surplus the haggle wins change on)
    if (more) { more.click(); await sleep(60); }
    out.changeWords = sheet('shop').querySelector('.cit-give .cit-note')?.innerText;
    await shot('e2-barter');
    const go = sheet('shop').querySelector('[data-barter]');
    if (!go || go.disabled) throw new Error(`can't afford ${want.key}: ${sheet('shop').querySelector('.cit-meter')?.innerText}`);
    go.click();
    await until(() => S.held[want.key] > 0, 30000);
    const settled = await until(() => { const a = lastAct('bartered'); return a && a.res && a.res.status === 200 && a; }, 40000);
    traded = { shop: shop.key, item: want.key, held: S.held[want.key] || 0, haggle: h.haggle, barter: settled ? settled.res.barter : null, toast: toastText() };
    break;
  }
  out.barter = traded;
  log(`bartered: ${traded && traded.item} (${traded && traded.held}), change ${JSON.stringify(traded && traded.barter && traded.barter.change)}`);
  C.ui.closeSheet();
  await sleep(4500); // (the barter's refresh from the server)

  // ——— withdraw one: the Vault's Withdraw tab (it waits at the counter), then carried out by hand ———
  await enter('vault');
  const vw = await sheetFrom('vault', 'vault', /Open the Vault/);
  vw.querySelector('[data-tab="withdraw"]').click();
  await sleep(200);
  const wd = sheet('vault').querySelector('[data-withdraw]:not([disabled])');
  if (!wd) throw new Error('nothing to withdraw');
  const wKey = wd.dataset.withdraw, packW = S.pack[wKey] || 0;
  await shot('e3-withdraw');
  wd.click();
  await until(() => (S.counter || {})[wKey] > 0, 40000);
  const waiting = { ...S.counter };
  C.ui.closeSheet();
  await work('vault:counter');
  await work('vault:dial');
  const carried = await work('vault:shelf');
  await until(() => (S.pack[wKey] || 0) > packW, 8000);
  out.withdraw = { item: wKey, waiting, carried: carried.carried, pack: S.pack[wKey] || 0, toast: toastText() };
  log(`withdrew ${wKey}: at the counter ${waiting[wKey]}, pack ${packW} → ${S.pack[wKey] || 0}`);
  await leave();

  // ——— die out past the walls (death.js on the combat layer): the pack drops in a grave ———
  await at(camp.x + 3, camp.y + 2);
  const held = count(S.pack);
  const mine = () => [...(S.graves || []), ...((S.world && S.world.graves) || [])].filter((g) => g.owner === S.account && ms(g.until) > Date.now());
  host.fight.land.death.fall({});
  await until(() => mine().length > 0, 15000);
  const grave = mine()[0];
  out.dieAct = acts.filter((a) => a.act === 'die').map((a) => a.res);
  await until(() => !host.fight.hook.fainted, 8000); // (you wake at the Shrine of Return)
  await sleep(500);
  out.die = { carried: held, packAfter: count(S.pack), grave: grave && { x: grave.x, y: grave.y, n: grave.n }, wokeAt: [Math.round(P.x), Math.round(P.z)], shrine: geo.ANCHORS.shrine.at };
  log(`fell: carried ${held}, pack now ${count(S.pack)}, grave ${grave ? 'up' : 'missing'}`);

  // ——— loot it back with E ———
  if (!grave) throw new Error('no grave');
  await at(grave.x + 1, grave.y);
  await sleep(400);
  out.lootPrompt = document.querySelector('.meta-prompt.on')?.innerText?.trim();
  out.lootAction = (C.action() || {}).text;
  await shot('e4-grave');
  C.action().run();
  await until(() => count(S.pack) >= held, 15000);
  out.loot = { pack: count(S.pack), carried: held };
  log(`looted: pack ${count(S.pack)} of ${held}`);
  await shot('e5-looted');
  window.fetch = realFetch;
} catch (e) {
  out.error = String((e && e.stack) || e).slice(0, 600);
  try { window.__shot('ez-error'); } catch (x) {}
  await sleep(1500);
}
return out;
