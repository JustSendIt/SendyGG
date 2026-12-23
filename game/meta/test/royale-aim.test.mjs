// Send Royale's aim: the spread is the same sum on the page and the server (royale/aim.js), so the tracer the page
// draws the moment you fire is the bullet the server traces.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { catalogueOf } from "../../public/js/meta/royale/map.js";
import { GUNS } from "../../public/js/meta/royale/arsenal.js";
import { aimFrom, coneOf, cool, heatAfter, seedOf, spreadDir } from "../../public/js/meta/royale/aim.js";
import { createMatch } from "../royale-match.mjs";

const GAME = path.join(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (f) => JSON.parse(readFileSync(path.join(GAME, "public/models/meta", f), "utf8"));
const CAT = catalogueOf(read("manifest.json").landmarks, read("rooms.json"), read("royale-shells.json"));
const angle = (a, b) => Math.acos(Math.max(-1, Math.min(1, a.x * b.x + a.y * b.y + a.z * b.z)));

test("royale aim: the first aimed shot standing still goes on the dot; moving, firing and the hip open the cone", () => {
  const AR = GUNS.assault, pump = GUNS.pump;
  assert.equal(coneOf(AR, { ads: true, spd: 0, heat: 0 }), 0, "aimed, still, cooled: dead on");
  assert.ok(coneOf(pump, { ads: true, spd: 0, heat: 0 }) > 0, "a shotgun's pellets always spread");
  const aimed = coneOf(AR, { ads: true, spd: 0, heat: 1 }), hip = coneOf(AR, { ads: false, spd: 0, heat: 1 });
  assert.ok(hip > aimed * 3, "the hip is far wider than the sights");
  assert.ok(coneOf(AR, { ads: false, spd: 8.8, heat: 1 }) > hip * 1.8, "a full run nearly doubles it");
  assert.ok(Math.abs(coneOf(AR, { ads: false, spd: 1.49 }) - coneOf(AR, { ads: false, spd: 1.51 })) < 1e-3, "no step at a threshold");
  assert.ok(coneOf(AR, { ads: false, heat: 3 }) > coneOf(AR, { ads: false, heat: 0 }) * 1.5, "holding the trigger opens it");
  // heat: each shot adds, a quarter second cools one
  let h = 0;
  for (let k = 0; k < 10; k++) h = heatAfter(h, 0.1, AR);
  assert.ok(h > 0.1 && h <= 3, `auto fire builds heat (${h.toFixed(2)})`);
  assert.equal(cool(h, 2), 0, "two seconds off the trigger: cold again");
});

test("royale aim: the same shot number turns the same aim into the same bullet, inside its cone", () => {
  const d = { x: 0.6, y: 0.1, z: -0.79 }, L = Math.hypot(d.x, d.y, d.z), aim = { x: d.x / L, y: d.y / L, z: d.z / L };
  const cone = (2 * Math.PI) / 180;
  const seen = new Set();
  for (let n = 1; n <= 200; n++) {
    const a = spreadDir(aim, cone, seedOf("me", n), 0), b = spreadDir(aim, cone, seedOf("me", n), 0);
    assert.deepEqual(a, b, "the page's and the server's are one");
    assert.ok(angle(aim, a) <= cone + 1e-9, "inside the cone");
    seen.add(a.x.toFixed(6));
  }
  assert.ok(seen.size > 190, "every shot its own");
  assert.notDeepEqual(spreadDir(aim, cone, seedOf("me", 5), 0), spreadDir(aim, cone, seedOf("you", 5), 0), "another player's fifth shot isn't yours");
  // spread evenly over the disc: about a quarter inside half the radius
  let inner = 0;
  for (let n = 1; n <= 2000; n++) if (Math.tan(angle(aim, spreadDir(aim, cone, seedOf("p", n), 0))) < Math.tan(cone) / 2) inner++;
  assert.ok(inner > 400 && inner < 600, `even over the disc (${inner} of 2000 inside half)`);
  // over the shoulder: the camera's ray starts level with your eyes, never behind the camera
  assert.equal(aimFrom({ x: 0, y: 2, z: 4 }, { x: 0, y: 0, z: -1 }, { x: 0.5, y: 1.5, z: 0 }), 4);
  assert.equal(aimFrom({ x: 0, y: 2, z: 4 }, { x: 0, y: 0, z: 1 }, { x: 0, y: 1.5, z: 0 }), 0);
});

test("royale aim: the server traces the page's shot where the page drew it (its number and cone), and rolls its own for a number that doesn't count up", () => {
  const M = createMatch({ id: "aim", seed: 4242, catalogue: CAT, people: [{ pid: "me", name: "Me" }] });
  const me = M.players.get("me");
  const city = M.map.places.find((p) => p.kind === "city");
  Object.assign(me, { state: "ground", x: city.x, z: city.z, y: M.map.heightAt(city.x, city.z), hist: [], spd: 0 });
  me.slots[0] = { id: "assault", rarity: 0, mag: 30 };
  me.cur = 0;
  const G = GUNS.assault, eye = { x: me.x, y: me.y + 1.5, z: me.z }, aim = { x: 0.8, y: 0, z: 0.6 };
  // the server's wall ray from the eye is the bullet's way: catch its direction
  const ways = [], ray = M.W.ray.bind(M.W);
  M.W.ray = (o, d, far) => (Math.abs(o.x - eye.x) + Math.abs(o.y - eye.y) + Math.abs(o.z - eye.z) < 1e-6 && ways.push({ ...d }), ray(o, d, far));
  let heat = 0, at = -9;
  for (let n = 1; n <= 6; n++) {
    M.t += 0.2;
    const cone = coneOf(G, { ads: false, spd: 0, heat: cool(heat, M.t - at) });
    heat = heatAfter(heat, M.t - at, G);
    at = M.t;
    const page = spreadDir(aim, cone, seedOf("me", n), 0);
    ways.length = 0;
    M.input("me", { t: "shot", o: [eye.x, eye.y, eye.z], d: [aim.x, aim.y, aim.z], ads: 0, n, c: cone });
    assert.equal(ways.length, 1, `shot ${n} traced`);
    assert.ok(Math.abs(ways[0].x - page.x) + Math.abs(ways[0].y - page.y) + Math.abs(ways[0].z - page.z) < 1e-12, `shot ${n}: the server's bullet is the page's tracer`);
  }
  assert.equal(me.out.filter((m) => m.t === "shot" && m.n).length, 6, "others are told its number and cone (their tracers)");
  // a page claiming a tighter cone than it has is held to 85% of the server's
  M.t += 0.2;
  M.input("me", { t: "shot", o: [eye.x, eye.y, eye.z], d: [aim.x, aim.y, aim.z], ads: 0, n: 7, c: 0 });
  const said = me.out.filter((m) => m.t === "shot").at(-1);
  assert.ok(said.c >= coneOf(G, { ads: false, spd: 0, heat: 0 }) * 0.85 - 1e-3, `held to the server's cone (${said.c})`);
  // a number that doesn't count up: the server's own roll (no number told)
  M.t += 0.2;
  M.input("me", { t: "shot", o: [eye.x, eye.y, eye.z], d: [aim.x, aim.y, aim.z], ads: 0, n: 3, c: 0.01 });
  assert.equal(me.out.filter((m) => m.t === "shot").at(-1).n, undefined);
  M.W.ray = ray;
});
