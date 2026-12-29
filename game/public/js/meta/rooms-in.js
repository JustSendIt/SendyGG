// Walk into the buildings (the Crystal Palace's world, worlds.js): a landmark whose model has a real doorway (the
// manifest's `doorway: [w, h]`, from the exteriors' parts_more.py) and a room that fits it (public/models/meta/
// rooms.json, tools/room-fit.mjs: the biggest room wholly inside its shell, and where it stops short of the doorway a
// vestibule through to it) is hollow there. The owner, 2026-12-06: "the insides of the buildings fit perfectly inside
// without the walls extruding outside covering the designs outside ... make the insides of the buildings realistic".
// Its solid body collider becomes the building less its room and the way in (a lintel over it, solid over the room's
// ceiling, a roof you can still stand on); its door leaves slide open as you come near (bake.js `door.set(k)`); and
// inside, built only while you're close, a furnished room of its kind: plaster walls over a wainscot, skirting and
// cornice, a floor of its own (boards, tiles, stone, concrete, carpet), lights in the ceiling, and the furniture of
// what the place does (one of nine archetypes), every piece solid to walk into, down either side of an aisle from the
// door to the counter at the back whose E opens the place, just as its door always has (and still does, from outside).
//   const rooms = createRooms({ root, colliders, interact, player, open, fits, camera });   rooms.attach(pl, fit);   rooms.update(dt, t)
// While the camera is in a room or its vestibule (both closed all round: walls, ceiling, floor), its building's own
// model is hidden: `pl.inRoom` (world.js hides `pl.grp` with it). Nothing of the outside then shows through the room's
// floor, which lies a centimetre over the door's sill: the Send tile's ground neon and paving under the building reach
// 4–5 cm, a few bodies' bases 13–27 cm (meta/test/rooms-inside.test.mjs).
// Cost: a room is 2 merged meshes (lit and its lights) plus its moving parts, at most ROOMS_LIVE at once, the nearest.
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { PAL, neon, paint, toy } from "./mats.js";
import { BUILDING_GLOW, linearOf, luminance } from "./building-neon.js";
import { VIEW } from "./view.js";
import { archetypeOf } from "./rooms-kinds.js";
import { CENTRE, FAMILY, calm, dressShell, makePart, vaultDoor } from "./rooms-kit.js";
import { DRESS } from "./rooms-dress.js";
import { CIVIC_CENTRE, CIVIC_FAMILY } from "./rooms-civic.js";
import { TRADE_CENTRE, TRADE_FAMILY } from "./rooms-trade.js";
import { LIFE_CENTRE, LIFE_FAMILY } from "./rooms-life.js";
import { LODGE_CENTRE, LODGE_DRESS, LODGE_FAMILY, lodgeFurniture } from "./rooms-lodge.js";
import { FINISH } from "./rooms-finish.js";
import { plainGeo as strip } from "../helpers.js";

// every building's centrepiece and every family's dressing (rooms-kit.js: the vault family; rooms-civic.js: hall,
// observatory; rooms-trade.js: market, workshop, arcade; rooms-life.js: greenhouse, barracks, studio; rooms-lodge.js:
// the ski lodges and gear huts, which aren't landmarks: house(), below)
const CENTRES = { ...CENTRE, ...CIVIC_CENTRE, ...TRADE_CENTRE, ...LIFE_CENTRE, ...LODGE_CENTRE }, FAMILIES = { ...FAMILY, ...CIVIC_FAMILY, ...TRADE_FAMILY, ...LIFE_FAMILY, ...LODGE_FAMILY };
const DRESSES = { ...DRESS, ...LODGE_DRESS };

const NEAR = 24; // m from a room's doorway: it's built (× the render distance, never under 3/4 of it: a phone's Low still
const FAR = 36; // builds it before you're at the door) and let go past this (from the doorway: the bigger the building, the farther its middle)
const ROOMS_LIVE = 2;
const OPEN_AT = 7; // m from its doorway a door starts opening
const STEP_UP = 0.52; // m: a building's floor at most this over the ground, a step up onto it (world.js; a bigger building's sill sits higher)
export const ROOM = { aisle: 1.3, counter: 3.2 };
/** The view a room is judged from (meta/test/rooms-view.test.mjs) and pictured from: a step inside its doorway on the
 *  aisle, a head over a player's, looking straight up the aisle to the foot of the back wall; room frame (x across from
 *  its middle, z from the back wall to the door, y up from its floor). fov: a wide screen's, a phone's. */
export const DOOR_VIEW = { in: 0.6, eye: 2.3, lookIn: 0.8, lookY: 1.2, fov: { wide: 62, tall: 75 } }; // half the width kept clear from the door to the counter; m deep the counter's end is kept for it
// The room's floor: its top just over the building's own (the model's tile, where you stand: world.js's tile collider),
// a centimetre, so the two never flicker and nobody's feet sink into it; a rug or a mat on it a few millimetres more.
// Nothing in a room is a floor raised over that (the owner, 2026-12-08: "make sure no inside of a building has a floor
// that is raised"): no stage, no dais, no step (meta/test/floors.test.mjs).
export const FLOOR_TOP = 0.01;
const RUG = 0.006; // m: how thick a rug, a runner or a mat on the floor

const box = (w, h, d, x, y, z, ry = 0) => strip(new THREE.BoxGeometry(w, h, d).rotateY(ry).translate(x, y, z));
const cyl = (r0, r1, h, x, y, z, n = 16) => strip(new THREE.CylinderGeometry(r1, r0, h, n).translate(x, y + h / 2, z));
const glowPaint = (geo, hex) => paint(geo, hex, 1 / luminance(...linearOf(hex)));
const shade = (hex, k) => `#${new THREE.Color(hex).multiplyScalar(k).getHexString()}`;

const WOOD = "#8a6646", DARK = "#4a3a2e", METAL = "#9aa3b5", BRASS = "#d9b65a";

/**
 * @param o.root      where rooms are added (the world's land group)
 * @param o.colliders collide.js
 * @param o.interact  interact.js
 * @param o.player    the player (pos)
 * @param o.open      (id) => go into the place (world.js enterPlace: its panel)
 * @param o.fits      rooms.json: { id: { box: [x0, x1, z0, z1], h, vest } } in the model's metres (room-fit.mjs)
 */
export function createRooms({ root, colliders, interact, player, open, fits = {}, camera = null }) {
  const list = [];
  let slow = 1, calmAt = -Infinity;

  /**
   * A landmark has arrived (world.js swapIn): if its model has a doorway and a room fits it, its body becomes the
   * building less that room. f: { k, door: Vector3 (local, unscaled), mid: Box3 (local, unscaled), entry, baked }
   */
  function attach(pl, { k, door, mid, entry, baked }) {
    const fit = fits?.[pl.p.id];
    if (!entry?.doorway || !fit || mid.isEmpty()) return false;
    const p = pl.p, c = Math.cos(p.ry), s = Math.sin(p.ry);
    const at = (lx, lz) => ({ x: p.x + lx * c + lz * s, z: p.z - lx * s + lz * c });
    // the body (as world.js had it), the room's hollow in it, the way in through the front
    const bx0 = mid.min.x * k, bx1 = mid.max.x * k, bz0 = mid.min.z * k, bz1 = (door.z - 0.25) * k;
    const [fx0, fx1, fz0, fz1] = fit.box.map((v) => v * k);
    const H = (entry.height ?? 12) * k, Hr = fit.h * k, dh = entry.doorway[1] * k, dx = door.x * k, dw = (entry.doorway[0] + 0.2) * k;
    const [ox0, ox1] = fit.vest ? [fit.vest[0] * k, fit.vest[1] * k] : [dx - dw / 2, dx + dw / 2];
    const floor = Math.min(STEP_UP, door.y * k);
    colliders.remove(pl.body);
    const tag = `place:${p.id}`;
    const wall = (lx0, lz0, lx1, lz1, y0 = 0, y1 = H) => {
      if (lx1 - lx0 < 0.05 || lz1 - lz0 < 0.05 || y1 - y0 < 0.05) return null;
      const cc = at((lx0 + lx1) / 2, (lz0 + lz1) / 2);
      return colliders.box({ ...cc, ry: p.ry, hw: (lx1 - lx0) / 2, hd: (lz1 - lz0) / 2, y0, y1, walk: false, roof: false, tag });
    };
    const walls = [
      wall(bx0, bz0, fx0, bz1), // beside the room, the whole depth
      wall(fx1, bz0, bx1, bz1),
      wall(fx0, bz0, fx1, fz0), // behind it
      wall(fx0, fz1, ox0, bz1), // in front of it, either side of the way in
      wall(ox1, fz1, fx1, bz1),
      wall(ox0, fz1, ox1, bz1, floor + Math.min(dh, Hr), H), // over the way in
      wall(fx0, fz0, fx1, fz1, floor + Hr, H - 0.4), // over the room: its ceiling up to the roof
    ].filter(Boolean);
    // the roof still holds a rocket coming down onto it
    const cc = at((bx0 + bx1) / 2, (bz0 + bz1) / 2);
    walls.push(colliders.box({ ...cc, ry: p.ry, hw: (bx1 - bx0) / 2, hd: (bz1 - bz0) / 2, y0: H - 0.4, y1: H, walk: true, wall: false, tag }));
    pl.body = walls[0];
    pl.walls = walls; // (world.js lets them all go if the model comes again)
    const kind = archetypeOf(p.id, pl.cat);
    const old = list.findIndex((r) => r.pl === pl);
    if (old >= 0) (drop(list[old]), list.splice(old, 1));
    list.push({ pl, kind, walls, at, fx0, fx1, fz0, fz1, ox0, ox1, bx0, bx1, bz0, bz1, H, Hr, dh, floor, doorAt: at((ox0 + ox1) / 2, bz1), baked, room: null, k: 0 });
    return true;
  }

  /**
   * A house that isn't one of the landmarks (the ski lodges and gear huts, ski/houses.js), by its own metres: its middle
   * on the ground at x, y, z, turned ry (its front, +z). body: [x0, x1, z0, z1] and H, its walls outside (z1 the doorway's
   * plane); room: the same, h high inside; way: [x0, x1] and dh, the doorway; floor: over the ground. centre: its
   * centrepiece's name; grp: its model, hidden while the camera is in the room; door: { set(k) }, its leaves (0 shut,
   * 1 open); verb, open: E at the counter. Its walls become solid here, with the way in (solid: false, where they
   * already are: Send Royale's island has them, royale/map.js solids).
   */
  function house({ id, name, kind = "lodge", centre = null, fam = PAL.acid, x, y, z, ry, floor = 0, body, H, room, h, way, dh, grp = null, door = null, verb = "Open", open: onOpen = null, solid = true }) {
    const c = Math.cos(ry), s = Math.sin(ry), at = (lx, lz) => ({ x: x + lx * c + lz * s, z: z - lx * s + lz * c });
    const [bx0, bx1, bz0, bz1] = body, [fx0, fx1, fz0, fz1] = room, [ox0, ox1] = way, fl = y + floor, tag = `house:${id}`;
    const wall = (lx0, lz0, lx1, lz1, y0 = y - 1, y1 = y + H) => !solid ? null : colliders.box({ ...at((lx0 + lx1) / 2, (lz0 + lz1) / 2), ry, hw: (lx1 - lx0) / 2, hd: (lz1 - lz0) / 2, y0, y1, walk: false, roof: false, tag });
    const walls = [
      wall(bx0, bz0, fx0, bz1), wall(fx1, bz0, bx1, bz1), // beside the room, behind it, in front of it either side of the way in
      wall(fx0, bz0, fx1, fz0), wall(fx0, fz1, ox0, bz1), wall(ox1, fz1, fx1, bz1),
      wall(ox0, fz1, ox1, bz1, fl + dh), wall(fx0, fz0, fx1, fz1, fl + h), // over the way in, over the room
    ].filter(Boolean);
    const pl = { p: { id, x, z, ry, name }, cat: null, fam, body: walls[0] ?? null, walls, grp, inRoom: false };
    list.push({ pl, kind, centre, verb, open: onOpen, house: true, walls, at, fx0, fx1, fz0, fz1, ox0, ox1, bx0, bx1, bz0, bz1, H, Hr: h, dh, floor: fl, doorAt: at((ox0 + ox1) / 2, bz1), baked: door ? { door } : null, room: null, k: 0 });
    return list.at(-1);
  }

  function build(r) {
    const { pl, kind } = r, F = FINISH[kind] ?? FINISH.hall;
    const W = r.fx1 - r.fx0, D = r.fz1 - r.fz0, Hr = r.Hr, fam = pl.fam ?? PAL.lime;
    const cx = (r.fx0 + r.fx1) / 2, cz = (r.fz0 + r.fz1) / 2, ax = (r.ox0 + r.ox1) / 2 - cx, ow = r.ox1 - r.ox0, oh = Math.min(r.dh, Hr - 0.3);
    const g = new THREE.Group();
    g.name = `room-${pl.p.id}`;
    const mid = r.at(cx, cz);
    g.position.set(mid.x, r.floor, mid.z);
    g.rotation.y = pl.p.ry;
    const lit = [], glow = [], movers = [], cols = [], boxes = [];
    const add = (geo, col) => lit.push(paint(geo, col));
    const lamp = (geo, col = "#ffffff") => glow.push(glowPaint(geo, col));
    /** Something solid to walk into (room frame: its middle x, z, w across, d deep, h tall; walk: you can stand on it). */
    const solid = (x, z, w, d, h, walk = false, who = "") => {
      boxes.push({ x, z, w, d, h, who });
      const wc = r.at(cx + x, cz + z);
      // (the camera looks through the furniture, so it doesn't jump round you; not through the centrepiece, the room's
      // biggest piece, on the aisle: turned to the door mid-room, the lower camera indoors would sit inside it)
      cols.push(colliders.box({ ...wc, ry: pl.p.ry, hw: w / 2, hd: d / 2, y0: r.floor - 0.05, y1: r.floor + h, walk, wall: true, cam: who === "centre", tag: `room:${pl.p.id}` }));
    };
    const moving = (mesh, step) => (movers.push({ mesh, step }), mesh);
    const mover = (geo, color, step, glowing = false) => {
      const mat = (glowing ? neon(color, BUILDING_GLOW) : toy(color, { rough: 0.5 })).clone(); // (its own: some change colour)
      mat.userData.own = true;
      return moving(new THREE.Mesh(geo, mat), step);
    };

    // --- the shell, seen from inside --------------------------------------------------------------------------------
    // the floor: boards (planks across), tiles or stone (a checker), concrete or carpet (broad slabs)
    const fl = F.floor, cell = fl === "boards" ? 0.22 : fl === "tiles" ? 0.6 : fl === "stone" ? 1.2 : 2.4;
    if (fl === "boards")
      for (let i = 0, x = -W / 2; x < W / 2 - 0.01; i++, x += cell) {
        const w = Math.min(cell, W / 2 - x);
        add(box(w - 0.01, 0.04, D, x + w / 2, FLOOR_TOP - 0.02, 0), F.f[i % 2]);
      }
    else
      for (let i = 0, z = -D / 2; z < D / 2 - 0.01; i++, z += cell)
        for (let j = 0, x = -W / 2; x < W / 2 - 0.01; j++, x += cell) {
          const w = Math.min(cell, W / 2 - x), d = Math.min(cell, D / 2 - z);
          add(box(w - 0.015, 0.04, d - 0.015, x + w / 2, FLOOR_TOP - 0.02, z + d / 2), F.f[(i + j) % 2]);
        }
    // the grout under it all: the joints between boards and tiles go down to it, not through to the building's own ground
    add(box(W, 0.01, D, 0, FLOOR_TOP - 0.035, 0), shade(F.f[0], 0.45));
    add(box(W, 0.06, D, 0, Hr + 0.03, 0), shade(F.wall, 0.98)); // the ceiling
    // the walls: plaster over a wainscot with its rail, a skirting board, a cornice; the front either side of and over
    // the way in
    const wallRun = (x0, x1, z, face) => {
      const w = x1 - x0, x = (x0 + x1) / 2;
      if (w < 0.05) return;
      add(box(w, Hr, 0.08, x, Hr / 2, z), F.wall);
      add(box(w, 1.1, 0.04, x, 0.55, z + face * 0.06), F.wains);
      add(box(w, 0.06, 0.06, x, 1.12, z + face * 0.08), F.trim);
      add(box(w, 0.16, 0.05, x, 0.08, z + face * 0.08), shade(F.wains, 0.8));
      add(box(w, 0.2, 0.18, x, Hr - 0.1, z + face * 0.1), F.trim);
    };
    wallRun(-W / 2, W / 2, -D / 2, 1);
    for (const sx of [-1, 1]) {
      add(box(0.08, Hr, D, (sx * W) / 2, Hr / 2, 0), F.wall);
      add(box(0.04, 1.1, D, sx * (W / 2 - 0.06), 0.55, 0), F.wains);
      add(box(0.06, 0.06, D, sx * (W / 2 - 0.08), 1.12, 0), F.trim);
      add(box(0.05, 0.16, D, sx * (W / 2 - 0.08), 0.08, 0), shade(F.wains, 0.8));
      add(box(0.18, 0.2, D, sx * (W / 2 - 0.1), Hr - 0.1, 0), F.trim);
      for (let z = -D / 2 + 2.5; z < D / 2 - 1.5; z += 3) add(box(0.14, Hr - 0.3, 0.5, sx * (W / 2 - 0.1), (Hr - 0.3) / 2, z), shade(F.wall, 0.94)); // (pilasters)
    }
    wallRun(-W / 2, ax - ow / 2, D / 2, -1);
    wallRun(ax + ow / 2, W / 2, D / 2, -1);
    add(box(ow, Hr - oh, 0.08, ax, oh + (Hr - oh) / 2, D / 2), F.wall);
    add(box(ow + 0.3, 0.16, 0.2, ax, oh + 0.08, D / 2 - 0.08), F.trim); // (the doorway's head, inside)
    // the vestibule: through from the room's front to the building's doorway
    const vd = r.bz1 - r.fz1;
    if (vd > 0.3) {
      const vz = D / 2 + vd / 2;
      for (const sx of [-1, 1]) add(box(0.08, oh + 0.2, vd, ax + (sx * ow) / 2, (oh + 0.2) / 2, vz), F.wall);
      add(box(ow, 0.06, vd, ax, oh + 0.23, vz), shade(F.wall, 0.98));
      add(box(ow, 0.04, vd, ax, FLOOR_TOP - 0.02, vz), F.f[0]);
      lamp(box(ow * 0.5, 0.04, 0.5, ax, oh + 0.18, vz));
    }
    // lights in the ceiling: a grid of crystal pendants, and the kit's shell (rooms-kit.js): raised panels, dentils,
    // ribs, the inlaid border and medallion, the glazed lantern (the Crystal Palace's touch)
    const nx = Math.max(1, Math.round(W / 3.2)), nz = Math.max(1, Math.round(D / 3.2)), lamps = [];
    for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) lamps.push([-W / 2 + (W * (i + 0.5)) / nx, -D / 2 + (D * (j + 0.5)) / nz]);
    dressShell({ add, lamp }, { W, D, Hr, F, kind, ax, ow, lamps, floorTop: FLOOR_TOP, rug: RUG });

    // --- the back of the room: the place's centrepiece on the line you see from the door, the counter beside it ------
    // (the owner, 2026-12-08: the centrepiece is the room's point, the first thing you see from the doorway. It stands
    // on the floor at the aisle's end, drawn at the kit's size and scaled up about its foot as far as the room lets it
    // (`s`); the counter, where E opens the place, stands beside it: a wing either side in a wide room, one in a narrower,
    // along the side wall in the narrowest. meta/test/rooms-view.test.mjs holds every room to it.)
    const back = -D / 2, xl = -W / 2 + 0.35, xr = W / 2 - 0.35, bw = Math.min(3.2, W - 1.4), clampX = (x, half) => Math.max(xl + half, Math.min(xr - half, x));
    const bx = clampX(ax, bw / 2), centre = CENTRES[r.centre ?? pl.p.id], dress = DRESSES[kind] ?? DRESS.hall;
    // (its width: a third of the room's, but in a shallow room no wider than a phone sees across at its front)
    const zz = back + 1.45, dist = D / 2 - DOOR_VIEW.in - zz, phone = 2 * (D - 2.5) * Math.tan(Math.atan(Math.tan((DOOR_VIEW.fov.tall * Math.PI) / 360) * (390 / 844))) * 0.95;
    const zw = Math.min(Math.max(1.6, Math.min(3.2, W * 0.3)), Math.max(1.0, phone));
    let zx = clampX(ax, zw / 2), wings = [];
    const span = (sx) => (sx < 0 ? zx - zw / 2 - 0.15 - xl : xr - zx - zw / 2 - 0.15);
    if (!centre) {
      const cw = Math.min(4.2, W - 1.2, Math.max(1.8, W * 0.5));
      wings = [{ x: clampX(ax, cw / 2), z: back + 1.9, wx: cw, dz: 0.9, face: [0, 1] }];
    } else {
      for (const sx of [-1, 1]) if (span(sx) >= 1.2) wings.push({ sx, w: Math.min(2.4, span(sx)) });
      if (wings.length === 2 && W < 8) wings.splice(span(-1) >= span(1) ? 1 : 0, 1);
      wings = wings.map(({ sx, w }) => ({ x: zx + sx * (zw / 2 + 0.15 + w / 2), z: back + 1.9, wx: w, dz: 0.9, face: [0, 1] }));
      if (!wings.length) {
        const sx = xr - ax >= ax - xl ? 1 : -1;
        zx = sx > 0 ? Math.min(zx, xr - 1.05 - zw / 2) : Math.max(zx, xl + 1.05 + zw / 2);
        wings = [{ x: sx > 0 ? xr - 0.45 : xl + 0.45, z: back + 1.5, wx: 0.9, dz: 1.8, face: [-sx, 0], side: true }];
      }
    }
    const main = wings.reduce((a, b) => (Math.abs(a.x - ax) <= Math.abs(b.x - ax) ? a : b)), kx = main.x;
    const top = kind === "vault" || kind === "observatory" ? BRASS : "#efe9dc";
    for (const k of wings) {
      add(box(k.wx, 1.05, k.dz, k.x, 0.525, k.z), WOOD);
      add(box(k.wx + 0.12, 0.06, k.dz + 0.1, k.x, 1.08, k.z), top);
      // (its front, to the aisle: the family's colour along it and a lit line under its top)
      const [fx, fz] = k.face, fl = fx ? k.dz : k.wx, px = k.x + fx * (k.wx / 2 + 0.03), pz = k.z + fz * (k.dz / 2 + 0.03), ry = fx ? Math.PI / 2 : 0;
      add(box(fl, 0.08, 0.04, px, 1.0, pz, ry), fam);
      lamp(box(fl - 0.2, 0.03, 0.03, px + fx * 0.02, 1.0, pz + fz * 0.02, ry), fam);
      solid(k.x, k.z, k.wx + 0.1, k.dz + 0.1, 1.1, false, "counter");
    }
    // the place's board, a band up under the cornice on the back wall
    if (centre) add(box(bw, 0.34, 0.06, bx, Hr - 0.62, back + 0.08), shade(fam, 0.6)), lamp(box(bw - 0.2, 0.05, 0.04, bx, Hr - 0.5, back + 0.12), fam);
    else add(box(bw, 1.4, 0.06, bx, 2.6, back + 0.08), shade(fam, 0.6)), lamp(box(bw - 0.2, 0.06, 0.04, bx, 3.25, back + 0.12), fam);
    // the family's own dressing round the walls and on its counters, and the place's centrepiece
    const part = (pieces, step, opts) => moving(makePart(pieces, opts), step);
    const s = centre ? Math.max(0.65, Math.min(2, (Hr - 0.9) / 2.6, zw / 1.5, Math.max(1, 0.3 + dist * 0.15))) : 1;
    const kctx = { add, lamp, solid, part, fam, Hr, W, D, back, ax, kx, cw: main.wx, wings, floorTop: FLOOR_TOP, rug: RUG, Z: { x: zx, z: zz, w: zw, d: 0.85, h: Math.min(Hr - 1.1, 2.8) } };
    FAMILIES[kind]?.(kctx);
    for (const k of wings) dress.counter(kctx, k);
    let cg = null;
    const cbox = new THREE.Box3();
    if (centre) {
      // (drawn about its foot (zx, 0, zz) at the kit's size, scaled by s into the room: its geometry here, its moving
      // parts in a group scaled the same, its solids scaled with them; anything it lays on the room itself, unscaled)
      const T = (geo) => {
        if (s !== 1) geo.translate(-zx, 0, -zz).scale(s, s, s).translate(zx, 0, zz);
        geo.computeBoundingBox();
        // (the centrepiece's body; not a rod or a chain it hangs from up to the ceiling)
        const b = geo.boundingBox;
        if (!(b.max.x - b.min.x < 0.06 && b.max.z - b.min.z < 0.06 && b.max.y - b.min.y > 0.4)) cbox.union(b);
        return geo;
      };
      cg = new THREE.Group();
      cg.position.set(zx * (1 - s), 0, zz * (1 - s));
      cg.scale.setScalar(s);
      centre({
        ...kctx,
        Hr: Hr / s, floorTop: FLOOR_TOP / s, rug: RUG / s, back: zz + (back - zz) / s,
        Z: { x: zx, z: zz, w: zw / s, d: 0.85, h: Math.min(2.8, (Hr - 0.9) / s) },
        add: (geo, col) => add(T(geo), col),
        lamp: (geo, col) => lamp(T(geo), col),
        solid: (x, z, w, d, h, walk) => solid(zx + s * (x - zx), zz + s * (z - zz), w * s, d * s, h * s, walk, "centre"),
        part: (pieces, step, opts) => {
          const m = makePart(pieces, opts);
          cg.add(m);
          movers.push({ mesh: m, step, own: true });
          return m;
        },
        room: { add, lamp, part, Hr, back, s },
      });
    }
    // against the back wall either side of it, what the place keeps (not in front of a vault's great door: furnish()
    // hangs it on the back wall where this says)
    const vr = Math.min(1.5, Hr / 2 - 0.5), vx = kind === "vault" && !centre?.door && W > 8 ? ax + (ax > 0 ? -2.8 : 2.8) : null;
    const vdoor = vx !== null && Math.abs(vx) < W / 2 - vr - 0.35 ? vx : null;
    const cx0 = centre ? zx - zw / 2 - 0.1 : kx - main.wx / 2 - 0.25, cx1 = centre ? zx + zw / 2 + 0.1 : kx + main.wx / 2 + 0.25;
    for (const [i, a, b] of [[0, -W / 2 + 0.15, cx0], [1, cx1, W / 2 - 0.15]]) {
      const sw = Math.min(2.2, b - a);
      if (sw < 0.7) continue;
      const x = i === 0 ? b - sw / 2 : a + sw / 2, sh = Math.min(2.4, Hr - 0.5);
      if (vdoor !== null && Math.abs(x - vdoor) < sw / 2 + vr + 0.25) continue;
      dress.stock(kctx, x, sw, sh, i);
    }

    // --- the furniture of what it does, down either side of the aisle, and plants by the door ------------------------
    const A = ROOM.aisle, L = { x0: -W / 2 + 0.3, x1: ax - A - 0.2 }, R = { x0: ax + A + 0.2, x1: W / 2 - 0.3 };
    const z0 = back + ROOM.counter, z1 = D / 2 - 0.9;
    /** Down each side (its x range) from z0 to z1, a piece every `pitch` m, `d` deep against its wall (where it fits). */
    const along = (pitch, d, f) => {
      for (const [S, sx] of [[L, -1], [R, 1]]) {
        const w = S.x1 - S.x0;
        if (w < d + 0.1) continue;
        for (let z = z0 + pitch / 2; z <= z1 - pitch / 2 + 0.01; z += pitch) f(sx < 0 ? S.x0 + d / 2 : S.x1 - d / 2, z, w, sx);
      }
    };
    furnish(kind, { W, D, Hr, ax, kx, back, z0, z1, L, R, wings, door: !centre?.door, plain: !centre }, { add, lamp, solid, mover, moving, along, fam });
    // by the door either side, the family's piece (a safe, a banner, a globe, a barrel, a crate of ore, a neon totem, a
    // potted bush, a shield, a hat stand)
    for (const sx of [-1, 1]) {
      const x = sx < 0 ? -W / 2 + 0.6 : W / 2 - 0.6;
      if (Math.abs(x - ax) < A + 0.6) continue;
      dress.door(kctx, x, D / 2 - 0.6);
    }
    add(box(A * 1.4, RUG, Math.max(0.5, D - ROOM.counter - 0.6), ax, FLOOR_TOP + RUG / 2, (back + ROOM.counter + D / 2) / 2), shade(fam, 0.7)); // (a runner down the aisle)

    // (inside its building the sun never reaches it: it's lit by its own lamps, baked into its colours: brighter facing
    // up and under a lamp, softer low down and into the corners, unlit by the world's lights so it reads the same at
    // noon and at midnight; no light of its own: one coming and going recompiles every shader)
    const geo = mergeGeometries(lit), P0 = geo.attributes.position, N0 = geo.attributes.normal, C0 = geo.attributes.color;
    for (let i = 0; i < P0.count; i++) {
      const x = P0.getX(i), y = P0.getY(i), z = P0.getZ(i), ny = N0.getY(i);
      let k = 0.8 + 0.2 * Math.max(0, ny) - 0.14 * Math.max(0, -ny);
      k *= 0.84 + 0.16 * Math.min(1, y / Math.max(1, Hr * 0.55));
      const edge = Math.min(W / 2 - Math.abs(x), D / 2 - Math.abs(z), 1.6) / 1.6;
      k *= 0.86 + 0.14 * edge;
      let lampK = 0;
      for (let a = 0; a < nx; a++) for (let b = 0; b < nz; b++) {
        const lx = -W / 2 + (W * (a + 0.5)) / nx, lz = -D / 2 + (D * (b + 0.5)) / nz;
        lampK = Math.max(lampK, 1 - Math.min(1, Math.hypot(x - lx, z - lz) / 3.2));
      }
      k *= 0.92 + 0.14 * lampK;
      C0.setXYZ(i, C0.getX(i) * k, C0.getY(i) * k, C0.getZ(i) * k);
    }
    const litMat = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, name: "Room_lit" });
    g.add(new THREE.Mesh(geo, litMat));
    if (glow.length) g.add(new THREE.Mesh(mergeGeometries(glow), neon("#ffffff", BUILDING_GLOW, { vertexColors: true, name: "room" })));
    for (const m of movers) if (!m.own) g.add(m.mesh);
    if (cg) g.add(cg);
    root.add(g);
    const counter = r.at(cx + (ax + kx) / 2, cz + back + 1.9 + 1.3);
    const off = interact.add({ id: `room:${pl.p.id}`, at: { x: counter.x, y: r.floor + 1, z: counter.z }, radius: 3, verb: r.verb ?? "Open", label: pl.p.name, priority: 2, onInteract: () => (r.open ? r.open() : open(pl.p.id)) });
    // (what the door view is judged by: the centrepiece's still part and its moving group, every solid; room frame)
    r.room = { g, movers, off, cols, view: { centre: cbox, cg, s, boxes, ax } };
  }

  function drop(r) {
    if (!r.room) return;
    root.remove(r.room.g);
    r.room.g.traverse((o) => {
      if (!o.isMesh) return;
      o.geometry.dispose();
      if (o.material.userData.own) o.material.dispose(); // (the shared ones stay: mats.js caches them)
    });
    for (const c of r.room.cols) colliders.remove(c);
    r.room.off();
    r.room = null;
    r.pl.inRoom = false;
    if (r.house && r.pl.grp) r.pl.grp.visible = true; // (a landmark's: world.js keeps it)
    if (r.k > 0) r.baked?.door?.set((r.k = 0)); // (shut at once: with no room behind it, an open door shows through the shell)
  }

  /** Whether (x, y, z) is in a room or its vestibule, under its ceiling. */
  function within(r, x, y, z) {
    const p = r.pl.p, dx = x - p.x, dz = z - p.z, c = Math.cos(p.ry), s = Math.sin(p.ry);
    const lx = dx * c - dz * s, lz = dx * s + dz * c, e = 0.02;
    if (y < r.floor - 0.5 || y > r.floor + r.Hr) return false;
    if (lx > r.fx0 - e && lx < r.fx1 + e && lz > r.fz0 - e && lz < r.fz1 + e) return true;
    return lx > r.ox0 && lx < r.ox1 && lz >= r.fz1 && lz < r.bz1 - 0.05; // (the vestibule, short of the doorway's plane)
  }

  function update(dt, t) {
    const pp = player.pos, vk = Math.max(0.75, VIEW.k), near = NEAR * vk, far = FAR * vk;
    if (!(t < calmAt)) (calmAt = t + 2), (slow = calm() ? 0.2 : 1); // (reduced motion, looked at every 2 s)
    let built = 0;
    // (only those with something to do: you're near, it's up, its doors are still sliding shut, or it was round you)
    const ds = [];
    for (const r of list) {
      const d = Math.hypot(r.doorAt.x - pp.x, r.doorAt.z - pp.z);
      if (r.room || d < near || Math.abs(r.k) > 1e-3 || r.pl.inRoom) ds.push([r, d]);
    }
    // nearest first: what you're walking into is built before what you're walking past (which gives up its room)
    ds.sort((a, b) => a[1] - b[1]);
    for (const [r, d] of ds) {
      if (r.room && d > far) drop(r);
      else if (!r.room && d < near && built < 1) {
        const live = ds.filter(([o]) => o.room);
        const worst = live.length >= ROOMS_LIVE ? live[live.length - 1] : null; // (the farthest room up)
        if (!worst || worst[1] > d + 4) {
          if (worst) drop(worst[0]); // (4 m to spare, so two rooms about as far away don't swap back and forth)
          build(r);
          built++;
        }
      }
      // its doors slide open as you come up to them (and shut behind you); only round a room that's drawn, or you'd see through the shell
      const dd = Math.hypot(r.doorAt.x - pp.x, r.doorAt.z - pp.z);
      const want = r.room && dd < OPEN_AT ? 1 : 0;
      if (r.baked?.door && Math.abs(r.k - want) > 1e-3) {
        r.k += Math.sign(want - r.k) * Math.min(Math.abs(want - r.k), dt * 1.6);
        r.baked.door.set(r.k);
      }
      // (its moving parts: slowly under reduced motion, a fifth of the speed)
      if (r.room) for (const m of r.room.movers) m.step(m.mesh, t * slow);
      // the camera inside: its building's own model goes (world.js), so nothing of it shows through the room's floor;
      // and with you in the room, anywhere in the building's body (a quick look round can swing the camera a little
      // past the room's wall into it: sendy.gg, 2026-12-09, the building flashed); out of the building, it's drawn
      const cp = camera?.position, me = player?.pos, was = r.pl.inRoom;
      r.pl.inRoom = Boolean(r.room && cp && (within(r, cp.x, cp.y, cp.z) || (inBody(r, cp.x, cp.y, cp.z) && me && within(r, me.x, me.y + 1, me.z))));
      if (r.pl.grp && r.pl.inRoom !== was) r.pl.grp.visible = !r.pl.inRoom; // (this frame, not the next: world.js keeps it so)
    }
  }

  /** Whether a point is in a building's body: the box its wall colliders fill round the room and the vestibule
   *  (attach), ending at the door plane. Not the model's bounds: a porch, steps, an awning or the roof's overhang out
   *  front are outside it, so a camera following you in from the lawn still sees the building. */
  function inBody(r, x, y, z) {
    const p = r.pl.p, dx = x - p.x, dz = z - p.z, c = Math.cos(p.ry), s = Math.sin(p.ry);
    const lx = dx * c - dz * s, lz = dx * s + dz * c;
    return y > r.floor - 0.5 && y < r.floor + r.H && lx > r.bx0 && lx < r.bx1 && lz > r.bz0 && lz < r.bz1 - 0.05;
  }

  /** The built room (or its vestibule) a point is in, or null: the player's head, for the camera (camera.js room()). */
  let held = null;
  function holding(x, y, z) {
    held = null;
    for (const r of list) if (r.room && within(r, x, y, z)) return (held = r);
    return null;
  }

  /** From `o` along `d` (unit), m to just inside the doorway of the room holding() last found (Infinity: not that way,
   *  or none): the free camera stays in the room or its vestibule, where its building is hidden (camera.js). Coming in,
   *  that stop eases in over the vestibule's depth, from `far` (where the camera would be anyway) at the door to just
   *  inside it once you're through: the camera follows you in instead of jumping to your back at the threshold
   *  (sendy.gg, 2026-12-09: walking in, it dropped 2.3 m in a frame and sat 1 m behind you). */
  const DOOR_IN = 0.25, DOOR_EASE = 1.6; // (a shallow vestibule's ease runs on into the room)
  function doorRay(o, d, far = Infinity, r = held) {
    if (!r) return Infinity;
    const p = r.pl.p, c = Math.cos(p.ry), s = Math.sin(p.ry), dx = o.x - p.x, dz = o.z - p.z;
    const lz = dx * s + dz * c, dlz = d.x * s + d.z * c;
    if (!(dlz > 1e-4)) return Infinity;
    const stop = Math.max(0, (r.bz1 - DOOR_IN - lz) / dlz);
    const t = Math.min(1, Math.max(0, (r.bz1 - lz) / Math.max(DOOR_EASE, r.bz1 - r.fz1))), k = t * t * (3 - 2 * t);
    if (k >= 1) return stop;
    return far < Infinity ? Math.max(stop, far + (stop - far) * k) : Infinity;
  }

  return { attach, house, update, list, build, drop, within, holding, doorRay, /** Whether the camera is in a room (no snow or rain falls there). */ get inside() { return list.some((r) => r.pl.inRoom); }, get live() { return list.filter((r) => r.room).length; } };
}

/**
 * What stands in a room of each kind, as a place of its kind would have it: down either side of the aisle (`along`),
 * by the counter and up the walls, every piece solid (`solid`), the fun moving parts kept (`mover`, `moving`). Room
 * frame: x across, z from the back wall (-D/2) to the door (+D/2), y up from the floor; ax the aisle's middle; never
 * anything in the aisle or past the walls.
 */
function furnish(kind, { W, D, Hr, ax, kx, back, z0, z1, L, R, wings = [], door = true, plain = true }, { add, lamp, solid, mover, moving, along, fam }) {
  const A = ROOM.aisle, wallX = (sx) => sx * (W / 2 - 0.05);
  const chair = (x, z, ry = 0, col = WOOD) => {
    add(box(0.46, 0.06, 0.46, x, 0.46, z, ry), col);
    for (const [a, b] of [[-0.19, -0.19], [0.19, -0.19], [-0.19, 0.19], [0.19, 0.19]]) add(box(0.05, 0.46, 0.05, x + a * Math.cos(ry) + b * Math.sin(ry), 0.23, z - a * Math.sin(ry) + b * Math.cos(ry), ry), shade(col, 0.8));
    add(box(0.46, 0.5, 0.05, x - 0.21 * Math.sin(ry), 0.74, z - 0.21 * Math.cos(ry), ry), col);
  };
  const table = (x, z, w, d, col = WOOD, h = 0.76) => {
    add(box(w, 0.06, d, x, h, z), col);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) add(box(0.07, h, 0.07, x + sx * (w / 2 - 0.08), h / 2, z + sz * (d / 2 - 0.08)), shade(col, 0.75));
    solid(x, z, w, d, h + 0.05);
  };
  // (what's beside the aisle at the counter's end: the room's free middle, either side)
  const side = (sx) => (sx < 0 ? L : R);
  switch (kind) {
    case "hall": {
      // a speaker's place with a lectern on the wider side by the counter (inlaid in the floor, flush: no stage), rows
      // of chairs facing the back down both sides, banners that sway, a screen whose colours run over the counter (where no centrepiece stands there)
      const S = R.x1 - R.x0 >= L.x1 - L.x0 ? R : L, sw = S.x1 - S.x0, sz = z0 + 0.8;
      if (sw > 2 && z1 - z0 > 3.4) {
        add(box(sw, RUG, 1.62, (S.x0 + S.x1) / 2, FLOOR_TOP + RUG / 2, sz), BRASS);
        add(box(sw - 0.12, RUG, 1.5, (S.x0 + S.x1) / 2, FLOOR_TOP + RUG / 2 + 0.001, sz), "#7a5a3e");
        add(box(0.6, 1.1, 0.5, (S.x0 + S.x1) / 2, 0.55, sz), WOOD);
        solid((S.x0 + S.x1) / 2, sz, 0.6, 0.5, 1.1);
      }
      along(1.15, 0.55, (x, z, w, sx) => {
        if (z < z0 + 2.2) return;
        const n = Math.floor((w - 0.2) / 0.62);
        if (n < 1) return;
        for (let k = 0; k < n; k++) chair(x - sx * k * 0.62, z, Math.PI, "#7c5a40");
        solid(x - (sx * (n - 1) * 0.62) / 2, z, n * 0.62, 0.55, 0.95);
      });
      if (plain) mover(new THREE.PlaneGeometry(Math.min(W * 0.4, 4.4), 2.0), fam, (m, t) => m.material.color.setHSL((t * 0.05) % 1, 0.6, 0.55), true).position.set(ax, Math.min(Hr - 1.3, 3.4), back + 0.12);
      for (const sx of [-1, 1]) {
        const h = Math.min(2.6, Hr - 1.6), b = mover(new THREE.PlaneGeometry(1.0, h), fam, (m, t) => (m.rotation.y = Math.sin(t * 1.4 + sx) * 0.2));
        b.position.set(wallX(sx) - sx * 0.35, Hr - 0.5 - h / 2, back + 0.8);
        b.material.side = THREE.DoubleSide;
      }
      break;
    }
    case "market": {
      // stalls down both sides under striped awnings with crates of goods, a ticker along the back wall, coins on a tray
      along(2.6, 1.0, (x, z, w) => {
        const sw = Math.min(2.3, w - 0.2), sd = 1.0;
        add(box(sd, 0.9, sw, x, 0.45, z), "#c9b18e");
        add(box(sd + 0.1, 0.05, sw + 0.1, x, 0.92, z), "#efe9dc");
        for (let i = 0; i < 3; i++) add(box(0.4, 0.3, 0.45, x, 1.1, z - sw / 3 + (i * sw) / 3), ["#e05a3a", "#f2c14e", "#7cc26b"][i]);
        for (const k of [-1, 1]) add(box(0.06, 1.5, 0.06, x, 1.65, z + k * (sw / 2 - 0.05)), DARK);
        for (let i = 0; i < 5; i++) add(box(1.15, 0.05, sw / 5, x, 2.42, z - sw / 2 + (sw / 5) * (i + 0.5)), i % 2 ? fam : "#ffffff");
        solid(x, z, sd, sw, 0.95);
      });
      const n = 12, coins = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.12, 0.12, 0.035, 14), toy("#ffcc33", { metal: 0.5, rough: 0.3 }).clone(), n);
      coins.material.userData.own = true;
      const k0 = wings.find((k) => k.x === kx) ?? { x: kx, z: back + 1.9, wx: 2, face: [0, 1] };
      coins.position.set(k0.face[0] ? k0.x : k0.x - Math.max(0, k0.wx / 2 - 0.55), 1.12, k0.face[0] ? k0.z - 0.4 : k0.z);
      const o = new THREE.Object3D();
      moving(coins, (m, t) => {
        for (let i = 0; i < n; i++) {
          const a = t * 0.6 + (i / n) * Math.PI * 2;
          o.position.set(Math.cos(a) * 0.35, 0.02 + (i % 3) * 0.035, Math.sin(a) * 0.3);
          o.updateMatrix();
          m.setMatrixAt(i, o.matrix);
        }
        m.instanceMatrix.needsUpdate = true;
      });
      if (plain) mover(new THREE.PlaneGeometry(Math.min(W * 0.7, 6), 0.4), "#c6f000", (m, t) => m.material.color.setHSL(0.22 + 0.05 * Math.sin(t * 3), 1, 0.5), true).position.set(ax, Math.min(Hr - 0.6, 3.6), back + 0.12);
      break;
    }
    case "vault": {
      // a great round vault door turning on the back wall, deposit boxes up the side walls, gold bars on the tables
      const vr = Math.min(1.5, Hr / 2 - 0.5), vx = W > 8 ? ax + (ax > 0 ? -2.8 : 2.8) : null;
      const part = (pieces, step, opts) => moving(makePart(pieces, opts), step);
      if (door && vx !== null && Math.abs(vx) < W / 2 - vr - 0.35) {
        vaultDoor({ add, lamp, part }, vx, Math.min(Hr / 2, 2.1), back + 0.25, vr);
        solid(vx, back + 0.25, vr * 2 + 0.5, 0.5, Math.min(Hr / 2, 2.1) + vr); // (its frame and hinges stand out from the wall)
      }
      for (const sx of [-1, 1]) {
        const S = side(sx);
        if (S.x1 - S.x0 < 0.6) continue;
        for (let z = z0; z < z1 - 0.5; z += 0.62) for (let y = 0.35; y < Math.min(Hr - 0.6, 2.6); y += 0.42) add(box(0.3, 0.36, 0.56, wallX(sx) - sx * 0.2, y, z + 0.3), Math.round(z * 3 + y * 5) % 2 ? "#a8aeb8" : "#9aa1ab");
        if (z1 - z0 > 0.7) solid(wallX(sx) - sx * 0.2, (z0 + z1) / 2, 0.4, z1 - z0, 2.7);
      }
      along(3, 2.2, (x, z, w, sx) => {
        if (w < 2.7) return;
        const tx = x - sx * 0.7;
        table(tx, z, 1.6, 0.9, "#6d5a46");
        for (let i = 0; i < 6; i++) add(box(0.32, 0.12, 0.16, tx - 0.45 + (i % 3) * 0.45, 0.85 + Math.floor(i / 3) * 0.13, z), "#ffcc33");
      });
      break;
    }
    case "workshop": {
      // workbenches down the sides, tools hung over them, an anvil with sparks and a hammer that works, crystal presses
      // (each bench: a vice at its end, ingots on it, hammers, a wrench and tongs hung on a board over it)
      along(2.4, 0.9, (x, z, w, sx) => {
        table(x, z, 0.9, 2.0, "#6b5440", 0.9);
        add(box(0.05, 0.9, 1.9, wallX(sx) - sx * 0.06, 1.75, z), "#b89a6a");
        for (let i = 0; i < 4; i++) {
          const tz = z - 0.66 + i * 0.44, tx = wallX(sx) - sx * 0.11;
          if (i % 2) add(box(0.03, 0.42, 0.04, tx, 1.62, tz), WOOD), add(box(0.05, 0.08, 0.18, tx, 1.84, tz), METAL);
          else add(box(0.03, 0.4, 0.035, tx, 1.68, tz), METAL), add(box(0.03, 0.1, 0.1, tx, 1.92, tz), METAL);
        }
        add(box(0.24, 0.14, 0.14, x - sx * 0.2, 1.0, z - 0.78), "#3e4350"), add(box(0.24, 0.14, 0.05, x - sx * 0.2, 1.0, z - 0.62), "#3e4350");
        for (let i = 0; i < 3; i++) add(box(0.28, 0.08, 0.13, x, 0.97 + (i === 2 ? 0.08 : 0), z + 0.25 + (i === 2 ? 0.07 : i * 0.14)), i === 2 ? "#cfd4dc" : "#ffcc33");
      });
      const fx = R.x1 - R.x0 > 2.2 ? ax + A + 1.1 : L.x1 - L.x0 > 2.2 ? ax - A - 1.1 : null, fz = back + ROOM.counter - 0.4;
      if (fx !== null) {
        add(box(1.0, 0.7, 0.6, fx, 0.35, fz), "#555a66");
        add(box(1.4, 0.3, 0.7, fx, 0.85, fz), "#3e4350");
        solid(fx, fz, 1.4, 0.7, 1.0);
        mover(new THREE.BoxGeometry(0.2, 1.2, 0.2).translate(0, 0.6, 0), "#8a8fa0", (m, t) => (m.rotation.z = -0.6 + Math.abs(Math.sin(t * 2.2)) * 0.9)).position.set(fx + 0.6, 1.0, fz);
        mover(new THREE.IcosahedronGeometry(0.08, 0), "#ffb340", (m, t) => ((m.visible = Math.sin(t * 9) > 0.2), (m.position.y = 1.1 + ((t * 3) % 1) * 0.7)), true).position.set(fx, 1.1, fz);
      }
      for (const k of wings.slice(0, 2)) mover(new THREE.OctahedronGeometry(0.22, 0), PAL.diamond, (m, t) => ((m.rotation.y = t * 1.3), (m.position.y = 1.62 + Math.sin(t * 1.1) * 0.05)), true).position.set(k.x, 1.62, k.z);
      break;
    }
    case "arcade": {
      // cabinets down both walls with their screens flickering, a claw machine, neon strips either side of the aisle
      along(1.3, 0.9, (x, z, w, sx) => {
        add(box(0.9, 1.75, 0.8, x, 0.875, z), "#2a2440");
        add(box(0.92, 0.3, 0.82, x, 1.9, z), fam);
        add(box(0.5, 0.12, 0.4, x - sx * 0.3, 0.95, z), "#1b1730");
        const scr = mover(new THREE.PlaneGeometry(0.6, 0.45), fam, (m, t) => m.material.color.setHSL((z * 0.3 + t * 0.2) % 1, 0.8, 0.55), true);
        scr.position.set(x - sx * 0.41, 1.4, z);
        scr.rotation.y = (-sx * Math.PI) / 2;
        solid(x, z, 0.9, 0.8, 1.9);
      });
      // (the claw machine at the counter's end of the wider side, clear of the cabinets against its wall)
      const S = R.x1 - R.x0 >= L.x1 - L.x0 ? R : L, cx2 = S.x1 - S.x0 >= 2.8 ? (S === R ? S.x0 + 0.75 : S.x1 - 0.75) : null, cz2 = z0 + 0.75;
      if (cx2 !== null) {
        add(box(1.3, 0.9, 1.3, cx2, 0.45, cz2), "#ff7bd5");
        add(box(1.2, 1.1, 1.2, cx2, 1.45, cz2), "#cfe8ff");
        add(box(1.3, 0.3, 1.3, cx2, 2.15, cz2), "#ff7bd5");
        solid(cx2, cz2, 1.3, 1.3, 2.3);
        mover(new THREE.ConeGeometry(0.14, 0.28, 6).rotateX(Math.PI), "#f4f6f0", (m, t) => (m.position.y = 1.95 - Math.abs(Math.sin(t * 0.9)) * 0.6)).position.set(cx2, 1.95, cz2);
      }
      for (const s of [-1, 1]) lamp(box(0.06, 0.02, Math.max(0.5, D - ROOM.counter - 1), ax + s * A, 0.07, (back + ROOM.counter + D / 2) / 2), fam);
      break;
    }
    case "greenhouse": {
      // raised beds down both sides, crops in them growing and shrinking, lamps hung over them, a water wheel turning
      along(2.4, 1.1, (x, z, w) => {
        const bd = Math.min(w - 0.2, 2.0);
        add(box(1.1, 0.55, bd, x, 0.275, z), "#6b4a33");
        add(box(1.0, 0.04, bd - 0.1, x, 0.56, z), "#3f2a1d");
        const n = Math.max(2, Math.floor(bd / 0.45)), crop = new THREE.InstancedMesh(new THREE.ConeGeometry(0.15, 0.55, 5).translate(0, 0.275, 0), toy("#7cc26b", { rough: 0.7 }).clone(), n);
        crop.material.userData.own = true;
        for (let i = 0; i < n; i++) crop.setMatrixAt(i, new THREE.Matrix4().makeTranslation(x, 0.58, z - bd / 2 + 0.25 + (i * (bd - 0.5)) / Math.max(1, n - 1)));
        crop.position.set(0, 0, 0);
        moving(crop, (m, t) => m.scale.set(1, 0.8 + 0.25 * Math.sin(t * 0.8 + z), 1));
        solid(x, z, 1.1, bd, 0.6);
        lamp(box(0.5, 0.06, 0.5, x, Hr - 0.9, z));
        add(box(0.02, 0.85, 0.02, x, Hr - 0.45, z), DARK);
      });
      if (plain && W > 6 && Hr > 3.2) mover(new THREE.TorusGeometry(0.9, 0.11, 6, 16), "#8a6a48", (m, t) => (m.rotation.z = t * 0.8)).position.set(ax + (ax > 0 ? -2.4 : 2.4), 1.2, back + 0.6);
      break;
    }
    case "observatory": {
      // desks with screens down the sides, an orrery turning beside the aisle, star charts lit on the back wall
      along(2.2, 0.9, (x, z, w, sx) => {
        table(x, z, 0.9, 1.6, DARK);
        lamp(box(0.05, 0.5, 0.8, x - sx * 0.35, 1.15, z), "#9fe0ff");
        if (w > 1.8) chair(x + sx * -0.75, z, sx > 0 ? -Math.PI / 2 : Math.PI / 2, "#3c4260");
      });
      const ox = R.x1 - R.x0 > 3 ? ax + A + 1.5 : L.x1 - L.x0 > 3 ? ax - A - 1.5 : null, oz = back + ROOM.counter - 0.3, oy = Math.min(2.2, Hr - 1.2);
      if (ox !== null) {
        add(cyl(0.4, 0.28, oy - 0.5, ox, 0, oz, 12), "#30364a");
        solid(ox, oz, 0.8, 0.8, oy);
        mover(new THREE.SphereGeometry(0.3, 16, 12), "#ffcc33", (m, t) => m.scale.setScalar(1 + 0.05 * Math.sin(t * 2)), true).position.set(ox, oy, oz);
        [0.8, 1.2].forEach((rr, i) => {
          mover(new THREE.TorusGeometry(rr, 0.022, 4, 40).rotateX(Math.PI / 2), BRASS, (m, t) => (m.rotation.y = t * (0.5 - i * 0.15))).position.set(ox, oy, oz);
          mover(new THREE.SphereGeometry(0.1 + i * 0.04, 10, 8), ["#9fe0ff", "#c6f000"][i], (m, t) => m.position.set(ox + Math.cos(t * (0.8 - i * 0.25)) * rr, oy, oz + Math.sin(t * (0.8 - i * 0.25)) * rr));
        });
      }
      for (let i = -1; i <= 1; i++) if (i || plain) lamp(box(Math.min(1.5, W / 4.5), 1.0, 0.04, ax + i * Math.min(2, W / 3.6), Math.min(Hr - 1, 3), back + 0.1), "#cfe8ff");
      break;
    }
    case "barracks": {
      // a sparring mat in the middle, training dummies that rock, weapon racks down the walls
      const mw = Math.min(W - 2.6, 5), md = Math.min(z1 - z0 - 0.4, 5), mz = (z0 + z1) / 2 - 0.2;
      if (mw > 2 && md > 2) {
        add(box(mw, RUG, md, ax, FLOOR_TOP + RUG / 2, mz), "#b8463c");
        add(box(mw - 0.4, RUG, md - 0.4, ax, FLOOR_TOP + RUG / 2 + 0.002, mz), "#d9c9a8");
        for (const i of [-1, 1]) {
          const dx = ax + i * Math.max(A + 0.45, mw / 2 - 0.5), dz = mz + md / 2 - 0.7;
          mover(new THREE.CylinderGeometry(0.26, 0.34, 1.5, 10).translate(0, 0.75, 0), "#b08a5a", (m, t) => (m.rotation.z = Math.sin(t * 2 + i * 2.1) * 0.12)).position.set(dx, FLOOR_TOP + RUG, dz);
          solid(dx, dz, 0.7, 0.7, 1.6);
        }
      }
      for (const sx of [-1, 1]) {
        const S = side(sx);
        if (S.x1 - S.x0 < 0.5) continue;
        for (let z = z0 + 0.6; z < z1 - 0.5; z += 1.6) {
          add(box(0.3, 1.9, 1.2, wallX(sx) - sx * 0.2, 0.95, z), "#6b5440");
          for (let i = 0; i < 4; i++) add(box(0.05, 1.5, 0.05, wallX(sx) - sx * 0.38, 1.1, z - 0.45 + i * 0.3), METAL);
          solid(wallX(sx) - sx * 0.25, z, 0.5, 1.2, 1.9);
        }
      }
      break;
    }
    case "lodge":
      lodgeFurniture({ W, z0, z1 }, { add, lamp, solid, along });
      break;
    case "studio": {
      // rails of clothes down the sides, mannequins turning on their stands, a long mirror, eggs that wobble on the counter
      along(2.2, 0.7, (x, z) => {
        add(box(0.05, 1.6, 1.6, x, 0.8, z), METAL);
        add(box(0.05, 0.05, 1.7, x, 1.6, z), METAL);
        for (let i = 0; i < 6; i++) add(box(0.45, 0.8, 0.06, x, 1.15, z - 0.7 + i * 0.28), [fam, "#ffffff", "#f2c14e", "#9fe0ff", "#c6f000", "#ffb38a"][i]);
        solid(x, z, 0.6, 1.7, 1.7);
      });
      for (const i of [-1, 1]) {
        const S = side(i), mx = i < 0 ? S.x1 - 0.5 : S.x0 + 0.5, mz = z0 + 0.5;
        if (S.x1 - S.x0 < 1.1) continue;
        add(cyl(0.45, 0.45, 0.12, mx, 0, mz, 20), "#f0e6ff");
        mover(new THREE.CapsuleGeometry(0.26, 0.85, 4, 10).translate(0, 0.95, 0), i < 0 ? fam : "#ffb38a", (m, t) => (m.rotation.y = t * 0.7 + i)).position.set(mx, 0.12, mz);
        solid(mx, mz, 0.9, 0.9, 1.9);
      }
      const mw = Math.min(2.4, W - 2.2), my = Math.min(Hr - 1, 3.0);
      // (a centrepiece stands where the mirror and the eggs would: they step aside for it)
      if (plain) add(box(mw, 1.8, 0.03, ax, my - 1.0, back + 0.09), "#dfe8f2"), lamp(box(mw + 0.1, 0.05, 0.04, ax, my, back + 0.12));
      if (plain) for (let i = 0; i < 4; i++) mover(new THREE.SphereGeometry(0.2, 12, 10).scale(1, 1.3, 1).translate(0, 0.26, 0), ["#ffd6ec", "#d9ccff", "#c6f000", "#9fe0ff"][i], (m, t) => (m.rotation.z = Math.sin(t * 3 + i * 1.7) * 0.18)).position.set(kx - 0.75 + i * 0.5, 1.11, back + 1.9);
      break;
    }
  }
}
