/* ============================================================================
   hubmap.js: the hub's map of the Kingdom and its quest list (Home, realm/index.html #map, #mapSpots, #quests).

   The map is the overworld itself, drawn from the same data the land is built from (realm/areas/data.js: the five
   districts stitched into one 160 × 124 m map, its roads, water, buildings, farm plots, doors and the portal home):
   every district and named building in its place, where you last stood (lib/progress.js), and a spot for each place
   you can go to. A spot opens its land and brings you in at its door (realm.js REALM.go with `from`: the arrival
   points in data.js `arrive`); a district opens on its own word. The quest list is the land's own main loop, "Into
   the Realm" (js/meta/loops.js `realm`, kept in step here), ticked from your progress (P.loops.realm).

     window.realmMap.draw()   hub.js, whenever Home is shown
   ============================================================================ */
import { realmAreas } from '/realm/areas/data.js';
import { progress } from '/realm/lib/progress.js';

const $ = (id) => document.getElementById(id);
const esc = (t) => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const W = 160, H = 124;
const S = realmAreas({}).city; // the stitched overworld

// each district's colour, as the land's banner and minimap show it (js/meta/land/realm.js LOOK) and its word
const DISTRICT = {
  'Kingdom Fields': ['#7ae86a', 'kingdomfields'], 'Kingdom City': ['#ffd23a', 'kingdomcity'], 'Kingdom Avenues': ['#c8ff2e', 'kingdomavenues'],
  'Kingdom Woods': ['#2fd39a', 'kingdomwoods'], 'Kingdom Docks': ['#4fd8ff', 'kingdomdocks'], 'Kingdom Wilds': ['#3aa86a', null], 'Kingdom Shore': ['#ffe0a0', null],
};
const BUILDING = new Set(['house_a', 'house_b', 'armoury', 'hall', 'shop', 'tavern', 'agent_house', 'barn', 'lighthouse']);
const part = (title) => S.parts.find((p) => p.a.title === title);
const named = (name) => S.objects.find((o) => o[5] === name);
const centre = (o) => (o ? { x: o[1] + o[3] / 2, y: o[2] + o[4] / 2 } : null);
const door = (name) => { const d = S.doors.find((x) => x.name === name); return d ? { x: d.x + (d.w || 1) / 2, y: d.y + (d.h || 1) / 2 } : null; };

// the places a spot takes you to: where it is on the map, the land's word and the door you come in by
const SPOTS = [
  { icon: '🛡️', name: 'The Armory', at: centre(named('The Armory')), word: 'kingdomcity', from: 'armoury' },
  { icon: '🏰', name: 'Hero Hall', at: centre(named('Hero Hall')), word: 'kingdomcity', from: 'hall' },
  { icon: '⚒️', name: 'The Blacksmith', at: centre(named('The Blacksmith')), word: 'blacksmith', from: null },
  { icon: '🛒', name: 'General Store', at: centre(named('General Store')), word: 'kingdomcity', from: 'store' },
  { icon: '🍎', name: 'Fruit Stall', at: centre(named('Fruit Stall')), word: 'kingdomcity', from: 'stall' },
  { icon: '🍄', name: 'Glowcap Tavern', at: centre(named('Glowcap Tavern')), word: 'kingdomcity', from: 'tavern' },
  { icon: '🌱', name: 'Seed Shop', at: centre(named('Seed Shop')), word: 'kingdomavenues', from: 'seedshop' },
  { icon: '🏡', name: 'Harvest Inn', at: centre(named('Harvest Inn')), word: 'kingdomavenues', from: 'inn' },
  { icon: '🌾', name: 'Farm plots', at: S.plots[0] ? { x: (S.plots[0][0] + S.plots[0][2]) / 2, y: (S.plots[0][1] + S.plots[0][3]) / 2 } : null, word: 'kingdomavenues', from: 'plot1' },
  { icon: '🌀', name: 'Portal to Sendy Universe', at: S.portal ? { x: S.portal.x, y: S.portal.y } : null, word: 'world', from: null },
  { icon: '🕳️', name: 'Monster Lair', at: door('Monster Lair'), word: 'monsterlair', from: null },
  { icon: '🏟️', name: 'The Colosseum', at: S.colosseum ? { x: S.colosseum.x, y: S.colosseum.z } : null, word: 'colosseum', from: null },
  { icon: '⛵', name: 'Kingdom Sea', at: S.arrive.sea ? { x: S.arrive.sea.x, y: S.arrive.sea.y + 4 } : null, word: 'kingdomsea', from: null },
].filter((s) => s.at);
const districtOf = (x, y) => { const p = S.partAt(x, y); return p ? p.a.title : ''; };

// "Into the Realm" (js/meta/loops.js realm): its steps, and the word each one's Go opens
const QUEST = [
  ['overworld', 'Walk the realm’s five areas', 'kingdomcity', 5],
  ['foe', 'Defeat a foe out in the wild', 'kingdomfields'],
  ['lair', 'Go down into the Monster Lair', 'monsterlair'],
  ['hollow', 'Reach the Hollow, at the bottom of the lair', 'hollow'],
  ['smith', 'Visit the Blacksmith', 'blacksmith'],
  ['club', 'Drop into the Clubhouse', 'clubhouse'],
];

function go(word, from) {
  if (word === 'world') { location.href = '/world'; return; }
  if (word === 'kingdomsea') { REALM.go(REALM.SEA); return; }
  REALM.go('/' + word, from ? { from } : null);
}

function svg(spot) {
  const out = [];
  out.push(`<rect width="${W}" height="${H}" fill="#121a0c"/>`); // the forest floor everything stands on
  for (const p of S.parts) {
    const [c] = DISTRICT[p.a.title] || ['#3aa86a'];
    const [x1, y1, x2, y2] = p.box;
    out.push(`<rect x="${x1}" y="${y1}" width="${x2 - x1}" height="${y2 - y1}" fill="${c}" fill-opacity="${p.a.ground === 'forest' ? 0.1 : 0.2}"/>`);
  }
  // the sea and the ponds
  for (let y = 0; y < H; y++) {
    let x = 0;
    while (x < W) {
      if (!S.sea(x, y)) { x++; continue; }
      const x0 = x;
      while (x < W && S.sea(x, y)) x++;
      out.push(`<rect x="${x0}" y="${y}" width="${x - x0}" height="1.02" fill="#2f7df6" fill-opacity="0.55"/>`);
    }
  }
  for (const p of S.ponds) out.push(`<ellipse cx="${p.cx}" cy="${p.cy}" rx="${p.rx}" ry="${p.ry}" fill="#2f7df6" fill-opacity="0.6"/>`);
  // the roads, the plots, the buildings, the Colosseum
  for (const [x1, y1, x2, y2, w] of S.paths) out.push(`<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#f1e4c1" stroke-opacity="0.6" stroke-width="${Math.max(0.8, w)}" stroke-linecap="round"/>`);
  for (const [x1, y1, x2, y2] of S.plots) out.push(`<rect x="${x1}" y="${y1}" width="${x2 - x1}" height="${y2 - y1}" rx="0.8" fill="#8a6440" fill-opacity="0.75" stroke="#c9a86a" stroke-width="0.3"/>`);
  for (const [k, x, y, w, h, name] of S.objects) {
    if (!BUILDING.has(k)) continue;
    out.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="0.5" fill="#f6f2ff" fill-opacity="${name ? 0.92 : 0.4}" stroke="#05030e" stroke-opacity="0.6" stroke-width="0.3"/>`);
  }
  if (S.colosseum) out.push(`<circle cx="${S.colosseum.x}" cy="${S.colosseum.z}" r="${S.colosseum.r}" fill="#ffb340" fill-opacity="0.55" stroke="#ffb340" stroke-width="0.4"/>`);
  // the districts' names (each opens its own word)
  for (const p of S.parts) {
    const [, word] = DISTRICT[p.a.title] || [];
    if (!word) continue;
    const [x1, y1, x2, y2] = p.box, label = p.a.title.replace(/^Kingdom /, '');
    const ty = p.a.title === 'Kingdom Avenues' ? y1 + 44 : (y1 + y2) / 2; // (the Avenues' middle is the portal's)
    out.push(`<a href="/${word}" class="map-district" data-word="${word}" aria-label="Go to ${esc(p.a.title)}"><text x="${(x1 + x2) / 2}" y="${ty}" text-anchor="middle" dominant-baseline="middle">${esc(label)}</text></a>`);
  }
  // the places, then you
  SPOTS.forEach((s, i) => {
    out.push(`<a href="/${s.word}" class="map-spot" data-spot="${i}" aria-label="Go to ${esc(s.name)}"><title>${esc(s.name)}</title>`
      + `<circle cx="${s.at.x}" cy="${s.at.y}" r="3.4"/><text x="${s.at.x}" y="${s.at.y + 0.2}" text-anchor="middle" dominant-baseline="middle">${s.icon}</text></a>`);
  });
  if (spot && spot.x >= 0 && spot.z >= 0 && spot.x <= W && spot.z <= H) {
    out.push(`<g class="map-you"><circle class="ring" cx="${spot.x}" cy="${spot.z}" r="3"/><circle cx="${spot.x}" cy="${spot.z}" r="1.8"/>`
      + `<text x="${spot.x}" y="${spot.z - 4.2}" text-anchor="middle">You</text></g>`);
  }
  return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Map of the Kingdom: its districts, buildings and where you last stood">${out.join('')}</svg>`;
}

async function draw() {
  const map = $('map');
  if (!map) return;
  const { P, spot } = await progress;
  map.innerHTML = svg(spot);
  const where = spot ? districtOf(spot.x, spot.z) : '';
  $('mapWhere').textContent = where ? `You last stood in ${where}.` : 'You haven’t been into the Kingdom yet: pick a place to start.';
  // the places as a list too (the map's spots are small on a phone)
  const resume = where && DISTRICT[where] && DISTRICT[where][1]
    ? `<li><button type="button" class="spot-go primary" data-tip="Go back to where you last stood" data-resume="${DISTRICT[where][1]}"><span class="ico">📍</span><span><b>Where you left off</b><small>${esc(where)}</small></span></button></li>` : '';
  $('mapSpots').innerHTML = resume + SPOTS.map((s, i) => `<li><button type="button" class="spot-go" data-tip="Go to ${esc(s.name)}" data-spot="${i}"><span class="ico">${s.icon}</span>`
    + `<span><b>${esc(s.name)}</b><small>${esc(districtOf(s.at.x, s.at.y).replace(/^Kingdom /, '') || 'Kingdom')}</small></span></button></li>`).join('');
  // the land's own quest loop, as far as you've got
  const rec = (P.loops && P.loops.realm) || { done: {}, keys: {} };
  const seen = (rec.keys && rec.keys.overworld) || [];
  let next = true;
  $('quests').innerHTML = QUEST.map(([id, title, word, count]) => {
    const done = !!(rec.done && rec.done[id]);
    const n = count ? ` <span class="meta">${Math.min(count, seen.length)} / ${count}</span>` : '';
    const goBtn = !done && next ? ` <button type="button" class="q-go" data-tip="Go and do this now" data-word="${word}">Go</button>` : '';
    if (!done) next = false;
    return `<li class="${done ? 'done' : ''}"><span>${done ? '✓' : '○'} ${esc(title)}${n}</span>${goBtn}</li>`;
  }).join('');
}

addEventListener('click', (e) => {
  const t = e.target.closest && e.target.closest('[data-spot], [data-resume], .q-go, .map-district');
  if (!t || !t.closest('#home')) return;
  e.preventDefault();
  if (t.dataset.resume) return go(t.dataset.resume, null);
  if (t.classList.contains('q-go') || t.classList.contains('map-district')) return go(t.dataset.word, null);
  const s = SPOTS[Number(t.dataset.spot)];
  if (s) go(s.word, s.from);
});

window.realmMap = { draw };
if ($('home') && !$('home').hidden) draw();
