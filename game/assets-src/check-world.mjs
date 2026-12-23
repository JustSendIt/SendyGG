// Loads every world GLB with three.js's own GLTFLoader (as the client will) and checks the contract of
// UNIVERSE.md §3 and README.md: it parses; a landmark carries Door and Emblem where its manifest entry says,
// stands on the ground and is as tall as the manifest says; triangles are within budget; there are no
// textures; the clips are the manifest's (an 8 s Idle, then a 1 s DoorOpen that moves only the door's two
// leaves); a doorway [w, h] is at least 3 × 3.5 m, and leaves come with DoorOpen; every Neon_* material is emissive.
//
//   node game/assets-src/check-world.mjs        (exit 1 on any failure)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const THREE = await import(ROOT + '/node_modules/three/build/three.module.js');
const { GLTFLoader } = await import(ROOT + '/node_modules/three/examples/jsm/loaders/GLTFLoader.js');
const DIR = ROOT + '/game/public/models/meta';
const man = JSON.parse(fs.readFileSync(DIR + '/manifest.world.json', 'utf8'));
const loader = new GLTFLoader();
const parse = (buf) => new Promise((ok, bad) => loader.parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), '', ok, bad));
let fails = 0, n = 0, totalTris = 0, totalBytes = 0;
const neon = new Set(), mats = new Set();
for (const [kind, budget] of [['landmarks', 25000], ['props', 3000]]) {
  for (const [id, e] of Object.entries(man[kind])) {
    const buf = fs.readFileSync(path.join(DIR, e.file));
    totalBytes += buf.length; n++;
    const g = await parse(buf);
    let tris = 0, tex = 0;
    g.scene.traverse((o) => {
      if (o.isMesh) {
        const geo = o.geometry;
        tris += (geo.index ? geo.index.count : geo.attributes.position.count) / 3;
        for (const m of [].concat(o.material)) {
          mats.add(m.name);
          if (m.map) tex++;
          if (m.name.startsWith('Neon_')) { neon.add(m.name); if (m.emissive.getHex() === 0) { console.log('FAIL', id, 'non-emissive', m.name); fails++; } }
        }
      }
    });
    totalTris += tris;
    const bad = [];
    if (tris > budget) bad.push('tris ' + tris);
    if (tex) bad.push('textures');
    if (kind === 'landmarks') {
      const door = g.scene.getObjectByName('Door'), emb = g.scene.getObjectByName('Emblem');
      if (!door || !emb) bad.push('no Door/Emblem');
      else {
        const dp = door.getWorldPosition(new THREE.Vector3()), ep = emb.getWorldPosition(new THREE.Vector3());
        if (Math.abs(dp.x - e.door[0]) > 0.02 || Math.abs(dp.z - e.door[1]) > 0.02) bad.push('door mismatch ' + dp.toArray());
        if (Math.abs(ep.y - e.emblem[1]) > 0.02) bad.push('emblem mismatch');
      }
      const box = new THREE.Box3().setFromObject(g.scene, true);
      if (Math.abs(box.max.y - e.height) > 0.05) bad.push('height ' + box.max.y.toFixed(2) + ' vs ' + e.height);
      // (a part may be set into the ground, down to 0.35 m: a crooked hall's low corner, a waterwheel in its race,
      // rooted crystals; the floor at the door is level with it: meta/test/floors.test.mjs)
      if (box.min.y < (kind === 'landmarks' ? -0.35 : -0.01)) {
        let low = null;
        g.scene.updateMatrixWorld(true);
        g.scene.traverse((o) => { if (!o.isMesh) return; const p = o.geometry.attributes.position, v = new THREE.Vector3();
          for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld); if (!low || v.y < low.y) low = { y: v.y, x: v.x, z: v.z, name: o.name }; } });
        bad.push('below ground ' + JSON.stringify(low));
      }
    }
    const names = g.animations.map((a) => a.name);
    if (names.join() !== (e.clips ?? []).join()) bad.push('clips ' + names + ' vs ' + (e.clips ?? []));
    const idle = g.animations.find((a) => a.name === 'Idle'), open = g.animations.find((a) => a.name === 'DoorOpen');
    if (idle && Math.abs(idle.duration - 8) > 0.05) bad.push('clip length ' + idle.duration);
    if (open) {
      const moved = new Set(open.tracks.map((t) => t.name.split('.')[0]));
      if (Math.abs(open.duration - 1) > 0.05) bad.push('DoorOpen length ' + open.duration);
      if (moved.size !== 2 || [...moved].some((n) => !/_Door[LR]$/.test(n))) bad.push('DoorOpen moves ' + [...moved]);
    }
    if (kind === 'landmarks') {
      if (e.doorway && (e.doorway[0] < 2.99 || e.doorway[1] < 3.49)) bad.push('doorway ' + e.doorway);
      if (open && !e.doorway) bad.push('DoorOpen without a doorway');
      const gate = !g.scene.getObjectByName(`Place_${id}_DoorL`);
      if (gate === Boolean(open)) bad.push(open ? 'DoorOpen without leaves' : 'leaves without DoorOpen');
    }
    if (bad.length) { fails++; console.log('FAIL', kind, id, bad.join('; ')); }
  }
}
console.log(`checked ${n} files: ${fails} failing; ${totalTris} triangles, ${(totalBytes / 1048576).toFixed(2)} MB; ${mats.size} materials, Neon: ${[...neon].sort().join(' ')}`);
process.exit(fails ? 1 : 0);
