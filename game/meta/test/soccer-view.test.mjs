// Send Soccer on the screen: its five cameras and their zoom (soccer-cam.js), the pointers for what is out of the
// picture, no names over the players, the ball's glow and your own marker (markers.js, view.js).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as THREE from "three";
import { VIEWS, ZOOM, edgeAt, floorAt, nextView, soccerCam, uprightCam, viewAt, zoomBy } from "../../public/js/meta/sports/soccer-cam.js";
import { stadiumOfSport } from "../../public/js/meta/sports/stadiums.js";
import { field } from "../../public/js/meta/sports/rules/soccer.js";

const read = (f) => readFileSync(new URL(`../../public/${f}`, import.meta.url), "utf8");
const bowl = stadiumOfSport("soccer").bowl;
/** Where a pitch point (x, y up, z) lands in a camera's picture. */
function seen(c, x, y, z, aspect = 16 / 9) {
  const cam = new THREE.PerspectiveCamera(55, aspect, 0.1, 3000);
  cam.position.set(c.p[0], c.h, c.p[1]);
  cam.lookAt(c.l[0], c.l[2], c.l[1]);
  cam.updateMatrixWorld();
  return new THREE.Vector3(x, y, z).project(cam);
}
const spots = (size) => {
  const F = field(size), out = [];
  for (const x of [-0.95, -0.4, 0, 0.4, 0.95]) for (const z of [-0.97, -0.5, 0, 0.5, 0.97]) out.push([(x * F.W) / 2, 0.11, (z * F.L) / 2]);
  return out;
};

test("soccer cameras: the ball is in the picture from every angle but your own player's, at the default zoom, on every pitch", () => {
  for (const size of [1, 5, 7, 11])
    for (const { id } of VIEWS.filter((v) => v.id !== "you"))
      for (const ball of spots(size))
        for (const dir of [1, -1]) {
          const c = soccerCam({ view: id, size, ball, mine: [ball[0] * 0.7, ball[2] * 0.8], dir, bowl }), v = seen(c, ...ball);
          assert.ok(v.z < 1 && Math.abs(v.x) < 0.98 && Math.abs(v.y) < 0.98, `${size} ${id} ${ball}: ${v.x.toFixed(2)}, ${v.y.toFixed(2)}`);
        }
});

test("soccer cameras: zoomed all the way in, the broadcast still follows the ball; behind you, you are always in the picture", () => {
  for (const size of [5, 11])
    for (const ball of spots(size)) {
      const v = seen(soccerCam({ zoom: ZOOM.max, size, ball, mine: [0, 0], dir: 1, bowl }), ...ball);
      assert.ok(Math.abs(v.x) < 0.95 && Math.abs(v.y) < 0.95, `broadcast ${ball}: ${v.x.toFixed(2)}, ${v.y.toFixed(2)}`);
      for (const zoom of [ZOOM.min, 1, ZOOM.max])
        for (const dir of [1, -1]) {
          const me = [ball[0] * 0.9, ball[2] * 0.9], u = seen(soccerCam({ view: "you", zoom, size, ball: [0, 0.1, 0], mine: me, dir, bowl }), me[0], 1, me[1]);
          assert.ok(u.z < 1 && Math.abs(u.x) < 0.9 && Math.abs(u.y) < 0.95, `you ${zoom} ${me}: ${u.x.toFixed(2)}, ${u.y.toFixed(2)}`);
        }
    }
});

test("soccer cameras: never inside a stand or under the grass, at any angle and zoom", () => {
  for (const { id } of VIEWS)
    for (const size of [1, 7, 11])
      for (const zoom of [ZOOM.min, 1, 1.6, ZOOM.max])
        for (const ball of spots(size)) {
          const c = soccerCam({ view: id, zoom, size, ball, mine: [ball[0], ball[2]], dir: 1, bowl });
          assert.ok(c.h >= floorAt(c.p[0], c.p[1], bowl) - 1e-9 && c.h >= 1.6, `${id} ${zoom} ${ball}: ${c.h}`);
        }
});

test("soccer cameras: zooming in comes nearer, the default is 1, and the ends changing at the break is a cut", () => {
  const at = (zoom, view = "broadcast") => {
    const c = soccerCam({ zoom, view, ball: [0, 0.1, 0], mine: [0, 0], bowl });
    return view === "you" ? Math.hypot(c.p[0], c.h - 1.2, c.p[1]) : Math.hypot(c.p[0] - c.l[0], c.h - c.l[2], c.p[1] - c.l[1]);
  };
  for (const { id } of VIEWS) assert.ok(at(ZOOM.max, id) < at(1, id) && at(1, id) < at(ZOOM.min, id), id);
  assert.equal(zoomBy(NaN), 1);
  assert.equal(zoomBy(zoomBy(1, 1), -1), 1);
  assert.equal(zoomBy(99), ZOOM.max);
  assert.equal(zoomBy(0.01), ZOOM.min);
  const key = (view, dir) => soccerCam({ view, dir, ball: [0, 0, 0], mine: [0, 0] }).key;
  assert.notEqual(key("end", 1), key("end", -1));
  assert.equal(key("broadcast", 1), key("broadcast", -1));
  let v = VIEWS[0].id;
  for (const x of [...VIEWS.slice(1), VIEWS[0]]) assert.equal((v = nextView(v).id), x.id);
  assert.equal(viewAt("nonsense").id, "broadcast");
});

test("soccer cameras: a pointer for what is out of the picture, at the edge and the right way; none for what is in it", () => {
  const m = { top: 70, right: 30, bottom: 80, left: 30 };
  assert.equal(edgeAt({ x: 0.2, y: -0.3, z: 0.9 }, 1280, 800, m), null);
  const right = edgeAt({ x: 3, y: 0, z: 0.9 }, 1280, 800, m), up = edgeAt({ x: 0, y: 4, z: 0.9 }, 1280, 800, m), behind = edgeAt({ x: 0.5, y: 0, z: 1.2 }, 1280, 800, m);
  assert.ok(right.x === 1250 && Math.abs(right.a) < 1e-9);
  assert.ok(up.y === 70 && Math.abs(up.a + Math.PI / 2) < 1e-9);
  assert.ok(behind.x === 30, "something behind the camera is pointed to the other way round");
  for (const v of [{ x: 9, y: 9, z: 0.5 }, { x: -2, y: -7, z: 0.5 }, { x: 0, y: 0, z: 1.5 }]) {
    const e = edgeAt(v, 375, 812, m);
    assert.ok(e.x >= 30 && e.x <= 345 && e.y >= 70 && e.y <= 732, JSON.stringify(e));
  }
});

test("soccer's screen: no names over the players, a glowing ball, your own ring and arrow, and the camera's controls said", () => {
  const view = read("js/meta/sports/view.js"), main = read("js/sports/main.js"), marks = read("js/meta/sports/markers.js");
  assert.match(view, /D\.sport === "soccer" \|\| \(!r\.human && \(!r\.npc \|\| CROWDED\.has\(D\.sport\)\)\)\) return null/);
  assert.match(view, /if \(D\.sport !== "putt"\) \(D\.marks = createMarkers\(D\.g, D\.sport, \{ soft: Boolean\(meta\.full\), r: BALL\[D\.sport\]\?\.\[0\] \}\)\)/); // (every sport: its ball glows; on its own page round the ball, not over it)
  assert.match(marks, /depthTest: false[\s\S]*glow/, "the ball's glow shows through players");
  assert.match(main, /view\?\.you\(FIELD, S\.live \? S\.idx : -1, /, "the marker follows the player you control now");
  for (const k of ["KeyV", "Equal", "Minus", "wheel", "pointerdown"]) assert.ok(main.includes(`"${k}"`), k);
});

test("basketball and hockey on a phone held upright: from behind your side, up the court you attack, over the seats", async () => {
  const { STADIUMS } = await import("../../public/js/meta/sports/stadiums.js");
  for (const [sport, hz, rim] of [["hoops", 14.3, 11], ["hockey", 30, 15]]) {
    const bowl = STADIUMS.find((x) => x.sport === sport).bowl;
    for (const dir of [1, -1]) for (const z of [-hz, 0, hz]) for (const x of [-rim * 0.6, 0, rim * 0.6]) {
      const c = uprightCam({ sport, ball: [x, 1, z], mine: [x * 0.5, z - dir * 3], dir, bowl });
      assert.ok((c.l[1] - c.p[1]) * dir > 10, `${sport}: it looks the way you attack`);
      assert.ok(c.h >= floorAt(c.p[0], c.p[1], bowl), `${sport}: over the rail and the seats`);
      assert.ok(Math.abs(c.p[0]) < bowl.ax, `${sport}: inside the stand's side`);
      assert.equal(c.key, `${sport}-up${dir}`); // (a cut only when the ends change)
    }
  }
});
