/* ============================================================================
   hub3d.js: the hub's hero in 3D, as the Sendling it plays as (lib/sendy3d.js).

   hub.js asks for a look in a spot (window.REALM_HERO = { el, look }, then a 'realm-hero' event): one small
   renderer moves into that spot (the creator's stage, Home's or the Armoury's portrait) and shows the hero
   turning slowly, in your own Sendling's colors. It fills the creator's three old look rows (hidden: the diamond still
   keeps skin, hair style and hair colour) and gives each class button a portrait.
   ============================================================================ */
import * as THREE from 'three';
import { LOOKS, heroPortrait, iconOf, makeSendlingHero, sendyKit } from '/realm/lib/sendy3d.js';
import { chosenLook } from '/js/meta/sendlings/chosen.js';
import { progress } from '/realm/lib/progress.js';

import('/js/lastplay.js').then((m) => m.rememberPlay()).catch(() => {}); // (the About page's way back: the realm's hub)

const $ = (id) => document.getElementById(id);
const HAIR = ['short', 'long', 'bald'];

// the look rows (hub.js handles their clicks by data-k / data-v)
$('skin').innerHTML = LOOKS.colour.map((c, i) => `<button type="button" class="sw" data-tip="Pick this skin color" data-k="skin" data-v="${i}" style="--c:${c.swatch}" aria-label="${c.name}" title="${c.name}"></button>`).join('');
$('hs').innerHTML = HAIR.map((v, i) => `<button type="button" class="opt" data-tip="Pick this eye style" data-k="hs" data-v="${v}">${LOOKS.eyes[i].name}</button>`).join('');
$('hc').innerHTML = LOOKS.eyeColour.map((c, i) => `<button type="button" class="sw" data-tip="Pick this eye color" data-k="hc" data-v="${i}" style="--c:${c.swatch}" aria-label="${c.name}" title="${c.name}"></button>`).join('');
window.realmHub?.update();
window.REALM_ICON = iconOf; // the Armoury's cards show each piece's Sendy icon
window.realmHub?.refresh();

await sendyKit();
const canvas = document.createElement('canvas');
canvas.className = 'hero3d';
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
const scene = new THREE.Scene();
scene.add(new THREE.HemisphereLight('#ffffff', '#6a5aa8', 2.2));
const key = new THREE.DirectionalLight('#fff4e6', 2.4);
key.position.set(2, 3, 4);
const back = new THREE.DirectionalLight('#ffffff', 1.2); // a white back rim (pink is only an accent)
back.position.set(-3, 2, -3);
scene.add(key, back);
const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 30);
camera.position.set(0, 1.05, 4.6);
camera.lookAt(0, 0.78, 0);

// The look is your Sendling's (the owner, 2026-11-30): its colours as Sendy Universe keeps them (lib/progress.js: the
// server's for a signed-in player, else this browser's; a guest's is never asked of the server), over the class's
// kit; the diamond's skin, hair style and hair colour stay as they are, unshown.
let MINE = null, CHOSEN = null;
// the Sendling you chose to play as (sendlings/chosen.js: the owner, 2026-12-05, the one you play as in every world):
// the hero is that Sendling, its tints, eyes and every piece it wears, the class's kit over it
chosenLook().then((l) => { if (l) { CHOSEN = l; lookKey = ''; place(); clearTimeout(minisT); minisT = setTimeout(minis, 50); } });
(async () => {
  const pick = (p) => (p && p.meta3d && p.meta3d.colors) || null;
  MINE = pick((await progress).P);
  if (!MINE) for (let i = 0; i < localStorage.length && !MINE; i++) {
    const k = localStorage.key(i);
    if (k && k.startsWith('send.progress.')) try { MINE = pick(JSON.parse(localStorage.getItem(k))); } catch (e) {}
  }
  if (MINE) { lookKey = ''; place(); clearTimeout(minisT); minisT = setTimeout(minis, 50); } // (your colours: dressed again)
})();
const asMine = (look) => ({ ...look, sendling: CHOSEN ?? true, colors: MINE });

let hero = null, lookKey = '', spot = null, spin = 0.5;
window.realmHero3d = { get hero() { return hero; }, get chosen() { return CHOSEN; } }; // (for tests and the console)
function dress(look) {
  look = asMine(look);
  const k = JSON.stringify([look.skin, look.hs, look.hc, look.equipment, look.colors, CHOSEN ? JSON.stringify(CHOSEN, (_, v) => (typeof v === 'bigint' ? String(v) : v)) : 0]);
  if (k === lookKey) return;
  lookKey = k;
  const h = makeSendlingHero(look);
  h.ready.then(() => {
    if (lookKey !== k) return h.dispose();
    if (hero) { hero.dispose(); scene.remove(hero.root); }
    hero = h;
    h.root.rotation.y = spin;
    scene.add(h.root);
    h.emote('happy', 1.2);
  });
}
function place() {
  const want = window.REALM_HERO;
  if (!want || !want.el) return;
  if (want.el !== spot) { spot = want.el; spot.replaceChildren(canvas); }
  dress(want.look);
}
addEventListener('realm-hero', place);
place();

// the class buttons: each class in its starting kit, in this hero's colours
let minisAt = 0;
async function minis() {
  const stamp = ++minisAt, look = window.REALM_HERO?.look || {};
  for (const el of document.querySelectorAll('[data-mini]')) {
    const h = makeSendlingHero(asMine({ ...look, equipment: window.GAME.defaultEquipment(el.dataset.mini) }));
    const url = await heroPortrait(h, renderer, 96);
    h.dispose();
    if (stamp !== minisAt) return;
    if (url) el.innerHTML = `<img src="${url}" alt="" width="40" height="40">`;
  }
}
let minisT = 0;
addEventListener('realm-hero', () => { clearTimeout(minisT); minisT = setTimeout(minis, 400); });
minis();

let last = performance.now();
(function frame(now = performance.now()) {
  requestAnimationFrame(frame);
  const dt = Math.min((now - last) / 1000, 0.05);
  last = now;
  if (!spot || !spot.offsetParent || !hero) return; // off screen: nothing to draw
  const w = spot.clientWidth, h = spot.clientHeight;
  if (canvas.width !== Math.round(w * renderer.getPixelRatio()) || canvas.height !== Math.round(h * renderer.getPixelRatio())) {
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }
  spin += dt * 0.5;
  hero.root.rotation.y = Math.sin(spin) * 0.6;
  hero.update(dt, {});
  renderer.render(scene, camera);
})();
