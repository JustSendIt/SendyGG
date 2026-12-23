// Spirit (SPEC.md "E. Spirit"): an aura ring round the hero that grows with Spirit level, a resting heal by a lit
// campfire or in the Tavern, the Sage's lines by region (catalogue regions[].line) the first time you walk into each,
// and the daily practices the Sage keeps.

import { ANCHORS, nearAnchor } from './geo.js';
import { atAnchor } from './rooms.js';
import { ms } from './world.js';
import { cantStart, doneToday } from './quests.js';

/** The aura's radius (tiles) at a Spirit level: 0.7 at 1, 2.2 at 99. */
export const auraRadius = (level) => 0.7 + 1.5 * Math.min(1, Math.max(0, (level - 1) / 98));
/** HP a second while resting: 2% of max, more with the Mend Campfire talent and the Contemplative's aura. */
export const restRate = (maxHp, fx = {}) => maxHp * 0.02 * (1 + (fx.campfirePct || 0) / 100) + maxHp * ((fx.auraHealPct || 0) / 100) / 5;

export function createSpirit(sys) {
  const { ctx, ui, cat, S } = sys, THREE = ctx.THREE;
  const seen = new Set();
  let ring = null, lastHp = 0, hurtAt = 0, restTick = 0, resting = false;
  try { for (const r of JSON.parse(sessionStorage.getItem('cit.sage') || '[]')) seen.add(r); } catch (e) {}
  if (THREE && ctx.scene) {
    const g = new THREE.RingGeometry(0.86, 1, 48);
    const m = new THREE.MeshBasicMaterial({ color: 0xffe9a0, transparent: true, opacity: 0.35, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending });
    ring = new THREE.Mesh(g, m);
    ring.rotation.x = -Math.PI / 2;
    ring.renderOrder = 2;
    ctx.scene.add(ring);
  }
  const campfireNear = (x, y) => (S.world.structures || []).some((s) => s.kind === 'campfire' && ms(s.until) > Date.now() && Math.hypot(s.x - x, s.y - y) < 3.2);
  /** The Sage's word on entering a region, once a session each. */
  function enter(region) {
    if (seen.has(region) || region === 'citadel') return;
    seen.add(region);
    try { sessionStorage.setItem('cit.sage', JSON.stringify([...seen])); } catch (e) {}
    const r = cat.regions.find((k) => k.id === region);
    if (r) ctx.chatLine('The Sage', `${r.virtue}. ${r.line}`, false);
  }
  /** The Sage's dailies with their state: [{ q, done, ready }]. */
  const dailies = (now = Date.now()) => cat.quests.filter((q) => q.kind === 'daily').map((q) => ({ q, done: doneToday(S.quests[q.key], now), ready: !cantStart(q, S.quests, S.levels, now) }));
  return {
    enter, dailies, resting: () => resting,
    update(dt, now) {
      const P = ctx.P, lvl = (S.levels && S.levels.spirit) || 1;
      if (ring) {
        const r = auraRadius(lvl) * (1 + Math.sin(now / 600) * 0.04);
        ring.scale.set(r, r, r);
        ring.position.set(P.x, (P.y || 0) + 0.06, P.z);
        ring.material.opacity = (resting ? 0.55 : 0.28) + Math.sin(now / 900) * 0.06;
      }
      const hp = ctx.hp(), max = ctx.stats().hp;
      if (hp < lastHp) hurtAt = now;
      lastHp = hp;
      resting = (campfireNear(P.x, P.z) || atAnchor('tavern', P.x, P.z, 1) || nearAnchor('garden', P.x, P.z, 0)) && now - hurtAt > 4000 && hp < max;
      if (resting && (restTick += dt) >= 0.5) {
        const add = Math.max(1, Math.round(restRate(max, sys.fx()) * restTick));
        restTick = 0;
        ctx.setHp(hp + add);
        if (Math.random() < 0.3) ctx.floatText(P.x, 2, P.z, `+${add}`, '#ffe9a0');
      }
    },
    anchor: ANCHORS.garden,
  };
}
