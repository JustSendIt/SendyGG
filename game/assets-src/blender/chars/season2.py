# Season 2 "Moontide" items (game/public/meta/seasons/2.json): from the beach to the Moon. A model for every head,
# face and back item of weeks 1-13 and the four finale crowns, and a 128 px icon for every item including the
# trails (the client draws trails as particles, social/trails.js, so they get an icon scene here and no model).
#
# Made exactly as Season 1's (items.py): the same fit to the Sendling's attachment empties (sendling.FIT), the
# same materials by finish, the same helpers (frames, wings, spinner, flicker, cape_sheet), the same 2,500
# triangle budget and the same icon stage. Only the season changes: its ids are 2 << 16 | week << 8 | idx.
#
# The theme climbs the new world week by week: weeks 1-3 are a day at the beach in paper and plastic toys; 4-6 go
# to sea with neon trims and plated metal; 7-9 dive to the deep in brass, hologram and gems; 10-12 glow from the
# night sea up through a launch into space; 13 and the crowns are the Moon, with all of it.
#
#   Blender -b --factory-startup --python build.py -- season2 [only=<key>,<key>]      the models and icons
#   Blender -b --factory-startup --python build.py -- season2sheets                   contact sheets (not shipped)
from toykit import *
import sendling
import items as I

F = sendling.FIT
EX, ER = F['eye_dx'], F['eye_r']
SEASON_NO = 2
NAME = 'Moontide'

SEASON = [
    # week: head, face, back, trail
    (1, 'Sand Bucket Hat', 'Swim Goggles', 'Paper Sailboat', 'Sand Puffs'),
    (2, 'Paper Pirate Hat', 'Snorkel Mask', 'Beach Ball Pack', 'Sea Spray'),
    (3, 'Rubber Duck Hat', 'Shell Shades', 'Sandcastle Pack', 'Sea Foam'),
    (4, 'Neon Sailor Cap', "Captain's Spyglass", 'Neon Surfboard', 'Wave Wake'),
    (5, 'Jellyfish Hat', 'Sonar Specs', 'Shark Fin', 'Plankton Glow'),
    (6, 'Octopus Cap', 'Pearl Specs', 'Treasure Chest Pack', 'Doubloons'),
    (7, 'Brass Diving Helmet', 'Angler Lamp', 'Submarine Pack', 'Sonar Rings'),
    (8, 'Nautilus Helm', 'Mermaid Mask', 'Manta Wings', 'Ink Cloud'),
    (9, 'Trident Helm', 'Sea Glass Lenses', 'Kraken Pack', 'Sea Glass'),
    (10, 'Lighthouse Hat', 'Glowfish Goggles', 'Jelly Wings', 'Moonlit Ripples'),
    (11, 'Rocket Nose Helm', 'Mission Visor', 'Booster Rockets', 'Rocket Smoke'),
    (12, 'Ringed Planet Hat', 'Star Map Lenses', 'Comet Cape', 'Stardust'),
    (13, "Sendy's Moon Helmet", 'Eclipse Visor', 'Moon Lander', 'Moonbeam'),
]
# key, name, best rank, slot index in week 13 (a higher index is the better crown)
CROWNS = [('goldMoonCrown', 'Gold Moon Crown', 1, 255), ('silverMoonCrown', 'Silver Moon Crown', 2, 254),
          ('bronzeMoonCrown', 'Bronze Moon Crown', 4, 253), ('kelpLaurelCrown', 'Kelp Laurel Crown', 11, 252)]


def catalog():
    out = []
    for week, *names in SEASON:
        for idx, name in enumerate(names):
            out.append(dict(key=I.key_of(name), name=name, week=week, idx=idx, slot=I.SLOTS[idx], rarity=I.RARITY[week], season=SEASON_NO))
    for key, name, rank, idx in CROWNS:
        out.append(dict(key=key, name=name, week=13, idx=idx, slot='head', rarity='legendary', rank=rank, season=SEASON_NO))
    return out


# ---------------------------------------------------------------- the build record (items.done, with the season)
def done(rig, it, view=None):
    key = it['key']
    rig.capture()
    if rig.hooks:
        clip(rig, 'Idle', rig.extra.get('idle', 2.0), lambda u: {})
    slot = it['slot']
    rec = finish(rig, f'item-{key}.glb', 'item', key, 2500,
                 dict(slot=slot, attach=I.ATTACH[slot], week=it['week'], idx=it['idx'], name=it['name'], rarity=it['rarity'],
                      season=it['season'], **({'rank': it['rank']} if 'rank' in it else {})))
    rec['icon'] = I.icon(rig, key, view or I.ICON_VIEW[slot])
    record('item', key, rec)
    return rig


start, main = I.start, I.main
paper, plastic, metal, gold, gemm, glass = I.paper, I.plastic, I.metal, I.gold, I.gemm, I.glass


def sway(rig, key, mb, loc, name, axis=(1, 0, 0), amp=8.0, k=1, rot=(0, 0, 0), ph=0.0):
    """A node that rocks about `axis` by ±amp degrees, k times a loop (tentacles, a lure)."""
    ob = mb.obj(f'{key}_{name}', rig.root, loc, rot)
    rig.add(name, ob)

    def f(rig_, p, g):
        u = p.get('_u', 0.0)
        l, q, s = rig_.base[name]
        rig_.n[name].rotation_quaternion = q @ Quaternion(axis, R(amp) * wave(u, k, ph))
    rig.hooks.append(f)
    rig.extra.setdefault('idle', 2.0)
    return ob


def slide(rig, key, mb, loc, name, d=(0.05, 0, 0), k=1):
    """A node that slides to and fro along d, k times a loop (the eclipse's moon)."""
    ob = mb.obj(f'{key}_{name}', rig.root, loc)
    rig.add(name, ob)

    def f(rig_, p, g):
        u = p.get('_u', 0.0)
        l, q, s = rig_.base[name]
        rig_.n[name].location = l + Vector(d) * wave(u, k)
    rig.hooks.append(f)
    rig.extra.setdefault('idle', 3.0)
    return ob


def crescent_pts(r=0.13, horn=35.0, shift=0.18, n=16):
    """A crescent moon in the XZ plane, its horns toward +X: the outer arc round the back from horn to horn, then
    back along the arc of a circle centred shift·r toward +X that passes through both horns (the bite)."""
    outer = [(r * math.cos(t), r * math.sin(t)) for t in [R(horn + (360 - 2 * horn) * j / n) for j in range(n + 1)]]
    cx = shift * r
    hx, hz = outer[0][0] - cx, outer[0][1]
    ri, h_in = math.hypot(hx, hz), math.atan2(hz, hx)
    a0, a1 = 2 * math.pi - h_in, h_in                     # from the lower horn back round the far side to the upper
    inner = [(cx + ri * math.cos(a0 + (a1 - a0) * j / n), ri * math.sin(a0 + (a1 - a0) * j / n)) for j in range(1, n)]
    return outer + inner


def fish_pts(s=1.0):
    """A little fish in profile (nose toward -X): an oval body and a forked tail."""
    body = [(-0.1 * math.cos(t) * s, 0.055 * math.sin(t) * s) for t in [R(-150 + 300 * j / 12) for j in range(13)]]
    return body + [(0.13 * s, 0.07 * s), (0.11 * s, 0.0), (0.13 * s, -0.07 * s)]


def ring_band(R0, R1, a0, a1, n=14):
    """A flat band between two arcs (radii R0 < R1, angles a0..a1 degrees) in the XZ plane."""
    out = [(R1 * math.cos(R(a0 + (a1 - a0) * j / n)), R1 * math.sin(R(a0 + (a1 - a0) * j / n))) for j in range(n + 1)]
    inn = [(R0 * math.cos(R(a1 - (a1 - a0) * j / n)), R0 * math.sin(R(a1 - (a1 - a0) * j / n))) for j in range(n + 1)]
    return out + inn


def strap(mb, mtl, z=0.02, r=0.035):
    """The band of a pair of goggles round the back of the head (as Season 1's visors)."""
    mb.add(torus(0.55, r, 40, 6), mtl, loc=(0, 0.47, z), scale=(1, 0.92, 1))


# ================================================================= week 1: a day at the beach (plastic and paper)
def sandBucketHat(it):
    k = it['key']; rig = start(k)
    red = plastic('Coral', '#ff6b5a', rough=0.3); yel = plastic('Sun', '#ffd23a'); blu = plastic('Sky', '#3db8ff')
    # the bucket upside down: its open mouth round the brim, its base on top
    mb = MB().add(lathe([(0.34, -0.06), (0.35, -0.02), (0.3, 0.38), (0.0, 0.38)], 28), red)
    mb.add(torus(0.35, 0.025, 28, 6), red, loc=(0, 0, -0.05))
    for z in (0.08, 0.26):
        mb.add(torus(0.35 - 0.05 * (z + 0.02) / 0.4 + 0.004, 0.012, 28, 4), plastic('Rib', '#ff8a7a', rough=0.3), loc=(0, 0, z))
    # the handle over the top, hinged at the sides
    mb.add(tube([Vector((0.33 * math.cos(t), 0.0, 0.08 + 0.42 * math.sin(t))) for t in [R(180 * j / 14) for j in range(15)]], 0.016, 6), yel)
    for sx in (-1, 1):
        mb.add(cyl(0.035, 0.02, 12), yel, loc=(sx * 0.335, 0, 0.08), rot=(0, R(90), 0))
    # a starfish sticker on the front
    mb.add(slab(star_pts(5, 0.075, 0.032), 0.012, bevel=0.004), plastic('Starfish', '#ff9a3d'), loc=(0, -0.325, 0.16), rot=(R(-6), 0, 0))
    main(rig, mb, k)
    # the spade, tucked through the handle
    sp = MB().add(cyl(0.016, 0.34, 8), blu, loc=(0, 0, 0.0))
    sp.add(slab([(-0.06, 0.0), (0.06, 0.0), (0.065, -0.1), (0.0, -0.16), (-0.065, -0.1)], 0.014, bevel=0.004), blu, loc=(0, 0, 0.0))
    sp.add(torus(0.035, 0.012, 12, 4), blu, loc=(0, 0, 0.36), rot=(R(90), 0, 0))
    sp.obj(f'{k}_Spade', rig.root, (0.16, 0.0, 0.3), (R(4), R(-38), 0))
    return done(rig, it)


def swimGoggles(it):
    k = it['key']; rig = start(k)
    rim = plastic('Mint', '#3ddcb4', rough=0.3); ln = glass('Lens', '#7fe6ff', 0.4)
    mb = MB()
    I.frames(mb, rim, ln, r=0.19, t=0.045, temples=False)
    for sx in (-1, 1):
        mb.add(lathe([(0.2, -0.05), (0.222, 0.0), (0.205, 0.05)], 24, caps=False), plastic('Cup', '#1f9a8f', rough=0.35), loc=(sx * EX, 0.02, 0), rot=(R(90), 0, 0))
    strap(mb, plastic('Strap', '#ff7ab8', rough=0.6), r=0.03)
    main(rig, mb, k)
    return done(rig, it)


def paperSailboat(it):
    k = it['key']; rig = start(k)
    hull_ = paper('Hull', '#fff8e6'); fold = paper('Fold', '#e9dcc0'); sail = paper('Sail', '#ffffff'); flag = paper('Flag', '#ff5d5d')
    B = Matrix.Translation((0, 0.16, -0.18))
    # a folded paper boat lying along the back: a trapezoid hull with its two folded peaks
    mb = MB().add(slab([(-0.42, 0.06), (-0.3, -0.1), (0.3, -0.1), (0.42, 0.06)], 0.2, bevel=0.006), hull_, M=B)
    for sx in (-1, 1):
        mb.add(slab([(sx * 0.1, 0.06), (sx * 0.42, 0.06), (sx * 0.2, 0.22)], 0.012), fold, M=B @ Matrix.Translation((0, -0.105, 0)), smooth=False)
        mb.add(slab([(sx * 0.1, 0.06), (sx * 0.42, 0.06), (sx * 0.2, 0.22)], 0.012), fold, M=B @ Matrix.Translation((0, 0.105, 0)), smooth=False)
    mb.add(cyl(0.014, 0.78, 8), plastic('Mast', '#c8955a', rough=0.7), M=B @ Matrix.Translation((0, 0, 0.0)))
    mb.add(slab([(0.02, 0.12), (0.02, 0.74), (0.36, 0.14)], 0.01), sail, M=B, smooth=False)
    mb.add(slab([(-0.02, 0.18), (-0.02, 0.62), (-0.24, 0.18)], 0.01), sail, M=B, smooth=False)
    mb.add(slab([(0.01, 0.74), (0.01, 0.84), (0.14, 0.79)], 0.01), flag, M=B, smooth=False)
    main(rig, mb, k)
    return done(rig, it)


# ================================================================= week 2: the rock pool
def paperPirateHat(it):
    k = it['key']; rig = start(k)
    news = paper('News', '#f2efe6'); ink = M('Paper_Ink', '#3a3346', rough=0.9); bone = paper('Bone', '#ffffff')
    mb = MB()
    hat = [(-0.5, 0.0), (0.5, 0.0), (0.4, 0.16), (0.18, 0.46), (0.0, 0.6), (-0.18, 0.46), (-0.4, 0.16)]
    sheet = {}
    for side in (-1, 1):
        # each sheet stands on the front (side -1) or back edge of the head and leans in to meet the other
        S_ = Matrix.Translation((0, side * 0.3, -0.04)) @ Matrix.Rotation(R(side * 28), 4, 'X')
        sheet[side] = S_
        mb.add(slab(hat, 0.02, bevel=0.004), news, M=S_, smooth=False)
        mb.add(box(1.0, 0.03, 0.09, bevel=0.006), news, M=S_ @ Matrix.Translation((0, side * 0.02, 0.05)))
        for j in range(5):
            w = 0.56 - 0.1 * j
            mb.add(box(w, 0.006, 0.014), ink, M=S_ @ Matrix.Translation((0, side * 0.013, 0.13 + 0.05 * j)), smooth=False)
    # a paper skull and bones on the front sheet
    F_ = sheet[-1] @ Matrix.Translation((0, -0.03, 0.34))
    mb.add(sphere(0.06, 12, 6), bone, M=F_ @ Matrix.Diagonal((1, 0.4, 1, 1)))
    for sx in (-1, 1):
        mb.add(box(0.22, 0.012, 0.028, bevel=0.006), bone, M=F_ @ Matrix.Translation((0, 0.01, -0.07)) @ Matrix.Rotation(R(sx * 30), 4, 'Y'))
        mb.add(sphere(0.013, 6, 3), ink, M=F_ @ Matrix.Translation((sx * 0.022, -0.024, 0.008)))
    # a red paper plume tucked in at the side
    for j in range(5):
        t = j / 4
        mb.add(slab([(0.0, 0.0), (0.05, 0.12), (0.0, 0.3), (-0.05, 0.12)], 0.01), paper('Plume', '#ff4d5a' if j % 2 else '#ff8a7a'),
               loc=(0.36, 0.0, 0.18), rot=(0, R(-30 + 15 * j), 0), smooth=False)
    main(rig, mb, k)
    return done(rig, it, view=(24, 12))


def snorkelMask(it):
    k = it['key']; rig = start(k)
    rub = plastic('Rubber', '#2a6fdb', rough=0.45); ln = glass('Lens', '#bff5ff', 0.3); org = plastic('Orange', '#ff8a3d', rough=0.35)
    ring = []
    for j in range(36):
        t = 2 * math.pi * j / 36
        c, s_ = math.cos(t), math.sin(t)
        ring.append((0.46 * math.copysign(abs(c) ** 0.55, c), 0.03 + 0.27 * math.copysign(abs(s_) ** 0.55, s_)))
    mb = MB().add(tube([Vector((x, -0.07, z)) for x, z in ring + ring[:1]], 0.05, 8, caps=None), rub)
    mb.add(tube([Vector((x * 0.97, -0.01, z * 0.97)) for x, z in ring + ring[:1]], 0.035, 6, caps=None), rub)
    mb.add(slab([(x * 0.97, z * 0.97) for x, z in ring], 0.012), ln, loc=(0, -0.085, 0))
    mb.add(box(0.16, 0.12, 0.12, bevel=0.045), rub, loc=(0, -0.16, -0.24))
    strap(mb, plastic('Strap', '#1a3f8a', rough=0.6), r=0.04)
    # the snorkel up the right side, its mouthpiece round to the front
    pts = [Vector((0.06, -0.24, -0.34)), Vector((0.3, -0.2, -0.36)), Vector((0.52, -0.06, -0.26)), Vector((0.56, 0.02, 0.1)),
           Vector((0.56, 0.04, 0.5)), Vector((0.54, 0.04, 0.72))]
    mb.add(tube(pts, 0.04, 10, caps='flat'), plastic('Tube', '#ffd23a', rough=0.35))
    mb.add(cyl(0.055, 0.1, 12, bevel=0.015), org, loc=(0.54, 0.04, 0.7))
    mb.add(box(0.12, 0.05, 0.06, bevel=0.02), org, loc=(0.06, -0.26, -0.34))
    main(rig, mb, k)
    return done(rig, it)


def beachBallPack(it):
    k = it['key']; rig = start(k)
    cols = [plastic('Red', '#ff4d5a'), plastic('White', '#fffaf0'), plastic('Blue', '#3d8bff'), plastic('White', '#fffaf0'),
            plastic('Yellow', '#ffd23a'), plastic('White', '#fffaf0')]
    mb = MB()
    for g in range(6):
        bm_ = sphere(0.3, 30, 14)
        keep = [f for f in bm_.faces if not (2 * math.pi * g / 6 <= (math.atan2(f.calc_center_median().y, f.calc_center_median().x) % (2 * math.pi)) < 2 * math.pi * (g + 1) / 6)]
        bmesh.ops.delete(bm_, geom=keep, context='FACES')
        mb.add(bm_, cols[g])
    for s_ in (-1, 1):
        mb.add(cyl(0.07, 0.02, 16), plastic('Cap', '#ffffff'), loc=(0, 0, s_ * 0.292), rot=(0 if s_ > 0 else R(180), 0, 0))
    # the string net that holds it
    net = plastic('Net', '#2b2f4a', rough=0.8)
    for j in range(4):
        mb.add(torus(0.305, 0.008, 32, 4), net, rot=(0, R(90), R(45 * j)))
    mb.add(torus(0.21, 0.008, 28, 4), net, loc=(0, 0, 0.22))
    ob = main(rig, mb, k)
    ob.location, ob.rotation_euler = (0, 0.33, 0.04), (R(70), R(14), 0)
    return done(rig, it, view=(200, 18))


# ================================================================= week 3: seaside toys
def rubberDuckHat(it):
    k = it['key']; rig = start(k)
    yel = plastic('Duck', '#ffd23a', rough=0.25); org = plastic('Beak', '#ff8a3d', rough=0.3)
    s = std()
    mb = MB().add(sphere(1, 22, 11), yel, loc=(0, 0.04, 0.12), scale=(0.34, 0.41, 0.26))
    mb.add(sphere(0.17, 20, 10), yel, loc=(0, -0.2, 0.42))
    mb.add(sphere(1, 14, 7), org, loc=(0, -0.36, 0.39), scale=(0.09, 0.07, 0.035))
    mb.add(sphere(1, 14, 7), org, loc=(0, -0.35, 0.37), scale=(0.08, 0.065, 0.03))
    for sx in (-1, 1):
        mb.add(sphere(0.042, 14, 7), s['white'], loc=(sx * 0.075, -0.33, 0.48))
        mb.add(sphere(0.026, 10, 5), s['pupil'], loc=(sx * 0.078, -0.362, 0.484))
        mb.add(sphere(0.009, 6, 3), s['shine'], loc=(sx * 0.07, -0.385, 0.497))
        mb.add(sphere(1, 12, 6), yel, loc=(sx * 0.28, 0.06, 0.2), rot=(0, R(sx * 20), 0), scale=(0.07, 0.2, 0.1))
    mb.add(cone(0.1, 0.18, 14), yel, loc=(0, 0.4, 0.2), rot=(R(-60), 0, 0))
    main(rig, mb, k)
    return done(rig, it)


def shellShades(it):
    k = it['key']; rig = start(k)
    shell = plastic('Shell', '#ffb3c8', rough=0.3); rib = plastic('Rib', '#ff8fb0', rough=0.3); hinge = plastic('Cream', '#fff3d6')

    def lens(mb, sx):
        # a scallop: a fan of ribs from a hinge under the eye
        pts = [(0.0, -0.18)]
        for j in range(15):
            t = R(15 + 150 * j / 14)
            r = 0.24 + 0.015 * (j % 2)
            pts.append((r * math.cos(t), -0.15 + r * math.sin(t) * 1.15))
        mb.add(slab(pts, 0.03, bevel=0.008, smooth=True), shell, loc=(sx * EX, -0.05, 0.04))
        for j in range(7):
            t = R(28 + 124 * j / 6)
            mb.add(tube([Vector((sx * EX, -0.068, -0.15)), Vector((sx * EX + 0.22 * math.cos(t), -0.068, -0.15 + 0.24 * math.sin(t)))], 0.008, 4), rib)
        mb.add(box(0.12, 0.04, 0.05, bevel=0.015), hinge, loc=(sx * EX, -0.06, -0.15))
    mb = MB()
    I.frames(mb, shell, shape=lens, temple_mat=plastic('Temple', '#ff8fb0'))
    main(rig, mb, k)
    return done(rig, it)


def sandcastlePack(it):
    k = it['key']; rig = start(k)
    sand = plastic('Sand', '#f2c879', rough=0.85); dark = plastic('SandDark', '#d9a85a', rough=0.85); flag = paper('Flag', '#ff5d5d')
    T = Matrix.Translation((0, 0.24, -0.16))
    mb = MB().add(box(0.56, 0.32, 0.24, bevel=0.03), sand, M=T)
    for j in range(5):
        mb.add(box(0.07, 0.07, 0.07), sand, M=T @ Matrix.Translation((-0.24 + 0.12 * j, -0.12, 0.155)))
    for sx, h_ in ((-1, 0.34), (0, 0.5), (1, 0.34)):
        x = sx * 0.2
        r = 0.1 if sx else 0.12
        mb.add(cyl(r * 1.08, h_, 16, r2=r), sand, M=T @ Matrix.Translation((x, 0.02, 0.1)))
        for z in (0.1 + h_ * 0.35, 0.1 + h_ * 0.7):
            mb.add(torus(r * 1.04 + 0.004, 0.01, 16, 4), dark, M=T @ Matrix.Translation((x, 0.02, z)))
        for j in range(6):
            a = 2 * math.pi * j / 6
            mb.add(box(0.045, 0.045, 0.05), sand, M=T @ Matrix.Translation((x + r * 0.85 * math.cos(a), 0.02 + r * 0.85 * math.sin(a), 0.1 + h_ + 0.02)))
    mb.add(box(0.12, 0.03, 0.14, bevel=0.03), dark, M=T @ Matrix.Translation((0, -0.15, -0.04)))
    mb.add(cyl(0.008, 0.2, 6), plastic('Pole', '#ffffff'), M=T @ Matrix.Translation((0, 0.02, 0.6)))
    mb.add(slab([(0.0, 0.0), (0.0, 0.1), (0.16, 0.05)], 0.008), flag, M=T @ Matrix.Translation((0.008, 0.02, 0.69)), smooth=False)
    main(rig, mb, k)
    return done(rig, it)


# ================================================================= week 4: to sea (neon trims, plated metal)
def anchor(mb, mtl, s=1.0, at=(0, 0, 0), rot=(0, 0, 0)):
    A = Matrix.Translation(at) @ Euler(rot).to_matrix().to_4x4() @ Matrix.Diagonal((s, s, s, 1))
    mb.add(tube([Vector((0, 0, -0.1)), Vector((0, 0, 0.1))], 0.014, 6), mtl, M=A)
    mb.add(torus(0.025, 0.009, 12, 4), mtl, M=A @ Matrix.Translation((0, 0, 0.125)) @ Matrix.Rotation(R(90), 4, 'X'))
    mb.add(tube([Vector((-0.05, 0, 0.065)), Vector((0.05, 0, 0.065))], 0.01, 6), mtl, M=A)
    mb.add(torus(0.085, 0.012, 20, 5, arc=R(150), a0=R(195)), mtl, M=A @ Matrix.Translation((0, 0, -0.02)) @ Matrix.Rotation(R(90), 4, 'X'))
    for sx in (-1, 1):
        mb.add(cone(0.025, 0.05, 6), mtl, M=A @ Matrix.Translation((sx * 0.083, 0, -0.01)) @ Matrix.Rotation(R(sx * -30), 4, 'Y'))


def neonSailorCap(it):
    k = it['key']; rig = start(k)
    wh = plastic('White', '#f4f7ff', rough=0.3); navy = plastic('Navy', '#1d2a5a', rough=0.4); vis = plastic('Visor', '#14101e', rough=0.15)
    mb = MB().add(lathe([(0.0, -0.06), (0.335, -0.06), (0.345, 0.08), (0.4, 0.2), (0.41, 0.25), (0.36, 0.28), (0.0, 0.29)], 32), wh)
    mb.add(cyl(0.348, 0.12, 32, z0=-0.06), navy)
    mb.add(slab([(0.31 * math.cos(t), 0.31 * math.sin(t) * 0.62) for t in [R(180 + 180 * j / 14) for j in range(15)]], 0.022, bevel=0.008), vis,
           loc=(0, -0.3, -0.06), rot=(R(90 - 14), 0, 0))
    mb.add(tube([Vector((0.356 * math.cos(t), 0.356 * math.sin(t), 0.03)) for t in [R(200 + 140 * j / 12) for j in range(13)]], 0.012, 6), gold())
    anchor(mb, neon('Cyan', 'cyan', 2.0), s=0.9, at=(0, -0.36, 0.12), rot=(R(-12), 0, 0))
    main(rig, mb, k)
    return done(rig, it)


def captainsSpyglass(it):
    k = it['key']; rig = start(k)
    br = M('Metal_Brass', '#e0a64a', rough=0.24, metal=0.45); dk = metal('Dark', '#5a3a1a'); cy = neon('Cyan', 'cyan', 2.0)
    mb = MB().add(torus(0.21, 0.03, 24, 6), br, loc=(EX, -0.03, 0), rot=(R(90), 0, 0))
    mb.add(cyl(0.2, 0.012, 24, z0=-0.006), glass('Lens', '#d8f4ff', 0.3), loc=(EX, -0.03, 0), rot=(R(90), 0, 0))
    y = -0.03
    for j, (r, L) in enumerate(((0.17, 0.14), (0.14, 0.14), (0.115, 0.14))):
        mb.add(cyl(r, L, 18), br, loc=(EX, y, 0), rot=(R(90), 0, 0))
        mb.add(torus(r + 0.006, 0.012, 18, 4), dk, loc=(EX, y - 0.005, 0), rot=(R(90), 0, 0))
        y -= L
    mb.add(torus(0.11, 0.016, 24, 6), cy, loc=(EX, y - 0.004, 0), rot=(R(90), 0, 0))
    mb.add(cyl(0.1, 0.01, 24), glass('Front', '#00e5ff', 0.45, glow=0.6), loc=(EX, y, 0), rot=(R(90), 0, 0))
    mb.add(tube([Vector((EX + 0.21, -0.03, 0.0)), Vector((0.5, 0.05, 0.03)), Vector((0.55, 0.3, 0.02))], 0.016, 6), br)
    main(rig, mb, k)
    return done(rig, it, view=(30, 8))


def neonSurfboard(it):
    k = it['key']; rig = start(k)
    deck = plastic('Board', '#f4f7ff', rough=0.25)
    L, W = 0.62, 0.17
    right = []
    for j in range(17):
        z = -L + 2 * L * j / 16
        u = z / L
        w = W * math.sqrt(max(0.0, 1 - u * u)) ** 0.75 * (1 - 0.32 * max(0.0, u))
        right.append((max(w, 0.004), z))
    outline = right + [(-x, z) for x, z in reversed(right)]
    bm_ = slab(outline, 0.04, bevel=0.012)
    warp(bm_, lambda v: v + Vector((0, 0.05 * smoothstep(L - 0.2, L, v.z), 0)))
    D = Matrix.Translation((0, 0.08, -0.08)) @ Matrix.Rotation(R(-16), 4, 'Y')
    mb = MB().add(bm_, deck, M=D)
    mb.add(box(0.03, 0.01, 1.0), neon('Cyan', 'cyan', 2.0), M=D @ Matrix.Translation((0, 0.023, -0.02)))
    for sx in (-1, 1):
        mb.add(box(0.012, 0.01, 0.9), neon('Magenta', 'magenta', 1.8), M=D @ Matrix.Translation((sx * 0.06, 0.023, -0.04)))
    mb.add(slab([(0.0, 0.0), (0.0, 0.17), (0.13, 0.02)], 0.016, bevel=0.005), plastic('Fin', '#1d2a5a'),
           M=D @ Matrix.Translation((0, 0.02, -0.5)) @ Matrix.Rotation(R(90), 4, 'Z'))
    mb.add(torus(0.025, 0.008, 12, 4), metal('Ring', '#d9e0ec'), M=D @ Matrix.Translation((0, 0.03, -0.58)) @ Matrix.Rotation(R(90), 4, 'Y'))
    main(rig, mb, k)
    return done(rig, it)


# ================================================================= week 5
def jellyfishHat(it):
    k = it['key']; rig = start(k)
    bell = glass('Bell', '#ff7bd5', 0.5, glow=0.5); frill = neon('Frill', '#ff9ae0', 1.4); spot = neon('Spot', '#c6b6ff', 1.8)
    bellp = lambda r, h, n: [(r * math.cos(R(90 * j / n)), h * math.sin(R(90 * j / n))) for j in range(n)] + [(0.0, h)]
    mb = MB().add(lathe(bellp(0.38, 0.36, 8), 28, caps=False), bell, loc=(0, 0, -0.04))
    mb.add(lathe(bellp(0.3, 0.27, 6), 24, caps=False), glass('Inner', '#a45cff', 0.45, glow=0.6), loc=(0, 0, -0.03))
    for j in range(16):
        a = 2 * math.pi * j / 16
        mb.add(sphere(0.045, 8, 4), frill, loc=(0.38 * math.cos(a), 0.38 * math.sin(a), -0.04))
    for (a, z) in ((0.4, 0.2), (2.3, 0.14), (4.1, 0.22), (5.4, 0.12), (1.2, 0.27)):
        rr = 0.36 * math.sqrt(max(0.0, 1 - ((z + 0.04) / 0.36) ** 2)) + 0.004
        mb.add(sphere(0.03, 8, 4), spot, loc=(rr * math.cos(a), rr * math.sin(a), z))
    main(rig, mb, k)
    tn = MB()
    for j in range(7):
        a = R(10 + 160 * j / 6)                     # round the sides and back, none in front of the face
        x, y = 0.33 * math.cos(a), 0.33 * math.sin(a)
        pts = [Vector((x, y, -0.04)), Vector((x * 1.05, y * 1.05 + 0.02, -0.22)), Vector((x * 1.0, y * 1.08 + 0.04, -0.4)), Vector((x * 1.08, y * 1.1 + 0.06, -0.55 - 0.05 * (j % 2)))]
        tn.add(tube(pts, [0.022, 0.018, 0.013, 0.006], 6), frill)
    sway(rig, k, tn, (0, 0, 0), 'Tentacles', axis=(1, 0, 0), amp=4, k=2)
    return done(rig, it)


def sonarSpecs(it):
    k = it['key']; rig = start(k)
    rim = neon('Cyan', 'cyan', 2.0); ln = glass('Lens', '#0a3a5a', 0.7, glow=0.2)
    mb = MB()
    I.frames(mb, rim, ln, r=0.2, t=0.028, temple_mat=plastic('Black', '#1a1530'))
    for sx in (-1, 1):
        for r in (0.07, 0.13):
            mb.add(torus(r, 0.006, 18, 3), neon('Ring', '#7fe6ff', 1.6), loc=(sx * EX, -0.05, 0), rot=(R(90), 0, 0))
        mb.add(sphere(0.018, 8, 4), neon('Ping', '#ffffff', 2.4), loc=(sx * EX, -0.052, 0))
    main(rig, mb, k)
    for side, sx in (('L', -1), ('R', 1)):
        sw = MB().add(torus(0.17, 0.012, 12, 4, arc=R(70)), neon('Sweep', '#c6f000', 2.2), rot=(R(90), 0, 0))
        I.spinner(rig, k, sw, (sx * EX, -0.06, 0), axis=(0, 1, 0), turns=-sx, name=f'Sweep_{side}')
    return done(rig, it)


def sharkFin(it):
    k = it['key']; rig = start(k)
    st = metal('Shark', '#6c7fa8', 0.3); belly = plastic('Belly', '#e8eef8'); edge = neon('Cyan', 'cyan', 1.8)
    # drawn as (out of the back, up the back) and turned so "out" is +Y: the fin's plane holds the spine
    fin = [(0.0, 0.3), (0.13, 0.3), (0.27, 0.22), (0.41, 0.04), (0.54, -0.24), (0.38, -0.13), (0.24, -0.1), (0.11, -0.12), (0.0, -0.2)]
    FN = Matrix.Translation((0, 0.04, 0.0)) @ Matrix.Rotation(R(90), 4, 'Z')
    mb = MB().add(slab(fin, 0.08, bevel=0.03, segs=2, smooth=True), st, M=FN)
    mb.add(tube([Vector((0, 0.04 + u, v)) for u, v in fin[:5]], 0.018, 6), edge)
    mb.add(box(0.2, 0.08, 0.6, bevel=0.035), st, loc=(0, 0.04, -0.04))
    mb.add(box(0.12, 0.085, 0.42, bevel=0.03), belly, loc=(0, 0.03, -0.06))
    for z in (-0.24, -0.04, 0.16):
        for sx in (-1, 1):
            mb.add(sphere(0.016, 8, 4), metal('Rivet', '#d9e0ec'), loc=(sx * 0.08, 0.085, z))
    main(rig, mb, k)
    return done(rig, it, view=(262, 6))


# ================================================================= week 6
def octopusCap(it):
    k = it['key']; rig = start(k)
    skin = plastic('Octo', '#c25ad8', rough=0.35); suck = neon('Sucker', '#ffd6f6', 1.4)
    s = std()
    mb = MB().add(lathe([(0.0, -0.04), (0.34, -0.04), (0.36, 0.08), (0.35, 0.24), (0.29, 0.42), (0.18, 0.54), (0.0, 0.58)], 28), skin)
    for sx in (-1, 1):
        mb.add(sphere(0.07, 16, 8), s['white'], loc=(sx * 0.12, -0.3, 0.2), scale=(1, 0.6, 1.1))
        mb.add(sphere(0.04, 12, 6), s['pupil'], loc=(sx * 0.12, -0.335, 0.19))
        mb.add(sphere(0.012, 6, 3), s['shine'], loc=(sx * 0.11, -0.36, 0.215))
    mb.add(sphere(1, 12, 6), M('Blush', 'blush', rough=0.6), loc=(-0.22, -0.26, 0.1), scale=(0.04, 0.012, 0.025))
    mb.add(sphere(1, 12, 6), M('Blush', 'blush', rough=0.6), loc=(0.22, -0.26, 0.1), scale=(0.04, 0.012, 0.025))
    for j in range(8):
        a = 2 * math.pi * (j + 0.5) / 8
        if math.sin(a) < -0.85:
            continue                                  # none across the face
        c, s_ = math.cos(a), math.sin(a)
        pts = [Vector((0.33 * c, 0.33 * s_, 0.0)), Vector((0.42 * c, 0.42 * s_, -0.08)), Vector((0.5 * c, 0.5 * s_, -0.12)), Vector((0.56 * c, 0.56 * s_, -0.06)), Vector((0.55 * c, 0.55 * s_, 0.02))]
        mb.add(tube(pts, [0.06, 0.05, 0.04, 0.028, 0.012], 8), skin)
        for t, rr in ((0.42, 0.016), (0.5, 0.013)):
            mb.add(sphere(rr, 6, 3), suck, loc=(t * c, t * s_, -0.13 + (0.5 - t) * 0.3))
    main(rig, mb, k)
    return done(rig, it)


def pearlSpecs(it):
    k = it['key']; rig = start(k)
    rim = M('Metal_Rose', '#f2b8c6', rough=0.22, metal=0.45); pearl = M('Plastic_Pearl', '#fff4f0', rough=0.12, metal=0.2)
    ln = glass('Lens', '#ffc4ea', 0.38)
    def lens(mb, sx):
        mb.add(torus(0.2, 0.024, 24, 6), rim, loc=(sx * EX, -0.03, 0), rot=(R(90), 0, 0))
        mb.add(cyl(0.2, 0.012, 24, z0=-0.006), ln, loc=(sx * EX, -0.03, 0), rot=(R(90), 0, 0))
    mb = MB()
    I.frames(mb, rim, shape=lens)
    for sx in (-1, 1):
        mb.add(torus(0.17, 0.008, 24, 3), neon('Pink', '#ff7bd5', 1.8), loc=(sx * EX, -0.045, 0), rot=(R(90), 0, 0))
        for j in range(11):
            a = 2 * math.pi * (j + 0.5) / 11 + R(90)
            mb.add(sphere(0.027, 8, 4), pearl, loc=(sx * EX + 0.225 * math.cos(a), -0.04, 0.225 * math.sin(a)))
    main(rig, mb, k)
    return done(rig, it)


def treasureChestPack(it):
    k = it['key']; rig = start(k)
    wood = plastic('Wood', '#8a4f24', rough=0.7); band = gold(); coin = M('Metal_Coin', 'gold', rough=0.25, metal=0.45, emit='gold', emit_str=0.2)
    T = Matrix.Translation((0, 0.22, -0.08))
    mb = MB().add(box(0.54, 0.32, 0.28, bevel=0.02), wood, M=T)
    lid = cyl(0.16, 0.54, 20, z0=-0.27)
    bmesh.ops.delete(lid, geom=[f for f in lid.faces if f.calc_center_median().x < -0.01], context='FACES')
    L_ = T @ Matrix.Translation((0, 0.16, 0.14)) @ Matrix.Rotation(R(-38), 4, 'X') @ Matrix.Translation((0, -0.16, 0)) @ Matrix.Rotation(R(-90), 4, 'Y')
    mb.add(lid, wood, M=L_)
    for x in (-0.2, 0.2):
        mb.add(box(0.04, 0.34, 0.3), band, M=T @ Matrix.Translation((x, 0, 0)))
        mb.add(torus(0.165, 0.018, 20, 4, arc=R(180), a0=R(-90)), band, M=L_ @ Matrix.Translation((0, 0, x)))
    mb.add(box(0.08, 0.03, 0.1, bevel=0.01), band, M=T @ Matrix.Translation((0, -0.17, 0.08)))
    mb.add(slab([(-0.012, -0.02), (0.012, -0.02), (0.006, 0.0), (0.016, 0.02), (-0.016, 0.02), (-0.006, 0.0)], 0.01), neon('Keyhole', '#ffd23a', 2.0),
           M=T @ Matrix.Translation((0, -0.187, 0.08)))
    mb.add(box(0.48, 0.26, 0.02), neon('Gold', '#ffd23a', 1.4), M=T @ Matrix.Translation((0, 0.0, 0.13)))
    for j in range(7):
        x = -0.18 + 0.06 * j
        mb.add(cyl(0.04, 0.012, 14), coin, M=T @ Matrix.Translation((x, -0.04 + 0.03 * (j % 3), 0.15 + 0.012 * (j % 2))) @ Matrix.Rotation(R(10 * (j - 3)), 4, 'X'))
    mb.add(gem(0.04, 0.02, 0.05, 6), gemm('Ruby', '#ff2b6a', 0.8), M=T @ Matrix.Translation((0.1, 0.02, 0.18)))
    main(rig, mb, k)
    return done(rig, it, view=(200, 18))


# ================================================================= week 7: the deep (brass, hologram, gems)
def brassDivingHelmet(it):
    k = it['key']; rig = start(k)
    br = M('Metal_Brass', '#e0a64a', rough=0.24, metal=0.45); cu = M('Metal_Copper', '#c87a3a', rough=0.28, metal=0.45)
    gl = glass('Port', '#00e5ff', 0.4, glow=0.7)
    mb = MB().add(lathe([(0.0, -0.18), (0.44, -0.18), (0.46, -0.04), (0.44, 0.12), (0.36, 0.28), (0.2, 0.37), (0.0, 0.39)], 28), cu)
    mb.add(torus(0.455, 0.04, 28, 6), br, loc=(0, 0, -0.17))
    for j in range(12):
        a = 2 * math.pi * j / 12
        mb.add(sphere(0.025, 8, 4), br, loc=(0.49 * math.cos(a), 0.49 * math.sin(a), -0.16))
    for (a, r, z) in ((-90, 0.15, 0.06), (0, 0.1, 0.04), (180, 0.1, 0.04)):
        c, s_ = math.cos(R(a)), math.sin(R(a))
        rad = 0.45
        mb.add(torus(r, 0.03, 20, 5), br, loc=(rad * c, rad * s_, z), rot=(R(90), 0, R(a + 90)))
        mb.add(cyl(r, 0.02, 20), gl, loc=((rad - 0.005) * c, (rad - 0.005) * s_, z), rot=(R(90), 0, R(a + 90)))
        if a == -90:
            for sx in (-1, 1):
                mb.add(box(0.016, 0.02, r * 2), br, loc=(sx * 0.05, -0.47, z))
            mb.add(box(r * 2, 0.02, 0.016), br, loc=(0, -0.47, z))
    mb.add(cyl(0.05, 0.1, 12), br, loc=(0, 0.0, 0.36))
    mb.add(sphere(0.045, 12, 6), gemm('Aqua', '#3fffd0', 0.8), loc=(0, 0, 0.47))
    mb.add(cyl(0.05, 0.14, 12), br, loc=(0.18, 0.32, 0.12), rot=(R(-60), 0, 0))
    main(rig, mb, k)
    return done(rig, it)


def anglerLamp(it):
    k = it['key']; rig = start(k)
    stalk = plastic('Stalk', '#3a2f5c', rough=0.4); lure = neon('Lure', '#c6f000', 2.4)
    # a little clip on the brow, its stalk arching forward and down
    mb = MB().add(box(0.22, 0.08, 0.06, bevel=0.025), metal('Clip', '#4a5070'), loc=(0, 0.13, 0.43))
    pts = [Vector((0, 0.13, 0.45)), Vector((0, 0.04, 0.6)), Vector((0, -0.14, 0.68)), Vector((0, -0.3, 0.62)), Vector((0, -0.4, 0.47)), Vector((0, -0.42, 0.34))]
    mb.add(tube(pts, [0.03, 0.026, 0.022, 0.018, 0.014, 0.012], 8), stalk)
    main(rig, mb, k)
    lm = MB().add(sphere(0.06, 18, 9), lure, loc=(0, 0, -0.07))
    lm.add(sphere(0.1, 18, 9), glass('Glow', '#c6f000', 0.25, glow=1.2), loc=(0, 0, -0.07))
    lm.add(tube([Vector((0, 0, 0.0)), Vector((0, 0, -0.02))], 0.01, 6), stalk)
    sway(rig, k, lm, (0, -0.42, 0.34), 'Lure', axis=(1, 0, 0), amp=10, k=1)
    return done(rig, it, view=(30, 6))


def submarinePack(it):
    k = it['key']; rig = start(k)
    yel = plastic('Sub', '#ffd23a', rough=0.3); br = M('Metal_Brass', '#e0a64a', rough=0.24, metal=0.45); gl = glass('Port', '#00e5ff', 0.4, glow=0.8)
    S_ = Matrix.Translation((0, 0.28, -0.04)) @ Matrix.Rotation(R(90), 4, 'Y')
    mb = MB().add(lathe([(0.0, -0.38), (0.1, -0.35), (0.16, -0.24), (0.17, 0.0), (0.16, 0.22), (0.11, 0.34), (0.0, 0.38)], 24), yel, M=S_)
    mb.add(box(0.16, 0.12, 0.14, bevel=0.04), yel, loc=(0.04, 0.28, 0.17))
    mb.add(cyl(0.014, 0.16, 6), br, loc=(0.08, 0.28, 0.22))
    mb.add(cyl(0.014, 0.06, 6), br, loc=(0.08, 0.28, 0.38), rot=(R(-90), 0, 0))
    for x in (-0.16, 0.0, 0.16):
        mb.add(torus(0.05, 0.014, 16, 5), br, loc=(x, 0.28 + 0.165, -0.03), rot=(R(90), 0, 0))
        mb.add(cyl(0.048, 0.012, 16), gl, loc=(x, 0.28 + 0.16, -0.03), rot=(R(90), 0, 0))
    for s_ in (-1, 1):
        mb.add(slab([(-0.4, s_ * 0.06), (-0.24, s_ * 0.08), (-0.38, s_ * 0.2)], 0.014), yel, loc=(0, 0.28, -0.04))
    mb.add(slab([(-0.4, -0.06), (-0.24, -0.08), (-0.38, -0.2)], 0.014), yel, loc=(0, 0.28, -0.04), rot=(R(90), 0, 0))
    mb.add(gem(0.03, 0.015, 0.035, 6), gemm('Aqua', '#3fffd0', 0.8), loc=(0.37, 0.28, -0.04), rot=(0, R(90), 0))
    main(rig, mb, k)
    pr = MB().add(cyl(0.025, 0.05, 10, z0=-0.025), br, rot=(0, R(90), 0))
    for j in range(3):
        a = 2 * math.pi * j / 3
        pr.add(sphere(1, 10, 5), br, loc=(0, 0.06 * math.cos(a), 0.06 * math.sin(a)), rot=(a, 0, 0), scale=(0.012, 0.03, 0.06))
    I.spinner(rig, k, pr, (-0.41, 0.28, -0.04), axis=(1, 0, 0), turns=2, name='Prop')
    return done(rig, it, view=(200, 14))


# ================================================================= week 8
def nautilusHelm(it):
    k = it['key']; rig = start(k)
    pearl = M('Metal_Pearl', '#f6efe8', rough=0.18, metal=0.3); stripe = M('Metal_Copper', '#c87a3a', rough=0.28, metal=0.45)
    mb = MB().add(lathe([(0.0, -0.08), (0.37, -0.08), (0.38, 0.06), (0.34, 0.2), (0.24, 0.31), (0.0, 0.35)], 28), pearl)
    for j in range(7):
        a = R(-90 + (j - 3) * 24)
        pts = [Vector((0.375 * math.cos(a), 0.375 * math.sin(a), -0.06)), Vector((0.375 * math.cos(a), 0.375 * math.sin(a), 0.07)),
               Vector((0.335 * math.cos(a), 0.335 * math.sin(a), 0.2)), Vector((0.22 * math.cos(a), 0.22 * math.sin(a), 0.315))]
        mb.add(tube(pts, 0.014, 5), stripe)
    # a nautilus over each ear: a shell coiled in the side plane, copper bands across its whorl
    for sx in (-1, 1):
        sp, rr = [], []
        for j in range(26):
            t = 3.0 * math.pi * j / 25
            r = 0.2 * math.exp(-0.2 * t)
            sp.append(Vector((sx * (0.36 + 0.06 * math.exp(-0.2 * t)), 0.04 + r * math.cos(t), 0.02 + r * math.sin(t))))
            rr.append(0.085 * math.exp(-0.22 * t) + 0.006)
        mb.add(tube(sp, rr, 8), pearl)
        for j in (2, 6, 10, 14):
            mb.add(torus(rr[j] * 1.02, 0.008, 12, 3), stripe, M=Matrix.Translation(sp[j]) @ (sp[j + 1] - sp[j - 1]).to_track_quat('Z', 'Y').to_matrix().to_4x4())
        mb.add(tube(sp[:20], 0.01, 4), neon('Pearl', '#ffd6f6', 1.6), loc=(sx * 0.07, 0, 0))
    mb.add(gem(0.06, 0.03, 0.07, 8), gemm('Aqua', '#3fffd0', 0.9), loc=(0, -0.39, 0.0), rot=(R(-90), 0, 0))
    mb.add(sphere(0.04, 12, 6), M('Plastic_Pearl', '#fff4f0', rough=0.12, metal=0.2), loc=(0, 0, 0.36))
    main(rig, mb, k)
    return done(rig, it)


def mermaidMask(it):
    k = it['key']; rig = start(k)
    g = gold(); sc = gemm('Sea', '#3fd9a0', 0.6); aq = gemm('Aqua', '#3fffd0', 0.9); fin = glass('Fin', '#3fd9a0', 0.55, glow=0.5)
    mb = MB()
    for sx in (-1, 1):
        mb.add(torus(0.23, 0.022, 28, 5), g, loc=(sx * EX, -0.03, 0), rot=(R(90), 0, 0))
        mb.add(slab(ring_band(0.24, 0.32, 8, 172, 12), 0.03), sc, loc=(sx * EX, -0.035, 0.0))
        mb.add(slab(ring_band(0.24, 0.29, 196, 344, 10), 0.03), sc, loc=(sx * EX, -0.035, 0.0))
        for j in range(9):
            a = R(18 + 144 * j / 8)
            mb.add(gem(0.022, 0.01, 0.014, 6), aq, loc=(sx * EX + 0.28 * math.cos(a), -0.055, 0.28 * math.sin(a)), rot=(R(-90), 0, 0))
        flare = [(0.0, 0.0), (0.18, 0.12), (0.34, 0.34), (0.2, 0.3), (0.26, 0.42), (0.08, 0.26)]
        mb.add(slab([(sx * x, z) for x, z in (flare if sx > 0 else list(reversed(flare)))], 0.02), fin, loc=(sx * (EX + 0.24), -0.03, 0.06), smooth=False)
    mb.add(gem(0.04, 0.02, 0.05, 8), aq, loc=(0, -0.07, 0.03), rot=(R(-90), 0, 0))
    mb.add(sphere(0.018, 8, 4), M('Plastic_Pearl', '#fff4f0', rough=0.12, metal=0.2), loc=(0, -0.07, -0.05))
    main(rig, mb, k)
    return done(rig, it)


def mantaWings(it):
    k = it['key']; rig = start(k)
    top = plastic('Manta', '#1d2a5a', rough=0.35); under = plastic('Under', '#e8eef8', rough=0.4); edge = neon('Cyan', 'cyan', 2.0)

    def build(mb, sx):
        pts = [(0.0, 0.12), (0.3, 0.16), (0.58, 0.1), (0.82, -0.02), (0.6, -0.08), (0.34, -0.14), (0.0, -0.2)]
        P = [(sx * x, z) for x, z in (pts if sx > 0 else list(reversed(pts)))]
        mb.add(slab(P, 0.04, bevel=0.014, smooth=True), top, loc=(0, 0.02, 0))
        mb.add(slab([(x * 0.94, z * 0.86 - 0.01) for x, z in P], 0.02), under, loc=(0, -0.012, 0))
        lead = [Vector((sx * x, 0.045, z + 0.005)) for x, z in pts[:4]]
        mb.add(tube(lead, 0.012, 5), edge)
        for (x, z) in ((0.22, 0.04), (0.38, 0.06), (0.3, -0.06)):
            mb.add(sphere(0.022, 8, 4), plastic('Spot', '#e8eef8'), loc=(sx * x, 0.042, z), scale=(1, 0.4, 1))
    I.wings(rig, k, build, pivot=(0.08, 0.1, 0.04), flap=14)
    tail = MB().add(tube([Vector((0, 0.1, -0.1)), Vector((0, 0.16, -0.36)), Vector((0, 0.2, -0.56))], [0.03, 0.02, 0.006], 6), top)
    tail.add(box(0.16, 0.06, 0.12, bevel=0.04), top, loc=(0, 0.06, 0.0))
    main(rig, tail, k)
    return done(rig, it)


# ================================================================= week 9
def tridentHelm(it):
    k = it['key']; rig = start(k)
    g = M('Metal_Gold', 'gold', rough=0.22, metal=0.45); aq = gemm('Aqua', '#3fffd0', 0.8)
    pearl = M('Plastic_Pearl', '#fff4f0', rough=0.12, metal=0.2)
    mb = MB().add(lathe([(0.0, -0.12), (0.42, -0.12), (0.41, 0.0), (0.37, 0.14), (0.26, 0.26), (0.12, 0.32), (0.0, 0.33)], 32), g)
    mb.add(torus(0.42, 0.03, 36, 8), M('Metal_Teal', '#1f9a8f', rough=0.25, metal=0.4), loc=(0, 0, -0.1))
    for j in range(10):
        a = 2 * math.pi * j / 10
        mb.add(gem(0.03, 0.014, 0.035, 6), aq, loc=(0.445 * math.cos(a), 0.445 * math.sin(a), -0.1), rot=(R(90), 0, a + R(90)))
    # the trident on the brow: a shaft and three barbed prongs
    T = Matrix.Translation((0, -0.32, 0.1)) @ Matrix.Rotation(R(-18), 4, 'X')
    mb.add(cyl(0.022, 0.32, 8), g, M=T)
    mb.add(tube([Vector((-0.16, 0, 0.42)), Vector((-0.14, 0, 0.32)), Vector((0.14, 0, 0.32)), Vector((0.16, 0, 0.42))], 0.02, 6), g, M=T)
    for x, h_ in ((-0.16, 0.42), (0.0, 0.52), (0.16, 0.42)):
        mb.add(cyl(0.02, h_ - 0.3, 8), g, M=T @ Matrix.Translation((x, 0, 0.3)))
        mb.add(cone(0.045, 0.12, 8), g, M=T @ Matrix.Translation((x, 0, h_)))
    mb.add(sphere(0.045, 14, 7), pearl, M=T @ Matrix.Translation((0, -0.02, 0.32)))
    main(rig, mb, k)
    return done(rig, it)


def seaGlassLenses(it):
    k = it['key']; rig = start(k)
    sil = metal('Silver', '#e6ecf6', 0.18)

    def lens(mb, sx):
        mb.add(torus(0.205, 0.022, 32, 6), sil, loc=(sx * EX, -0.03, 0), rot=(R(90), 0, 0))
        mb.add(gem(0.2, 0.035, 0.05, 10, table=0.6), gemm('SeaGlass' + ('L' if sx < 0 else 'R'), '#5fe0c8' if sx < 0 else '#7fb8ff', 0.5),
               loc=(sx * EX, -0.03, 0), rot=(R(90), 0, 0))
    mb = MB()
    I.frames(mb, sil, shape=lens)
    for (x, z) in ((-0.42, 0.17), (0.42, 0.17), (0.0, 0.09)):
        mb.add(gem(0.025, 0.012, 0.03, 6), gemm('Chip', '#3fffd0', 0.7), loc=(x, -0.05, z), rot=(R(-90), 0, 0))
    main(rig, mb, k)
    return done(rig, it)


def krakenPack(it):
    k = it['key']; rig = start(k)
    sk = M('Plastic_Kraken', '#d0365a', rough=0.35, metal=0.15); su = neon('Sucker', '#ffd6e4', 1.4)
    s = std()
    mb = MB().add(lathe([(0.0, -0.18), (0.2, -0.16), (0.24, 0.0), (0.22, 0.14), (0.14, 0.3), (0.0, 0.36)], 24), sk, loc=(0, 0.3, -0.02), rot=(R(-20), 0, 0))
    for sx in (-1, 1):
        mb.add(sphere(0.07, 16, 8), s['white'], loc=(sx * 0.1, 0.5, 0.02), scale=(1, 0.6, 1.15))
        mb.add(sphere(0.04, 12, 6), s['pupil'], loc=(sx * 0.1, 0.54, 0.02), scale=(1.0, 0.8, 1.0))
        mb.add(sphere(0.012, 6, 3), s['shine'], loc=(sx * 0.09, 0.565, 0.045))
    mb.add(gem(0.04, 0.02, 0.05, 6), gemm('Ruby', '#ff2b6a', 0.8), loc=(0, 0.46, 0.22), rot=(R(70), 0, 0))
    main(rig, mb, k)
    for side, sx in (('L', -1), ('R', 1)):
        tn = MB()
        for j in range(2):
            a = R(sx * (35 + 40 * j))
            pts = [Vector((0, 0, 0)), Vector((sx * 0.14, 0.06, -0.08 - 0.04 * j)), Vector((sx * 0.3, 0.1, -0.08 - 0.12 * j)),
                   Vector((sx * 0.42, 0.12, 0.02 - 0.14 * j)), Vector((sx * 0.38, 0.12, 0.12 - 0.14 * j))]
            tn.add(tube(pts, [0.06, 0.05, 0.035, 0.022, 0.01], 8), sk)
            for p in pts[1:4]:
                tn.add(sphere(0.014, 6, 3), su, loc=(p.x, p.y - 0.035, p.z - 0.03))
        sway(rig, k, tn, (sx * 0.12, 0.3, -0.12), f'Tentacles_{side}', axis=(0, 1, 0), amp=10 * sx, k=1, ph=0.25 * (sx > 0))
    return done(rig, it, view=(200, 14))


# ================================================================= week 10: the night sea glows (emissive, gem-cut, haloed)
def lighthouseHat(it):
    k = it['key']; rig = start(k)
    wh = plastic('White', '#f4f7ff', rough=0.3); red = plastic('Red', '#ff4d5a', rough=0.3); rock = plastic('Rock', '#5a6080', rough=0.8)
    mb = MB()
    for j in range(10):
        a = 2 * math.pi * j / 10
        mb.add(sphere(0.09 + 0.02 * (j % 3), 10, 5), rock, loc=(0.3 * math.cos(a), 0.3 * math.sin(a), 0.0))
    mb.add(cyl(0.32, 0.06, 24), rock, loc=(0, 0, -0.04))
    for j in range(4):
        z0 = 0.02 + 0.13 * j
        mb.add(cyl(0.22 - 0.018 * j, 0.13, 24, r2=0.22 - 0.018 * (j + 1)), red if j % 2 == 0 else wh, loc=(0, 0, z0))
    mb.add(cyl(0.2, 0.03, 24), M('Metal_Dark', '#3a3f5a', rough=0.3, metal=0.4), loc=(0, 0, 0.54))
    mb.add(torus(0.18, 0.01, 24, 4), M('Metal_Dark', '#3a3f5a', rough=0.3, metal=0.4), loc=(0, 0, 0.62))
    mb.add(cyl(0.11, 0.14, 16), glass('Lantern', '#fff3c4', 0.5, glow=1.5), loc=(0, 0, 0.57))
    mb.add(sphere(0.06, 14, 7), neon('Lamp', '#ffd23a', 2.6), loc=(0, 0, 0.64))
    mb.add(cone(0.14, 0.12, 16), red, loc=(0, 0, 0.71))
    mb.add(sphere(0.025, 8, 4), gemm('Gold', '#ffd23a', 1.0), loc=(0, 0, 0.84))
    mb.add(torus(0.34, 0.012, 32, 4), neon('Halo', '#fff3c4', 1.8), loc=(0, 0, 0.92))
    main(rig, mb, k)
    beam = MB()
    for sx in (-1, 1):
        beam.add(cyl(0.04, 0.42, 12, r2=0.13, z0=0.06), M('Glass_Beam', '#ffe27a', rough=0.1, alpha=0.4, emit='#ffe27a', emit_str=3.0), rot=(0, R(sx * 90), 0))
    I.spinner(rig, k, beam, (0, 0, 0.64), axis=(0, 0, 1), turns=1, name='Beam')
    return done(rig, it)


def glowfishGoggles(it):
    k = it['key']; rig = start(k)
    gm = metal('Gunmetal', '#4a5070'); ln = glass('Water', '#0a2a6a', 0.65, glow=0.5)

    def lens(mb, sx):
        mb.add(cyl(0.22, 0.1, 24, bevel=0.03, z0=-0.05), gm, loc=(sx * EX, -0.04, 0), rot=(R(90), 0, 0))
        mb.add(cyl(0.18, 0.02, 24, z0=-0.01), ln, loc=(sx * EX, -0.1, 0), rot=(R(90), 0, 0))
        for j, (dx, dz, c, s_) in enumerate(((-0.04, 0.05, '#ff8a3d', 0.75), (0.06, -0.05, '#00e5ff', 0.6))):
            mb.add(slab([(x * sx, z) for x, z in fish_pts(s_)], 0.012), neon('Fish' + str(j), c, 2.2), loc=(sx * EX + dx, -0.115, dz))
        for j in range(6):
            a = 2 * math.pi * j / 6
            mb.add(gem(0.016, 0.008, 0.016, 6), gemm('Stud', '#3fffd0', 0.9), loc=(sx * EX + 0.2 * math.cos(a), -0.1, 0.2 * math.sin(a)), rot=(R(-90), 0, 0))
    mb = MB()
    I.frames(mb, gm, shape=lens, temples=False)
    strap(mb, plastic('Strap', '#1a1530', rough=0.6), r=0.04)
    main(rig, mb, k)
    return done(rig, it)


def jellyWings(it):
    k = it['key']; rig = start(k)
    b1 = glass('Bell', '#ff7bd5', 0.4, glow=1.2); b2 = glass('BellV', '#a45cff', 0.4, glow=1.2)
    rim = neon('Rim', '#ffd6f6', 2.0); tent = neon('Tent', '#ff9ae0', 1.6)
    bellp = [(0.15 * math.cos(R(90 * j / 5)), 0.13 * math.sin(R(90 * j / 5))) for j in range(5)] + [(0.0, 0.13)]

    def build(mb, sx):
        for j, (ang, d, s_) in enumerate(((60, 0.46, 0.9), (30, 0.56, 1.1), (2, 0.48, 0.85))):
            at = Vector((sx * d * math.cos(R(ang)), 0.04 * j, d * math.sin(R(ang))))
            # the bell leans out along the wing; its tentacles trail down and in
            M_ = Matrix.Translation(at) @ Matrix.Rotation(R(-sx * 30), 4, 'Y') @ Matrix.Diagonal((s_, s_, s_, 1))
            mb.add(lathe(bellp, 16, caps=False), b1 if j % 2 == 0 else b2, M=M_)
            mb.add(torus(0.15, 0.012, 16, 3), rim, M=M_)
            for t in range(4):
                a = 2 * math.pi * (t + 0.5) / 4
                x, y = 0.08 * math.cos(a), 0.08 * math.sin(a)
                mb.add(tube([Vector((x, y, 0)), Vector((x * 1.2 + 0.02, y, -0.12)), Vector((x - 0.02, y, -0.24)), Vector((x * 0.8 + 0.02, y, -0.34))],
                            [0.012, 0.01, 0.007, 0.003], 4), tent, M=M_)
        mb.add(tube([Vector((0, 0, 0)), Vector((sx * 0.2, 0.03, 0.18)), Vector((sx * 0.42, 0.04, 0.24))], 0.006, 4), rim)
    I.wings(rig, k, build, pivot=(0.08, 0.1, 0.06), flap=12)
    return done(rig, it)


# ================================================================= week 11: lift-off
def rocketNoseHelm(it):
    k = it['key']; rig = start(k)
    wh = plastic('White', '#f4f7ff', rough=0.22); red = plastic('Red', '#ff4d5a', rough=0.25); band = neon('Lime', 'lime2', 2.0)
    prof = [(0.0, -0.08), (0.35, -0.08), (0.36, 0.04)] + [(0.36 * math.cos(R(90 * t)) ** 0.8, 0.04 + 0.62 * math.sin(R(90 * t))) for t in [j / 10 for j in range(1, 11)]]
    prof[-1] = (0.0, 0.66)
    lo, hi = split_prof(prof, 0.5)
    mb = MB().add(lathe(lo, 32, caps=False), wh)
    mb.add(lathe(hi, 32, caps=False), red)
    mb.add(torus(0.36, 0.022, 36, 6), band, loc=(0, 0, 0.0))
    for j in range(3):
        a = R(-90 + (j - 1) * 50)
        c, s_ = math.cos(a), math.sin(a)
        mb.add(torus(0.05, 0.014, 16, 5), metal('Chrome', '#d9e0ec'), loc=(0.345 * c, 0.345 * s_, 0.16), rot=(R(90), 0, a + R(90)))
        mb.add(cyl(0.045, 0.012, 16), glass('Port', '#00e5ff', 0.4, glow=1.0), loc=(0.34 * c, 0.34 * s_, 0.16), rot=(R(90), 0, a + R(90)))
    for j in range(3):
        a = 2 * math.pi * j / 3 + R(90)
        mb.add(slab([(0.0, 0.0), (0.16, -0.06), (0.16, 0.02), (0.0, 0.18)], 0.03, bevel=0.008), red, loc=(0.34 * math.cos(a), 0.34 * math.sin(a), -0.06), rot=(0, 0, a))
    mb.add(gem(0.05, 0.025, 0.06, 8), gemm('Lime', '#9ee81f', 0.9), loc=(0, -0.35, 0.33), rot=(R(-80), 0, 0))
    main(rig, mb, k)
    tip = MB().add(sphere(0.035, 12, 6), neon('Tip', '#ff2b4b', 2.6))
    I.flicker(rig, k, tip, (0, 0, 0.69), name='Tip', k=2, amp=0.5)
    return done(rig, it)


def missionVisor(it):
    k = it['key']; rig = start(k)
    gm = metal('Gunmetal', '#4a5070')
    band = torus(0.56, 0.15, 48, 4, arc=R(150), a0=R(195))
    mb = MB().add(band, glass('Gold', '#ffb340', 0.55, glow=0.5), loc=(0, 0.47, 0.03), scale=(1, 0.95, 0.95))
    mb.add(torus(0.575, 0.016, 48, 4, arc=R(150), a0=R(195)), metal('Chrome', '#d9e0ec'), loc=(0, 0.47, 0.17), scale=(1, 0.95, 1))
    for j in range(10):
        a = R(230 + 80 * j / 9)
        lit = j < 7
        mb.add(box(0.05, 0.03, 0.03), neon('Count' if lit else 'CountOff', '#c6f000' if lit else '#ff2b4b', 2.2 if lit else 1.0),
               loc=(0.585 * math.cos(a), 0.47 + 0.585 * math.sin(a) * 0.95, -0.13), rot=(0, 0, a + R(90)))
    for sx in (-1, 1):
        mb.add(cyl(0.09, 0.1, 14, bevel=0.02, z0=-0.05), gm, loc=(sx * 0.53, 0.28, 0.02), rot=(0, R(90), R(sx * 20)))
        mb.add(torus(0.07, 0.012, 14, 4), neon('Cyan', 'cyan', 2.0), loc=(sx * 0.585, 0.26, 0.02), rot=(0, R(90), R(sx * 20)))
    mb.add(torus(0.55, 0.035, 32, 5), plastic('Strap', '#1a1530', rough=0.6), loc=(0, 0.47, 0.03), scale=(1, 0.92, 1))
    main(rig, mb, k)
    return done(rig, it)


def boosterRockets(it):
    k = it['key']; rig = start(k)
    wh = plastic('White', '#f4f7ff', rough=0.22); chk = plastic('Check', '#1a1530', rough=0.3); lime = neon('Lime', 'lime2', 2.0)
    mb = MB().add(box(0.42, 0.08, 0.32, bevel=0.03), metal('Dark', '#3a3f5a'), loc=(0, 0.05, 0))
    for sx in (-1, 1):
        x = sx * 0.2
        body, nose = split_prof(hull(0.78, 0.12, n=(6, 10)), 0.56)
        mb.add(lathe(body, 16, caps=False), wh, loc=(x, 0.22, -0.36))
        for g in range(4):
            q = lathe(nose, 16, caps=False)
            bmesh.ops.delete(q, geom=[f for f in q.faces if not (math.pi / 2 * g <= (math.atan2(f.calc_center_median().y, f.calc_center_median().x) % (2 * math.pi)) < math.pi / 2 * (g + 1))], context='FACES')
            mb.add(q, chk if g % 2 else wh, loc=(x, 0.22, -0.36))
        for z in (-0.18, 0.08):
            mb.add(torus(0.122, 0.016, 16, 4), lime, loc=(x, 0.22, z))
        for j in range(3):
            a = 2 * math.pi * j / 3 + (R(90) if sx > 0 else R(-90))
            mb.add(slab([(0.0, 0.0), (0.12, -0.08), (0.12, 0.0), (0.0, 0.12)], 0.02), chk, loc=(x + 0.11 * math.cos(a), 0.22 + 0.11 * math.sin(a), -0.34), rot=(0, 0, a))
        mb.add(cyl(0.07, 0.1, 16, r2=0.1, z0=-0.46), metal('Nozzle', '#525b70'), loc=(x, 0.22, 0.0))
    mb.add(gem(0.05, 0.025, 0.06, 8), gemm('Lime', '#9ee81f', 1.0), loc=(0, 0.0, 0.08), rot=(R(-90), 0, 0))
    main(rig, mb, k)
    fm = MB()
    for sx in (-1, 1):
        I.flame_cones(fm, at=(sx * 0.2, 0, 0), k=1.2)
    I.flicker(rig, k, fm, (0, 0.22, -0.46), amp=0.25)
    return done(rig, it)


# ================================================================= week 12: space
def ringedPlanetHat(it):
    k = it['key']; rig = start(k)
    cols = ['#6a48c4', '#ff8a3d', '#ffb340', '#a45cff', '#ff7bd5']
    mb = MB()
    prof = [(0.36 * math.sin(math.pi * j / 14), 0.2 - 0.36 * math.cos(math.pi * j / 14)) for j in range(15)]
    for b, (i0, i1) in enumerate(((0, 4), (4, 6), (6, 9), (9, 11), (11, 14))):
        mb.add(lathe(prof[i0:i1 + 1], 28, caps=False), M('Plastic_Band' + str(b), cols[b], rough=0.35, emit=cols[b], emit_str=0.25))
    for (a, z, r) in ((0.6, 0.62, 0.04), (3.4, 0.5, 0.03)):
        mb.add(sphere(r, 10, 5), plastic('Moon', '#e8eef8', rough=0.5), loc=(0.48 * math.cos(a), 0.48 * math.sin(a), z))
    main(rig, mb, k)
    ring = MB().add(torus(0.56, 0.06, 40, 4), glass('Ring', '#ffd27a', 0.6, glow=0.8), scale=(1, 1, 0.18))
    ring.add(torus(0.47, 0.012, 40, 4), neon('Ring', '#fff3c4', 2.0))
    ring.add(torus(0.64, 0.01, 40, 4), neon('RingOut', '#ff7bd5', 2.0))
    I.spinner(rig, k, ring, (0, 0, 0.22), axis=(0, 0, 1), turns=1, rot=(R(18), R(-8), 0), name='Ring')
    return done(rig, it, view=(24, 18))


def starMapLenses(it):
    k = it['key']; rig = start(k)
    g = gold(); sky = neon('Night', '#1a1a6a', 1.2); st = neon('Star', '#ffffff', 2.4); ln_ = neon('Line', '#7fe6ff', 1.6)

    def lens(mb, sx):
        mb.add(torus(0.22, 0.03, 32, 8), g, loc=(sx * EX, -0.04, 0), rot=(R(90), 0, 0))
        mb.add(cyl(0.21, 0.02, 32, z0=-0.01), sky, loc=(sx * EX, -0.04, 0), rot=(R(90), 0, 0))
        stars = [(-0.12, 0.08), (-0.04, 0.12), (0.05, 0.06), (0.12, 0.1), (0.06, -0.04), (-0.06, -0.1), (0.1, -0.12)]
        stars = [(sx * x, z) for x, z in stars]
        for x, z in stars:
            mb.add(sphere(0.014, 6, 3), st, loc=(sx * EX + x, -0.058, z))
        for a_, b_ in ((0, 1), (1, 2), (2, 3), (2, 4), (4, 6), (4, 5)):
            mb.add(tube([Vector((sx * EX + stars[a_][0], -0.056, stars[a_][1])), Vector((sx * EX + stars[b_][0], -0.056, stars[b_][1]))], 0.004, 4, caps=None), ln_)
        for j in range(4):
            a = R(45 + 90 * j)
            mb.add(gem(0.02, 0.01, 0.02, 6), gemm('Stud', '#a45cff', 0.9), loc=(sx * EX + 0.22 * math.cos(a), -0.07, 0.22 * math.sin(a)), rot=(R(-90), 0, 0))
    mb = MB()
    I.frames(mb, g, shape=lens)
    main(rig, mb, k)
    return done(rig, it)


def cometCape(it):
    k = it['key']; rig = start(k)
    cape = plastic('Cape', '#241a5a', rough=0.6); lin = plastic('Lining', '#00a8c8', rough=0.6)
    mb = MB().add(I.cape_sheet(), cape)
    mb.add(I.cape_sheet(off=0.015, top=0.3, segs=10, n=7), lin)
    prof, bz, by = sendling.PROF, F['back_z'], F['back_y']

    def at(a, z, off=0.07):
        t = (0.32 - z) / (0.32 + 0.9)
        r = max(prof_r(prof, z + bz - sendling.Z0), 0.32) + off + 0.18 * t * t
        return Vector((r * math.cos(R(a)), r * math.sin(R(a)) - by, z))
    for (a, z) in ((60, 0.1), (95, -0.2), (120, 0.0), (80, -0.5), (110, -0.62), (70, -0.3), (100, 0.18), (130, -0.4)):
        mb.add(sphere(0.022, 8, 4), neon('Star', '#ffffff', 2.4), loc=tuple(at(a, z)))
    hem = [at(a, -0.88, 0.055) for a in range(40, 141, 10)]
    mb.add(tube(hem, 0.022, 6), neon('Tail', '#00e5ff', 2.0))
    mb.add(tube([p + Vector((0, 0, 0.05)) for p in hem[3:]], 0.012, 5), neon('TailCore', '#ffffff', 2.2))
    c = at(140, -0.84, 0.08)
    mb.add(sphere(0.06, 14, 7), neon('Comet', '#e8fbff', 2.6), loc=tuple(c))
    mb.add(sphere(0.1, 14, 7), glass('Glow', '#00e5ff', 0.3, glow=1.2), loc=tuple(c))
    mb.add(torus(0.07, 0.025, 20, 6), gold(), loc=(0, 0.02, 0.28), rot=(R(90), 0, 0))
    mb.add(slab(star_pts(5, 0.06, 0.025), 0.02), neon('Clasp', '#ffd23a', 2.0), loc=(0, -0.02, 0.28))
    main(rig, mb, k)
    return done(rig, it)


# ================================================================= week 13: the Moon (all of it)
def sendysMoonHelmet(it):
    k = it['key']; rig = start(k)
    g = M('Metal_GoldGlow', 'gold', rough=0.2, metal=0.45, emit='gold', emit_str=0.3)
    lime = gemm('Lime', '#9ee81f', 0.9)
    domep = [(0.4 * math.cos(R(11.25 * j)), 0.46 * math.sin(R(11.25 * j))) for j in range(8)] + [(0.0, 0.46)]
    mb = MB().add(lathe(domep, 24, caps=False), glass('Dome', '#d8f4ff', 0.28, glow=0.35), loc=(0, 0, -0.04))
    mb.add(lathe([(0.39, -0.1), (0.42, -0.08), (0.43, 0.02), (0.41, 0.04), (0.38, -0.02)], 24, caps=False), g)
    mb.add(torus(0.425, 0.022, 28, 4), neon('Lime', 'lime2', 2.0), loc=(0, 0, -0.03))
    for j in range(6):
        a = 2 * math.pi * j / 6 + R(-90)
        mb.add(gem(0.035, 0.015, 0.04, 6), lime, loc=(0.44 * math.cos(a), 0.44 * math.sin(a), -0.03), rot=(R(90), 0, a + R(90)))
    # a little Sendy on the brow: lime rocket-egg, eyes, a flame
    sp = hull(0.2, 0.065, n=(6, 8))
    S_ = Matrix.Translation((0, -0.44, 0.0))
    mb.add(lathe(sp, 12), gemm('Sendy', '#9ee81f', 0.5), M=S_)
    for sx in (-1, 1):
        mb.add(sphere(0.022, 10, 5), M('Plastic_EyeWhite', '#ffffff', rough=0.2), M=S_ @ Matrix.Translation((sx * 0.026, -0.05, 0.11)))
        mb.add(sphere(0.012, 8, 4), M('Plastic_Pupil', '#101a06', rough=0.1), M=S_ @ Matrix.Translation((sx * 0.026, -0.068, 0.108)))
    mb.add(cone(0.035, 0.08, 10), neon('Flame', '#ff5a05', 1.8), M=S_ @ Matrix.Rotation(R(180), 4, 'X'))
    mb.add(cyl(0.012, 0.2, 6), g, loc=(0.14, 0.12, 0.38), rot=(0, R(22), 0))
    mb.add(sphere(0.04, 12, 6), neon('Tip', 'lime2', 2.2), loc=(0.18, 0.12, 0.57))
    main(rig, mb, k)
    moon = MB().add(slab(crescent_pts(0.13, n=12), 0.04, bevel=0.008, segs=1), neon('Moon', '#ffd84a', 1.3), loc=(0.5, 0, 0), rot=(0, R(-90), R(90)))
    moon.add(sphere(0.02, 8, 4), neon('Star', '#ffffff', 2.4), loc=(-0.5, 0, 0.06))
    I.spinner(rig, k, moon, (0, 0, 0.24), turns=1, bob=0.03, rot=(R(-12), 0, 0), name='Moon')
    return done(rig, it)


def eclipseVisor(it):
    k = it['key']; rig = start(k)
    sun = neon('Sun', '#ffd23a', 2.4); cor = neon('Corona', '#fff3c4', 2.6); g = gold()
    band = torus(0.56, 0.14, 40, 4, arc=R(150), a0=R(195))
    mb = MB().add(band, glass('Smoke', '#1a1530', 0.7, glow=0.0), loc=(0, 0.47, 0.03), scale=(1, 0.95, 0.95))
    mb.add(torus(0.575, 0.016, 40, 3, arc=R(150), a0=R(195)), g, loc=(0, 0.47, 0.16), scale=(1, 0.95, 1))
    mb.add(torus(0.575, 0.016, 40, 3, arc=R(150), a0=R(195)), g, loc=(0, 0.47, -0.1), scale=(1, 0.95, 1))
    mb.add(cyl(0.16, 0.02, 28), sun, loc=(0, -0.1, 0.03), rot=(R(90), 0, 0))
    mb.add(torus(0.19, 0.014, 28, 4), cor, loc=(0, -0.108, 0.03), rot=(R(90), 0, 0))
    for j in range(12):
        a = 2 * math.pi * j / 12
        L = 0.11 if j % 2 == 0 else 0.07
        mb.add(slab([(0.0, -0.016), (L, 0.0), (0.0, 0.016)], 0.01), cor, loc=(0.2 * math.cos(a), -0.105, 0.03 + 0.2 * math.sin(a)), rot=(0, -a, 0))
    for sx in (-1, 1):
        mb.add(cyl(0.08, 0.08, 16, bevel=0.02, z0=-0.04), metal('Gunmetal', '#4a5070'), loc=(sx * 0.52, 0.26, 0.03), rot=(0, R(90), R(sx * 20)))
        mb.add(gem(0.03, 0.015, 0.035, 6), gemm('Lime', '#9ee81f', 0.9), loc=(sx * 0.585, 0.24, 0.03), rot=(0, R(sx * 90), 0))
    main(rig, mb, k)
    moon = MB().add(cyl(0.155, 0.02, 32), M('Plastic_Void', '#05030e', rough=0.08), rot=(R(90), 0, 0))
    moon.add(torus(0.155, 0.006, 32, 4), neon('Limb', '#ffffff', 2.0), rot=(R(90), 0, 0))
    slide(rig, k, moon, (0.03, -0.125, 0.04), 'Moon', d=(0.045, 0, 0.012), k=1)
    return done(rig, it)


def moonLander(it):
    k = it['key']; rig = start(k)
    foil = M('Metal_Foil', '#ffc04a', rough=0.45, metal=0.45); wh = plastic('White', '#f4f7ff', rough=0.25); dk = metal('Dark', '#3a3f5a')
    B = Matrix.Translation((0, 0.3, -0.12))
    mb = MB().add(cyl(0.22, 0.2, 8, bevel=0.02), foil, M=B)
    mb.add(box(0.3, 0.26, 0.2, bevel=0.04), wh, M=B @ Matrix.Translation((0, 0, 0.3)))
    for sx in (-1, 1):
        mb.add(box(0.07, 0.02, 0.07, bevel=0.015), glass('Window', '#00e5ff', 0.45, glow=1.0), M=B @ Matrix.Translation((sx * 0.07, 0.13, 0.32)))
    for j in range(4):
        a = 2 * math.pi * j / 4 + R(45)
        c, s_ = math.cos(a), math.sin(a)
        pts = [Vector((0.2 * c, 0.2 * s_, 0.1)), Vector((0.3 * c, 0.3 * s_, -0.12)), Vector((0.28 * c, 0.28 * s_, -0.2))]
        mb.add(tube(pts, 0.016, 6), metal('Leg', '#d9e0ec'), M=B)
        mb.add(cyl(0.045, 0.016, 12), metal('Leg', '#d9e0ec'), M=B @ Matrix.Translation((0.28 * c, 0.28 * s_, -0.215)))
    mb.add(cyl(0.012, 0.16, 6), dk, M=B @ Matrix.Translation((0.08, 0.0, 0.4)))
    dish = lathe([(0.0, 0.0), (0.07, 0.015), (0.1, 0.045), (0.09, 0.05), (0.05, 0.02), (0.0, 0.01)], 18)
    mb.add(dish, wh, M=B @ Matrix.Translation((0.08, 0.0, 0.56)) @ Matrix.Rotation(R(40), 4, 'X'))
    mb.add(gem(0.04, 0.02, 0.045, 8), gemm('Lime', '#9ee81f', 1.0), M=B @ Matrix.Translation((-0.08, 0.0, 0.44)))
    mb.add(torus(0.225, 0.014, 24, 4), neon('Lime', 'lime2', 2.0), M=B @ Matrix.Translation((0, 0, 0.2)))
    mb.add(cyl(0.06, 0.06, 12, r2=0.08, z0=-0.06), dk, M=B)
    main(rig, mb, k)
    fm = MB()
    I.flame_cones(fm, at=(0, 0, 0), k=0.9)
    I.flicker(rig, k, fm, (0, 0.3, -0.18))
    return done(rig, it, view=(200, 14))


# ================================================================= the finale crowns: moons for points
def _moon_crown(it, metal_col, gem_cols, points, glow, emit):
    k = it['key']; rig = start(k)
    m = M('Metal_Crown', metal_col, rough=0.2, metal=0.45, emit=metal_col, emit_str=emit)
    pearl = M('Plastic_Pearl', '#fff4f0', rough=0.12, metal=0.2)
    mb = MB().add(lathe([(0.32, -0.02), (0.35, 0.0), (0.36, 0.14), (0.34, 0.15), (0.31, 0.02)], 32, caps=False), m)
    mb.add(torus(0.355, 0.02, 32, 5), m)
    for j in range(points):
        a = 2 * math.pi * j / points + R(-90)
        x, y = 0.35 * math.cos(a), 0.35 * math.sin(a)
        mb.add(slab([(-0.05, 0.0), (0.05, 0.0), (0.0, 0.1)], 0.035, bevel=0.008, segs=1, smooth=True), m, loc=(x, y, 0.12), rot=(0, 0, a + R(90)))
        mb.add(slab(crescent_pts(0.1, n=12), 0.035), m, loc=(x, y, 0.31), rot=(0, R(-90), a + R(90)))
        mb.add(sphere(0.026, 8, 4), pearl, loc=(x * 1.04, y * 1.04, 0.2))
        c = gem_cols[j % len(gem_cols)]
        mb.add(gem(0.042, 0.02, 0.05, 8), gemm('G' + c[1:], c, glow), loc=(x * 1.05, y * 1.05, 0.07), rot=(R(90), 0, a + R(90)))
    main(rig, mb, k)
    return done(rig, it)


def goldMoonCrown(it):
    return _moon_crown(it, 'gold', ['#3fffd0', '#ff2b6a', '#00a8ff'], 5, 1.0, 0.35)


def silverMoonCrown(it):
    return _moon_crown(it, '#dfe6f2', ['#00e5ff', '#9fe0ff'], 5, 0.8, 0.2)


def bronzeMoonCrown(it):
    return _moon_crown(it, 'bronze', ['#ffb340', '#3fd9a0'], 4, 0.6, 0.1)


def kelpLaurelCrown(it):
    k = it['key']; rig = start(k)
    kelp = M('Plastic_Kelp', '#2e9a5a', rough=0.4); kelp2 = M('Plastic_KelpL', '#5fc46a', rough=0.4)
    pearl = M('Plastic_Pearl', '#fff4f0', rough=0.12, metal=0.2, emit='#fff4f0', emit_str=0.15)
    mb = MB().add(torus(0.33, 0.016, 32, 5, arc=R(320), a0=R(-70)), M('Metal_Teal', '#1f9a8f', rough=0.25, metal=0.4))
    for side in (-1, 1):
        for j in range(8):
            a = R(-90 + side * (14 + 19 * j))
            x, y = 0.33 * math.cos(a), 0.33 * math.sin(a)
            for up in (-1, 1):
                # a long wavy kelp blade
                pts = [Vector((x, y, 0.0)), Vector((x * 1.04, y * 1.04, 0.05 * up + 0.04)), Vector((x * 1.02, y * 1.02, 0.1 * up + 0.06)), Vector((x * 1.06, y * 1.06, 0.14 * up + 0.07))]
                if up < 0:
                    pts = [Vector((p.x, p.y, -p.z * 0.5 + 0.0)) for p in pts]
                mb.add(tube(pts, [0.026, 0.03, 0.022, 0.006], 5), kelp if (j + (up > 0)) % 2 else kelp2, scale=(1, 1, 1))
            if j % 3 == 1:
                mb.add(sphere(0.024, 8, 4), pearl, loc=(x * 1.1, y * 1.1, 0.0))
    main(rig, mb, k)
    return done(rig, it)


# ================================================================= trail icons (no model: the client draws particles)
def _sand(mb):
    cols = [M('Plastic_Sand' + str(j), c, rough=0.9) for j, c in enumerate(('#f2c879', '#e6b35f', '#fff0c8'))]
    for j, p in enumerate(I.swoosh(8)):
        r = 0.045 + 0.055 * (j / 7)
        for d, c in (((0, 0), 0), ((0.05, 0.03), 1), ((-0.04, 0.04), 2)):
            mb.add(sphere(r * (1 - 0.3 * abs(d[0]) * 10), 10, 5), cols[c], loc=(p.x + d[0], 0, p.z + d[1]))
    for j in range(3):
        mb.add(slab(star_pts(5, 0.06, 0.025), 0.012), plastic('Star', '#ff9a3d'), loc=(-0.35 + 0.08 * j, -0.05, -0.42 + 0.05 * j), rot=(0, R(25 * j), 0))


def _spray(mb):
    gl = glass('Spray', '#7fd8ff', 0.55, glow=0.5); hi = neon('Glint', '#ffffff', 2.0)
    for j, p in enumerate(I.swoosh(8)):
        r = 0.05 + 0.025 * (j % 3) + 0.01 * j
        x, z = p.x + 0.05 * math.sin(3 * j), p.z + 0.06 * math.cos(2 * j)
        mb.add(sphere(r, 14, 7), gl, loc=(x, 0, z))
        mb.add(cone(r * 0.72, r * 1.7, 12), gl, loc=(x, 0, z + r * 0.55), rot=(0, R(-40), 0))
        mb.add(sphere(r * 0.25, 6, 3), hi, loc=(x - r * 0.35, -r, z + r * 0.3))


def _foam(mb):
    wh = M('Plastic_Foam', '#ffffff', rough=0.5); aq = glass('Foam', '#9fe8ff', 0.5, glow=0.3)
    for j, p in enumerate(I.swoosh(6)):
        k_ = 1.0 + 0.12 * j
        for d in ((0, 0, 0.08), (0.08, 0.04, 0.06), (-0.07, 0.05, 0.055), (0.03, -0.07, 0.05), (-0.03, 0.1, 0.04)):
            mb.add(sphere(d[2] * k_, 12, 6), wh if (j + int(d[0] * 100)) % 2 else aq, loc=(p.x + d[0] * k_, 0, p.z + d[1] * k_))


def _wake(mb):
    teal = M('Glass_Wave', '#1fc8c8', rough=0.1, alpha=0.8, emit='#1fc8c8', emit_str=0.4)
    deep = M('Glass_WaveDeep', '#1a7ad8', rough=0.1, alpha=0.85, emit='#1a7ad8', emit_str=0.3)
    wh = M('Plastic_Foam', '#ffffff', rough=0.5)
    # a breaking wave: a swell that rises from the left, crests and curls over to the right
    pts = []
    for j in range(26):
        t = j / 25
        if t < 0.6:
            u = t / 0.6
            pts.append(Vector((-0.55 + 0.75 * u, 0, -0.35 + 0.65 * u * u)))
        else:
            a = (t - 0.6) / 0.4 * 1.4 * math.pi
            r = 0.2 * (1 - 0.45 * (t - 0.6) / 0.4)
            pts.append(Vector((0.2 + r * math.sin(a), 0, 0.3 - r + r * math.cos(a))))
    mb.add(tube(pts, [0.03 + 0.1 * math.sin(math.pi * min(1.0, j / 18)) for j in range(26)], 12), teal)
    mb.add(tube([Vector((-0.6 + 1.1 * t, 0.06, -0.42 + 0.06 * math.sin(6 * t))) for t in [j / 12 for j in range(13)]], 0.06, 10), deep)
    for j in range(14, 26, 2):
        mb.add(sphere(0.045, 10, 5), wh, loc=(pts[j].x, -0.09, pts[j].z + 0.02))


def _plankton(mb):
    cols = [neon('Plank0', '#3dffb0', 2.2), neon('Plank1', '#00e5ff', 2.2), neon('Plank2', '#c6f000', 2.0)]
    for j in range(26):
        t = j / 25
        x = -0.5 + t + 0.14 * math.sin(9 * j)
        z = -0.42 + 0.8 * t + 0.2 * math.sin(4.1 * j) * (1 - t)
        mb.add(sphere(0.02 + 0.025 * ((j * 7) % 4) / 3, 10, 5), cols[j % 3], loc=(x, 0, z))


def _doubloons(mb):
    coin = M('Metal_Coin', 'gold', rough=0.25, metal=0.45, emit='gold', emit_str=0.3)
    for j, p in enumerate(I.swoosh(6)):
        s_ = 0.07 + 0.012 * j
        mb.add(cyl(s_, 0.025, 20, bevel=0.006), coin, loc=(p.x, 0, p.z), rot=(R(70 - 12 * j), R(20 * j), 0))
        mb.add(slab(star_pts(4, s_ * 0.6, s_ * 0.16), 0.01), neon('Glint', '#ffffff', 2.2), loc=(p.x + 0.07, -0.08, p.z + 0.07))


def _sonar(mb):
    for j, r in enumerate((0.14, 0.26, 0.38, 0.5)):
        mb.add(torus(r, 0.018 - 0.002 * j, 40, 5), neon('Ring' + str(j), '#00e5ff' if j % 2 == 0 else '#7fe6ff', 2.2 - 0.3 * j), rot=(R(70), 0, 0), loc=(0, 0, -0.1))
    mb.add(sphere(0.05, 12, 6), neon('Ping', '#ffffff', 2.6), loc=(0, 0, -0.1))


def _ink(mb):
    cols = [glass('Ink0', '#3a1a6a', 0.75), glass('Ink1', '#6a3fd0', 0.6, glow=0.2), glass('Ink2', '#241a3a', 0.8)]
    for j, p in enumerate(I.swoosh(7)):
        for d in ((0, 0, 0.09), (0.06, 0.05, 0.07), (-0.05, 0.05, 0.06)):
            mb.add(sphere(d[2] * (0.7 + 0.08 * j), 14, 7), cols[(j + int(d[0] * 100)) % 3], loc=(p.x + d[0], 0, p.z + d[1]))
    for j in range(5):
        mb.add(slab(star_pts(4, 0.04, 0.01), 0.01), neon('Glint', '#ffd6f6', 2.2), loc=(-0.4 + 0.2 * j, -0.12, -0.2 + 0.16 * j))


def _seaglass(mb):
    cols = [('#5fe0c8', 'A'), ('#7fb8ff', 'B'), ('#3fd9a0', 'C'), ('#bff5ff', 'D')]
    for j, p in enumerate(I.swoosh(7)):
        c, n = cols[j % 4]
        mb.add(gem(0.06 + 0.012 * j, 0.03, 0.05, 6), gemm('Glass' + n, c, 0.6), loc=(p.x, 0, p.z), rot=(R(30 * j), R(50 * j), R(20 * j)))


def _ripples(mb):
    for j, r in enumerate((0.16, 0.3, 0.44)):
        mb.add(torus(r, 0.022, 44, 5), neon('Ripple' + str(j), '#c8dcff' if j % 2 == 0 else '#8fa8ff', 1.6 - 0.25 * j), rot=(R(72), 0, 0), loc=(0, 0, -0.2))
    mb.add(slab(crescent_pts(0.16), 0.03, bevel=0.008), neon('Moon', '#ffd84a', 1.3), loc=(0.2, 0, 0.3), rot=(0, R(-30), 0))
    for (x, z) in ((-0.3, 0.3), (-0.12, 0.42), (0.44, 0.1)):
        mb.add(slab(star_pts(4, 0.045, 0.012), 0.01), neon('Star', '#ffffff', 2.2), loc=(x, 0, z))


def _smoke(mb):
    sm = M('Plastic_Smoke', '#eef0f6', rough=0.7); sm2 = M('Plastic_Smoke2', '#c9cede', rough=0.7)
    for j, p in enumerate(I.swoosh(6)):
        r = 0.06 + 0.03 * j
        for d in ((0, 0), (r * 0.7, r * 0.4), (-r * 0.6, r * 0.5)):
            mb.add(sphere(r * (0.9 if d[0] else 1.0), 14, 7), sm if j % 2 else sm2, loc=(p.x + d[0], 0, p.z + d[1]))
    I.flame_cones(mb, at=(-0.5, -0.05, -0.5), k=1.0, down=False)
    for j in range(5):
        mb.add(sphere(0.018, 6, 3), neon('Spark', '#ffb340', 2.4), loc=(-0.4 + 0.05 * j, -0.1, -0.3 + 0.06 * j))


def _stardust(mb):
    cols = [('#ff7bd5', 'P'), ('#ffd23a', 'G'), ('#7fe6ff', 'B')]
    for j in range(18):
        t = j / 17
        a = t * 2.4 * math.pi
        r = 0.45 * (1 - 0.6 * t)
        c, n = cols[j % 3]
        s_ = 0.03 + 0.04 * ((j * 5) % 4) / 3
        mb.add(slab(star_pts(4 if j % 2 else 5, s_, s_ * 0.35), 0.012), neon('Dust' + n, c, 2.2), loc=(r * math.cos(a), 0, r * math.sin(a) * 0.8))


def _moonbeam(mb):
    mb.add(cyl(0.05, 0.95, 20, r2=0.26, z0=-0.5), M('Glass_Beam', '#9fd8ff', rough=0.1, alpha=0.45, emit='#9fd8ff', emit_str=1.6), rot=(0, R(-35), 0))
    mb.add(slab(crescent_pts(0.2), 0.04, bevel=0.01), neon('Moon', '#ffd84a', 1.3), loc=(0.3, -0.05, 0.36), rot=(0, R(-20), 0))
    for (x, z, s_) in ((-0.4, 0.3, 0.05), (-0.2, 0.44, 0.035), (0.46, -0.1, 0.04), (0.0, -0.3, 0.03)):
        mb.add(slab(star_pts(4, s_, s_ * 0.3), 0.01), neon('Star', '#ffffff', 2.4), loc=(x, 0, z))


TRAILS = dict(sandPuffs=_sand, seaSpray=_spray, seaFoam=_foam, waveWake=_wake, planktonGlow=_plankton, doubloons=_doubloons,
              sonarRings=_sonar, inkCloud=_ink, seaGlass=_seaglass, moonlitRipples=_ripples, rocketSmoke=_smoke,
              stardust=_stardust, moonbeam=_moonbeam)


def trail_icon(it):
    key = it['key']
    reset()
    rig = Rig('trail_' + key, 'icon')
    mb = MB()
    TRAILS[key](mb)
    mb.obj('trail_' + key + '_Main', rig.root)
    rig.capture()
    cam, fl = stage()
    fl.data.energy = 0
    fr = Framer(rig.root, [posed_box(rig, {}, 0, 0)], margin=1.08)
    fr.on(cam)
    sprite(os.path.join(ICONS, f'{key}.png'), 128, over=4)
    fr.off()
    record('item', key, dict(kind='item', id=key, slot='trail', week=it['week'], idx=it['idx'], name=it['name'], rarity=it['rarity'],
                             season=it['season'], icon=f'img/meta/items/{key}.png', file=None))
    print('BUILT trail icon', key, flush=True)


def build_all(only=()):
    bad = []
    for it in catalog():
        if only and it['key'] not in only:
            continue
        try:
            if it['slot'] == 'trail':
                trail_icon(it)
            else:
                globals()[it['key']](it)
        except (Exception, SystemExit) as e:
            import traceback
            traceback.print_exc()
            print('FAILED', it['key'], e, flush=True)
            bad.append(it['key'])
    if bad:
        raise SystemExit('season 2 items failed: ' + ', '.join(bad))


# ================================================================= contact sheets (into $CHARS_SHEETS; not shipped)
def sheets_all(only=()):
    import sheets as SH
    out_dir = SH.SHEETS
    os.makedirs(out_dir, exist_ok=True)
    cat = catalog()
    icons = []
    for week in range(1, 14):
        icons += [os.path.join(ICONS, f"{it['key']}.png") for it in cat if it['week'] == week and it['idx'] < 4]
    icons += [os.path.join(ICONS, f'{k}.png') for k, _, _, _ in CROWNS]
    SH.tile(icons, 8, os.path.join(out_dir, 'season2-icons.png'))
    worn = []
    looks = [w for w in range(1, 14)] if not only else [int(x[1:]) for x in only if x.startswith('w')]
    for week in looks:
        wk = {it['slot']: it['key'] for it in cat if it['week'] == week and it['slot'] != 'trail' and it['idx'] < 4}
        for yaw, tag in ((28, 'front'), (152, 'back')):
            SH.clear_scene()
            who = SH.Loaded(os.path.join(MODELS, 'sendling.glb'), 'Sendling')
            for slot, key in wk.items():
                SH.wear(who, key, slot)
            p = os.path.join(CARDS, 'season2-worn', f'w{week:02d}-{tag}.png')
            card(who, p, yaw=yaw, span=2.6, label=f'week {week}')
            worn.append(p)
    if not only:
        for key, name, _, _ in CROWNS:
            SH.clear_scene()
            who = SH.Loaded(os.path.join(MODELS, 'sendling.glb'), 'Sendling')
            SH.wear(who, key, 'head')
            p = os.path.join(CARDS, 'season2-worn', f'{key}.png')
            card(who, p, yaw=28, span=2.6, label=name)
            worn.append(p)
    SH.tile(worn, 8, os.path.join(out_dir, 'season2-worn.png'))
    print('SHEETS', out_dir, flush=True)
