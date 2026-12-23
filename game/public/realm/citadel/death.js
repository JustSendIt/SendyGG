// Dying in the Sendlands, graves, and the rim's PvP (SPEC.md "D. Combat and monsters": "Death in the land" and
// "PvP on the rim"). At 0 HP outside the walls the hero falls where they stand, the server is told (NET.die), a
// grave marker with a beam you can see from afar goes up there, and the hero wakes at the Shrine of Return with full
// health. Graves come and go with the world state (graves.set, fed by builder E's world.js); F beside one you may
// take loots it (NET.loot). Crossing into the outer rim warns you once, and a red border stays on the HUD there.
import { ANCHORS, isPvp, isSafe } from './geo.js';
import { NET } from './combat-net.js';
import { mmss } from '../../js/helpers.js';

export const RIM_WARNING = 'Entering the rim: heroes can fight you here, and a hero who downs you may take your pack at once.';

export function startDeath(ctx, cat) {
  const { THREE, scene, P, ME } = ctx, C = ctx.combat;
  const RULE = (cat.rules && cat.rules.grave) || { ownerSecs: 600, publicSecs: 3000 };
  const me = ME && ME.account ? String(ME.account) : null;

  if (!document.getElementById('citadelDeathCss')) {
    const st = document.createElement('style');
    st.id = 'citadelDeathCss';
    st.textContent = `#rimBorder{position:fixed;inset:0;z-index:3;pointer-events:none;box-shadow:inset 0 0 0 4px rgba(255,40,60,.85),inset 0 0 38px rgba(255,30,50,.55)}
#rimBorder b{position:absolute;top:max(8px,env(safe-area-inset-top));left:50%;transform:translateX(-50%);padding:2px 12px;border-radius:10px;background:rgba(120,0,20,.75);color:#ffd0d6;font:400 max(var(--text-floor,13px),14px)/1.3 'Luckiest Guy',sans-serif;letter-spacing:.5px}
#fallBanner{position:fixed;left:50%;top:22%;transform:translateX(-50%);z-index:6;pointer-events:none;text-align:center;max-width:min(92vw,560px);padding:14px 22px;border-radius:18px;background:rgba(22,6,34,.82);border:2px solid rgba(200,255,46,.6);color:#fff;font:400 max(var(--text-floor,13px),22px)/1.25 'Luckiest Guy',sans-serif;transition:opacity .5s}
#fallBanner small{display:block;margin-top:6px;font:700 max(var(--text-floor,13px),14px)/1.4 Rubik,sans-serif;color:#d8c8f0}
#citadelGraves{position:fixed;inset:0;pointer-events:none;z-index:2}#citadelGraves .tag.grave{color:#e8ffb0;border-color:rgba(200,255,46,.6)}#citadelGraves .tag.grave.theirs{color:#e0d0ff;border-color:rgba(180,140,255,.6)}`;
    document.head.appendChild(st);
  }
  const border = Object.assign(document.createElement('div'), { id: 'rimBorder', hidden: true, innerHTML: '<b>PvP</b>' });
  const banner = Object.assign(document.createElement('div'), { id: 'fallBanner', hidden: true });
  const tags = Object.assign(document.createElement('div'), { id: 'citadelGraves' });
  document.body.append(border, banner, tags);

  /* ---- graves ---- */
  const STONE = new THREE.BoxGeometry(0.5, 0.7, 0.16), CAP = new THREE.CylinderGeometry(0.25, 0.25, 0.16, 16, 1, false, 0, Math.PI);
  const BEAM = new THREE.CylinderGeometry(0.16, 0.3, 70, 14, 1, true);
  const stoneMat = new THREE.MeshLambertMaterial({ color: '#8a80b8', emissive: '#2a1a48' });
  const beamMat = (color) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.42, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, side: THREE.DoubleSide });
  const graves = new Map(); // id → { g (the world's grave), view, beam, tag }
  const mine = (g) => (g.local && g.mine) || (me && String(g.owner) === me);
  const mayLoot = (g, now = Date.now()) => !g.local && now < g.until && (mine(g) || now >= g.publicAt || (me && String(g.killer) === me));
  function drawGrave(g) {
    const view = new THREE.Group(), stone = new THREE.Mesh(STONE, stoneMat), cap = new THREE.Mesh(CAP, stoneMat);
    stone.position.y = 0.35; cap.rotation.set(Math.PI / 2, 0, Math.PI / 2); cap.position.y = 0.7;
    const beam = new THREE.Mesh(BEAM, beamMat(mine(g) ? '#c8ff2e' : '#b48aff'));
    beam.position.y = 35; beam.renderOrder = 4;
    view.add(stone, cap, beam);
    view.position.set(g.x, ctx.groundAt(g.x, g.y, 0), g.y);
    scene.add(view);
    const tag = Object.assign(document.createElement('div'), { className: `tag grave${mine(g) ? '' : ' theirs'}` });
    tags.appendChild(tag);
    return { g, view, beam, tag };
  }
  function removeGrave(id) {
    const v = graves.get(id);
    if (!v) return;
    scene.remove(v.view); v.beam.material.dispose(); v.tag.remove();
    graves.delete(id);
  }
  function addGrave(g) {
    if (!g || g.id == null) return;
    const old = graves.get(g.id);
    if (old) { Object.assign(old.g, g); return; }
    // the server's grave for my fall replaces the one drawn while the call was out
    if (!g.local && mine(g)) for (const [id, v] of graves) if (v.g.local && Math.hypot(v.g.x - g.x, v.g.y - g.y) < 3) removeGrave(id);
    graves.set(g.id, drawGrave(g));
  }
  /** The world's graves (builder E's world.js calls this with world.graves). Local ones (still being posted) stay. */
  function setGraves(list) {
    const want = new Set((list || []).map((g) => g.id));
    for (const [id, v] of graves) if (!want.has(id) && !v.g.local) removeGrave(id);
    for (const g of list || []) addGrave(g);
  }

  /* ---- falling ---- */
  let falling = false, bannerUntil = 0, fellAt = null;
  function fall({ by } = {}) {
    if (falling) return;
    const x = P.x, y = P.z;
    if (isSafe(x, y)) { C.revive(x, y); return; } // nothing can down you inside the walls
    falling = true;
    C.downed(true);
    ctx.floatText(x, 2, y, 'You fell...', '#ffffff');
    ctx.sfx('ko');
    const now = Date.now();
    fellAt = { x, y, at: now };
    const local = { id: `local-${now}`, local: true, mine: true, x, y, until: now + (RULE.ownerSecs + RULE.publicSecs) * 1000, publicAt: now + RULE.ownerSecs * 1000, ownerName: ctx.ME?.name || 'You' };
    if (!ctx.SIGNED) local.until = now + 60000; // a guest has no pack: the marker only shows where you fell
    addGrave(local);
    if (ctx.SIGNED) {
      NET.die(x, y, by).then((r) => {
        const g = r && (r.grave || (r.world && r.world.grave));
        if (g) addGrave(g);
        dispatchEvent(new CustomEvent('citadel:act', { detail: { act: 'die', result: r } }));
      }, (e) => ctx.chatLine('', `The Shrine could not reach the server (${e.message}): your pack may not be marked.`, true));
    }
    const fade = document.getElementById('fade');
    if (fade) fade.style.opacity = 1;
    setTimeout(() => { // wake at the Shrine of Return, whole again
      const [sx, sy] = ANCHORS.shrine.at;
      let wx = sx + 0.5, wz = sy + 3.2;
      for (let r = 0; r < 6 && !ctx.free(wx, wz); r++) { wz += 0.8; }
      C.revive(wx, wz);
      falling = false;
      if (fade) fade.style.opacity = 0;
      bannerUntil = Date.now() + 9000;
      ctx.chatLine('', ctx.SIGNED ? 'You wake at the Shrine of Return. Your pack lies where you fell: you have 10 minutes before anyone may take it.' : 'You wake at the Shrine of Return. Sign in and a pack you carry will wait where you fall.', true);
    }, 2600);
  }

  /* ---- each frame: the rim, the graves, the banner ---- */
  let onRim = false, warnedAt = -1e9, near = null;
  function update(dt, now) {
    const rim = isPvp(P.x, P.z);
    if (rim !== onRim) {
      onRim = rim;
      border.hidden = !rim;
      if (rim && now - warnedAt > 30000) { warnedAt = now; ctx.toast(RIM_WARNING); ctx.chatLine('', RIM_WARNING, true); }
    }
    const t = Date.now();
    near = null;
    for (const [id, v] of graves) {
      const g = v.g;
      if (t >= g.until) { removeGrave(id); continue; }
      v.beam.material.opacity = 0.32 + Math.sin(now / 400 + g.x) * 0.1;
      const d = Math.hypot(P.x - g.x, P.z - g.y);
      const pos = d < 60 ? ctx.toScreen(g.x, ctx.groundAt(g.x, g.y, 0) + 1.4, g.y) : null; // (the fight's toScreen takes the world's own height)
      v.tag.hidden = !pos;
      if (pos) {
        const lootable = mayLoot(g, t);
        let msg;
        if (!ctx.SIGNED && g.local) msg = 'You fell here';
        else if (mine(g)) msg = `Your pack · ${mmss(g.until - t)}${t < g.publicAt ? ` (yours for ${mmss(g.publicAt - t)})` : ''}`;
        else msg = `${g.ownerName || 'A hero'}'s pack · ${lootable ? 'lootable' : `lootable in ${mmss(g.publicAt - t)}`}`;
        if (lootable && d < 3) { msg += ` · ${ctx.lootKey || 'F'} to take it`; near = g; } // (the Universe's land: E, the land's own prompt)
        if (v.tag.textContent !== msg) v.tag.textContent = msg;
        v.tag.style.transform = `translate(${pos[0]}px, ${pos[1]}px) translate(-50%, -100%)`;
      }
    }
    if (bannerUntil > t && fellAt) {
      banner.hidden = false;
      const left = fellAt.at + RULE.ownerSecs * 1000 - t;
      banner.innerHTML = ctx.SIGNED ? `Your pack lies where you fell (${mmss(left)})<small>Banked items and worn gear are safe. Go back for the rest.</small>` : 'You fell<small>Signed-in heroes carry a pack that waits where they fall.</small>';
      banner.style.opacity = bannerUntil - t < 600 ? '0' : '1';
    } else banner.hidden = true;
  }
  let looting = false;
  async function loot(g = near) {
    if (!g || looting || !ctx.SIGNED) return null;
    looting = true;
    try {
      const r = await NET.loot(g.id);
      removeGrave(g.id);
      ctx.floatText(P.x, 2, P.z, 'Pack taken', '#c8ff2e');
      dispatchEvent(new CustomEvent('citadel:act', { detail: { act: 'loot', result: r } }));
      return r;
    } catch (e) { ctx.toast(e.message); return null; } finally { looting = false; }
  }
  addEventListener('keydown', (e) => { if (e.code === 'KeyF' && !e.repeat && near && !ctx.modalOpen() && !ctx.fainted()) loot(near); });

  return {
    fall, update, loot, rim: () => onRim, falling: () => falling, near: () => near,
    graves: { set: setGraves, add: addGrave, remove: removeGrave, list: () => [...graves.values()].map((v) => ({ ...v.g })) },
  };
}
