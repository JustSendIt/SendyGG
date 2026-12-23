# Season 1 "Neon Dawn" items (UNIVERSE.md §5): a model for every head, face and back item of weeks 1-13 and
# the four finale crowns, and a 128 px icon for every item including the trails (the client draws trails as
# particles, so they get an icon scene here and no model).
#
# Fit: every item is made for the Sendling's attachment empties (sendling.FIT) and its origin is the empty:
#   head  the brim line where the Sendling's head is 0.30 wide (its tip rises 0.22 above it);
#   face  in front of the eyes, which sit at x = ±0.245 with a radius of 0.23;
#   back  on the back surface (radius 0.51), the item reaching backward (+Y in Blender, -Z in glTF).
# An NPC's empties carry a uniform scale, so the same model sits on a bigger or smaller head.
#
# Richness rises with the week: weeks 1-3 are paper, cardboard and plain plastic; 4-6 add neon and plated
# metal; 7-9 are metal, hologram and gems; 10-12 glow, are gem-cut and haloed; 13 is all of it.
from toykit import *
import sendling

F = sendling.FIT
EX, ER = F['eye_dx'], F['eye_r']
EZR = ER * 1.12
HEAD_TOP = 0.22

SEASON = [
    # week: head, face, back, trail (UNIVERSE.md §5)
    (1, 'Paper Party Hat', 'Pixel Shades', 'Cardboard Rocket Pack', 'Chalk Dust'),
    (2, 'Propeller Cap', 'Nerd Goggles', 'Paper Wings', 'Bubbles'),
    (3, 'Gm Mug Hat', 'Monocle', 'Floppy Disk Shield', 'Confetti'),
    (4, 'Neon Headphones', 'VR Visor', 'Skate Deck', 'Music Notes'),
    (5, 'Neon Viking Helm', 'Laser Eyes', 'Jet Pack', 'Sparks'),
    (6, 'WAGMI Wizard Hat', 'Star Glasses', 'HODL Cape', 'Rainbow'),
    (7, 'Cyber Kabuto', 'Cyber Visor', 'Mecha Wings', 'Glitch'),
    (8, 'Astro Helmet', 'Moon Lens', 'Satellite Pack', 'Comet'),
    (9, 'Diamond Tiara', 'Hologram Mask', 'Dragon Wings', 'Code Rain'),
    (10, 'Phoenix Crest', 'Plasma Goggles', 'Neon Angel Wings', 'Flame'),
    (11, 'Lightning Crown', 'Galaxy Eyes', 'Black Hole Pack', 'Starfield'),
    (12, 'Golden Laurel', 'Prism Lens', 'Diamond Wings', 'Aurora'),
    (13, "Sendy's Halo Crown", 'Infinity Visor', 'Rocket Throne', 'Supernova'),
]
# key, name, best rank, slot index in week 13 (UNIVERSE §3: a higher index is the better crown)
CROWNS = [('goldCrown', 'Gold Crown', 1, 255), ('silverCrown', 'Silver Crown', 2, 254), ('bronzeCrown', 'Bronze Crown', 4, 253), ('laurelCrown', 'Laurel Crown', 11, 252)]
SLOTS = ['head', 'face', 'back', 'trail']
ATTACH = {'head': 'Attach_Head', 'face': 'Attach_Face', 'back': 'Attach_Back'}
RARITY = {1: 'common', 2: 'common', 3: 'common', 4: 'uncommon', 5: 'uncommon', 6: 'uncommon', 7: 'rare', 8: 'rare', 9: 'rare',
          10: 'epic', 11: 'epic', 12: 'epic', 13: 'legendary'}


def key_of(name):
    """Lower-camel item key (UNIVERSE §5): 'Paper Party Hat' → paperPartyHat, "Sendy's Halo Crown" → sendysHaloCrown."""
    w = name.replace("'", '').split()
    return w[0].lower() + ''.join(x[:1].upper() + x[1:].lower() for x in w[1:])


def catalog():
    out = []
    for week, *names in SEASON:
        for idx, name in enumerate(names):
            out.append(dict(key=key_of(name), name=name, week=week, idx=idx, slot=SLOTS[idx], rarity=RARITY[week]))
    for key, name, rank, idx in CROWNS:
        out.append(dict(key=key, name=name, week=13, idx=idx, slot='head', rarity='legendary', rank=rank))
    return out


# ---------------------------------------------------------------- materials by finish
def paper(name, col):
    return M('Paper_' + name, col, rough=0.85)


def card_():
    return M('Card_Kraft', '#c8955a', rough=0.9)


def plastic(name, col, rough=0.35):
    return M('Plastic_' + name, col, rough=rough)


def metal(name, col, rough=0.26):
    return M('Metal_' + name, col, rough=rough, metal=0.4)


def gold():
    return M('Metal_Gold', 'gold', rough=0.22, metal=0.45)


def gemm(name, col, glow=0.5):
    return M('Gem_' + name, col, rough=0.06, emit=col, emit_str=glow)


def glass(name, col, alpha=0.4, glow=0.0):
    return M('Glass_' + name, col, rough=0.05, alpha=alpha, emit=col if glow else None, emit_str=glow or 1.0)


# ---------------------------------------------------------------- shared shapes
def frames(mb, ring, lens=None, r=0.21, t=0.025, y=-0.03, temples=True, shape=None, bridge=True, temple_mat=None):
    """A pair of glasses centred on the eyes: rings (or shape(mb, sx) for odd lenses), a bridge, temples."""
    for sx in (-1, 1):
        if shape:
            shape(mb, sx)
        else:
            mb.add(torus(r, t, 32, 8), ring, loc=(sx * EX, y, 0), rot=(R(90), 0, 0))
            if lens:
                mb.add(cyl(r, 0.012, 32, z0=-0.006), lens, loc=(sx * EX, y, 0), rot=(R(90), 0, 0))
        if temples:
            mb.add(tube([Vector((sx * (EX + r * 0.95), y + 0.01, 0.02)), Vector((sx * 0.52, y + 0.2, 0.04)), Vector((sx * 0.55, y + 0.45, 0.02)),
                         Vector((sx * 0.5, y + 0.62, -0.04))], 0.016, 6), temple_mat or ring)
    if bridge:
        mb.add(tube([Vector((-EX + r * 0.85, y, 0.04)), Vector((0, y - 0.02, 0.08)), Vector((EX - r * 0.85, y, 0.04))], 0.02, 6), ring)


def wings(rig, key, build, pivot=(0.1, 0.06, 0.06), flap=12, spread=0):
    """Two wing nodes (<key>_Wing_L / _R) hinged at the back; build(mb, sx) draws the right (+X) wing for sx=1."""
    for side, sx in (('L', -1), ('R', 1)):
        mb = MB()
        build(mb, sx)
        w = mb.obj(f'{key}_Wing_{side}', rig.root, (sx * pivot[0], pivot[1], pivot[2]), rot=(0, 0, R(-sx * spread)))
        rig.add(f'Wing_{side}', w)

    def flap_(rig_, p, g):
        u = p.get('_u', 0.0)
        for side, sx in (('L', -1), ('R', 1)):
            l, q, s = rig_.base[f'Wing_{side}']
            rig_.n[f'Wing_{side}'].rotation_quaternion = Quaternion((0, 0, 1), R(sx * flap * (0.5 + 0.5 * wave(u)))) @ Quaternion((0, 1, 0), R(-sx * flap * 0.4 * wave(u))) @ q
    rig.hooks.append(flap_)
    rig.extra['idle'] = 2.0


def spinner(rig, key, ob_mb, loc, axis=(0, 0, 1), turns=1, bob=0.0, name='Spin', rot=(0, 0, 0)):
    ob = ob_mb.obj(f'{key}_{name}', rig.root, loc, rot)
    rig.add(name, ob)

    def spin(rig_, p, g):
        u = p.get('_u', 0.0)
        l, q, s = rig_.base[name]
        rig_.n[name].rotation_quaternion = q @ Quaternion(axis, 2 * math.pi * turns * u)
        rig_.n[name].location = l + Vector((0, 0, bob * wave(u)))
    rig.hooks.append(spin)
    rig.extra.setdefault('idle', 2.0)
    return ob


def flicker(rig, key, mb, loc, rot=(0, 0, 0), name='Flame', k=6, amp=0.2):
    ob = mb.obj(f'{key}_{name}', rig.root, loc, rot)
    rig.add(name, ob)

    def f(rig_, p, g):
        u = p.get('_u', 0.0)
        l, q, s = rig_.base[name]
        a = 1 + amp * wave(u, k) * 0.7 + amp * 0.3 * wave(u, k + 3, 0.2)
        rig_.n[name].scale = (s[0] * (1 + 0.3 * amp * wave(u, k + 1)), s[1] * (1 + 0.3 * amp * wave(u, k + 1)), s[2] * a)
    rig.hooks.append(f)
    rig.extra.setdefault('idle', 1.0)
    return ob


def flame_cones(mb, at=(0, 0, 0), k=1.0, down=True, outer=None, core=None):
    outer = outer or neon('Flame', '#ff5a05', 1.6)
    core = core or neon('FlameCore', '#ffb300', 2.0)
    s_ = -1 if down else 1
    mb.add(cone(0.09 * k, 0.32 * k, 14), outer, loc=at, rot=(R(180) if down else 0, 0, 0))
    mb.add(cone(0.05 * k, 0.18 * k, 12), core, loc=(at[0], at[1], at[2] + s_ * 0.0), rot=(R(180) if down else 0, 0, 0))


def cape_sheet(a0=35, a1=145, top=0.32, bottom=-0.9, flare=0.18, off=0.04, segs=14, n=10):
    """A sheet that hangs off the Sendling's back: its back hull from top to bottom (relative to the attach
    point), offset outward, flaring at the hem."""
    prof = sendling.PROF
    bz, by = F['back_z'], F['back_y']
    rows = []
    for i in range(n + 1):
        t = i / n
        z = top + (bottom - top) * t
        zb = z + bz - sendling.Z0
        r = max(prof_r(prof, zb), 0.32) + off + flare * t * t
        rows.append((z, r))
    bm = bmesh.new()
    grid = []
    for z, r in rows:
        grid.append([bm.verts.new((r * math.cos(R(a)), r * math.sin(R(a)) - by, z)) for a in [a0 + (a1 - a0) * k / segs for k in range(segs + 1)]])
    for A, B in zip(grid, grid[1:]):
        for k in range(segs):
            f = bm.faces.new((A[k], A[k + 1], B[k + 1], B[k]))
            f.smooth = True
    # thickness: a solidified sheet
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    geom = bmesh.ops.solidify(bm, geom=bm.faces[:], thickness=0.025)
    for f in bm.faces:
        f.smooth = True
    return bm


def start(key):
    reset()
    return Rig(key, 'item')


def main(rig, mb, key):
    ob = mb.obj(f'{key}_Main', rig.root)
    return ob


ICON_VIEW = {'head': (24, 14), 'face': (16, 4), 'back': (200, 10), 'trail': (0, 0)}


def done(rig, it, view=None):
    key = it['key']
    rig.capture()
    if rig.hooks:
        clip(rig, 'Idle', rig.extra.get('idle', 2.0), lambda u: {})
    budget = 2500
    slot = it['slot']
    rec = finish(rig, f'item-{key}.glb', 'item', key, budget,
                 dict(slot=slot, attach=ATTACH[slot], week=it['week'], idx=it['idx'], name=it['name'], rarity=it['rarity'],
                      **({'rank': it['rank']} if 'rank' in it else {})))
    rec['icon'] = icon(rig, key, view or ICON_VIEW[slot])
    record('item', key, rec)
    return rig


def icon(rig, key, view):
    yaw, pitch = view
    cam, fl = stage()
    fl.data.energy = 0
    box_ = posed_box(rig, {}, yaw, pitch)
    fr = Framer(rig.root, [box_], margin=1.1, yaw=yaw, pitch=pitch)
    fr.on(cam)
    path = os.path.join(ICONS, f'{key}.png')
    sprite(path, 128, over=4)
    fr.off()
    return f'img/meta/items/{key}.png'


# ================================================================= week 1: paper and cardboard
def paperPartyHat(it):
    k = it['key']; rig = start(k)
    cols = [paper('Pink', '#ff9ad5'), paper('Sky', '#8fd8ff'), paper('Lemon', '#ffe27a')]
    mb = MB()
    H, Rb = 0.56, 0.27
    for i in range(3):
        z0, z1 = H * i / 3, H * (i + 1) / 3
        r0, r1 = Rb * (1 - z0 / H), Rb * (1 - z1 / H)
        mb.add(lathe([(r0, z0), (r1, z1)] if i < 2 else [(r0, z0), (0.0, z1)], 12, smooth=False, caps=False), cols[i])
    for j in range(16):
        a = 2 * math.pi * j / 16
        mb.add(cone(0.03, 0.06, 4), cols[j % 2], loc=(Rb * math.cos(a), Rb * math.sin(a), -0.02), rot=(R(180), 0, 0), smooth=False)
    pom = M('Paper_White', '#fffaf0', rough=0.9)
    for (x, y, z) in ((0, 0, 0), (0.035, 0.0, 0.02), (-0.03, 0.02, 0.02), (0.0, -0.03, 0.03), (0.0, 0.0, 0.05)):
        mb.add(sphere(0.045, 10, 5), pom, loc=(x, y, H + z))
    main(rig, mb, k).rotation_euler = (0, R(8), 0)
    return done(rig, it)


def pixelShades(it):
    k = it['key']; rig = start(k)
    blk = plastic('Black', '#14101e', rough=0.25); hi = plastic('Shine', '#ffffff', rough=0.3)
    mb = MB()
    p = 0.085
    rows = [(-3, 3), (-3, 3), (-3, 3), (-2, 2)]           # pixel rows of one lens, top to bottom (x from..to)
    for sx in (-1, 1):
        for ri, (a, b) in enumerate(rows):
            for c in range(a, b):
                mb.add(box(p * 0.98, 0.06, p * 0.98), blk, loc=(sx * EX + (c + 0.5) * p, -0.03, p - ri * p), smooth=False)
        mb.add(box(p * 0.9, 0.02, p * 0.9), hi, loc=(sx * EX - 1.5 * p, -0.065, p), smooth=False)
        mb.add(box(p * 0.9, 0.02, p * 0.9), hi, loc=(sx * EX - 0.5 * p, -0.065, 0.0), smooth=False)
    for c in range(-6, 6):
        mb.add(box(p * 0.98, 0.06, p * 0.98), blk, loc=((c + 0.5) * p, -0.03, 2 * p), smooth=False)
    for sx in (-1, 1):
        mb.add(box(0.05, 0.5, 0.05), blk, loc=(sx * (EX + 3 * p + 0.02), 0.22, 2 * p), smooth=False)
    main(rig, mb, k)
    return done(rig, it, view=(8, 6))


def cardboardRocketPack(it):
    k = it['key']; rig = start(k)
    kr = card_(); tape = M('Plastic_Tape', '#b9bcc8', rough=0.6); red = paper('Red', '#ff5d5d')
    mb = MB().add(box(0.44, 0.06, 0.5, bevel=0.01, segs=1), kr, loc=(0, 0.04, 0))
    for sx in (-1, 1):
        x = sx * 0.13
        mb.add(cyl(0.11, 0.5, 16), kr, loc=(x, 0.18, -0.25))
        mb.add(cone(0.115, 0.2, 16), red, loc=(x, 0.18, 0.25), smooth=False)
        for z in (-0.12, 0.12):
            mb.add(cyl(0.115, 0.04, 16), tape, loc=(x, 0.18, z))
        for j, (dx, hh, c) in enumerate(((0, 0.2, '#ff8a3d'), (-0.04, 0.13, '#ffe27a'), (0.04, 0.14, '#ffe27a'))):
            mb.add(slab([(-0.04, 0.0), (0.04, 0.0), (0.0, -hh)], 0.012), paper('Flame' + str(j), c), loc=(x + dx, 0.18, -0.25), smooth=False)
    main(rig, mb, k)
    return done(rig, it)


# ================================================================= week 2: paper and plastic
def propellerCap(it):
    k = it['key']; rig = start(k)
    a, b = plastic('Red', '#ff4d5a'), plastic('Blue', '#3d6fc4')
    mb = MB()
    cap = [(0.33, -0.1), (0.33, -0.02), (0.31, 0.08), (0.26, 0.17), (0.17, 0.24), (0.0, 0.27)]
    for g in range(6):
        bm_ = lathe(cap, 24, caps=False)
        keep = [f for f in bm_.faces if not (2 * math.pi * g / 6 <= (math.atan2(f.calc_center_median().y, f.calc_center_median().x) % (2 * math.pi)) < 2 * math.pi * (g + 1) / 6)]
        bmesh.ops.delete(bm_, geom=keep, context='FACES')
        mb.add(bm_, a if g % 2 else b)
    mb.add(slab([(0.3 * math.cos(t), 0.3 * math.sin(t) * 0.75) for t in [R(180 + 180 * j / 12) for j in range(13)]], 0.02, bevel=0.008), plastic('Yellow', '#ffd23a'),
           loc=(0, -0.26, -0.08), rot=(R(90 - 12), 0, 0))
    mb.add(cyl(0.02, 0.1, 8), plastic('Yellow', '#ffd23a'), loc=(0, 0, 0.26))
    main(rig, mb, k)
    pr = MB().add(sphere(0.035, 10, 5), plastic('Yellow', '#ffd23a'))
    for sx in (-1, 1):
        pr.add(sphere(1, 12, 6), plastic('Green', '#3ddc97'), loc=(sx * 0.14, 0, 0), rot=(R(sx * 15), 0, 0), scale=(0.14, 0.04, 0.012))
    spinner(rig, k, pr, (0, 0, 0.37), turns=3)
    return done(rig, it)


def nerdGoggles(it):
    k = it['key']; rig = start(k)
    fr_ = plastic('Frame', '#4a2c1a', rough=0.3); tape = M('Plastic_Tape', '#ffffff', rough=0.7)
    mb = MB()
    frames(mb, fr_, glass('Lens', '#d8f4ff', 0.3), r=0.2, t=0.04)
    mb.add(box(0.1, 0.06, 0.09, bevel=0.015), tape, loc=(0, -0.05, 0.06))
    main(rig, mb, k)
    return done(rig, it)


def paperWings(it):
    k = it['key']; rig = start(k)
    w1, w2 = paper('White', '#fffaf0'), paper('Blush', '#ffe0ef')

    def build(mb, sx):
        pts = [(0.0, 0.0), (0.55, 0.32), (0.42, 0.06), (0.6, -0.1), (0.3, -0.12), (0.4, -0.32), (0.08, -0.14)]
        for j in range(len(pts) - 2):
            tri = [pts[0], pts[j + 1], pts[j + 2]]
            mb.add(slab([(sx * x, z) for x, z in tri], 0.012), w1 if j % 2 == 0 else w2,
                   M=Matrix.Rotation(R(-sx * (14 + 6 * (j % 2))), 4, 'Z'), smooth=False)
    wings(rig, k, build, pivot=(0.06, 0.08, 0.06), flap=10)
    return done(rig, it)


# ================================================================= week 3: plastic and ceramic, a first gold
def gmMugHat(it):
    k = it['key']; rig = start(k)
    cer = plastic('Ceramic', '#fff8ef', rough=0.2)
    mb = MB().add(lathe([(0.0, 0.0), (0.2, 0.0), (0.22, 0.02), (0.235, 0.3), (0.2, 0.3), (0.19, 0.27), (0.0, 0.27)], 28), cer, loc=(0, 0, 0.05))
    mb.add(cyl(0.193, 0.01, 28), plastic('Coffee', '#5a3218', rough=0.15), loc=(0, 0, 0.31))
    mb.add(torus(0.235, 0.022, 28, 6), plastic('Lime', 'lime2'), loc=(0, 0, 0.12))
    mb.add(torus(0.09, 0.03, 16, 8), cer, loc=(0.25, 0, 0.21), rot=(R(90), 0, 0))
    sun = plastic('Sun', '#ffb340')
    fy = -0.24
    mb.add(cyl(0.05, 0.015, 16), sun, loc=(0, fy, 0.22), rot=(R(90), 0, 0))
    for j in range(8):
        a = 2 * math.pi * j / 8
        mb.add(box(0.018, 0.012, 0.04), sun, loc=(0.08 * math.cos(a), fy, 0.22 + 0.08 * math.sin(a)), rot=(0, -a + R(90), 0))
    st = M('Glass_Steam', '#ffffff', rough=0.6, alpha=0.55)
    for j, x in enumerate((-0.07, 0.03, 0.1)):
        mb.add(tube([Vector((x + 0.035 * math.sin(7 * t + 2 * j), 0, 0.33 + 0.2 * t)) for t in [i / 8 for i in range(9)]],
                    [0.012, 0.016, 0.017, 0.016, 0.014, 0.012, 0.009, 0.006, 0.003], 6), st)
    main(rig, mb, k)
    return done(rig, it)


def monocle(it):
    k = it['key']; rig = start(k)
    g = M('Plastic_Gold', 'gold', rough=0.3)
    mb = MB().add(torus(0.22, 0.026, 32, 8), g, loc=(EX, -0.03, 0), rot=(R(90), 0, 0))
    mb.add(cyl(0.21, 0.01, 32, z0=-0.005), glass('Lens', '#d8f4ff', 0.28), loc=(EX, -0.03, 0), rot=(R(90), 0, 0))
    pts = [Vector((EX + 0.18, -0.03, -0.12)), Vector((EX + 0.28, -0.0, -0.3)), Vector((EX + 0.3, 0.1, -0.45)), Vector((EX + 0.26, 0.2, -0.5))]
    for j in range(10):
        t = j / 9
        p = pts[0].lerp(pts[1], min(1, t * 3)) if t < 0.34 else (pts[1].lerp(pts[2], (t - 0.34) * 3) if t < 0.67 else pts[2].lerp(pts[3], (t - 0.67) * 3))
        mb.add(torus(0.018, 0.006, 8, 4), g, loc=tuple(p), rot=(R(90 * (j % 2)), 0, R(30)))
    main(rig, mb, k)
    return done(rig, it)


def floppyDiskShield(it):
    k = it['key']; rig = start(k)
    blue = plastic('Blue', '#3d6fc4', rough=0.3); sil = M('Plastic_Silver', '#cfd6e2', rough=0.25)
    lab = paper('Label', '#fff8e6')
    s = 0.58
    sq = [(-s / 2, -s / 2), (s / 2, -s / 2), (s / 2, s / 2 - 0.05), (s / 2 - 0.05, s / 2), (-s / 2, s / 2)]
    D = Matrix.Translation((0, 0.08, -0.04)) @ Matrix.Rotation(R(8), 4, 'Y')
    mb = MB().add(slab(sq, 0.05, bevel=0.012), blue, M=D)
    mb.add(box(0.26, 0.06, 0.16), sil, M=D @ Matrix.Translation((0.02, 0.0, 0.2)))
    mb.add(box(0.06, 0.07, 0.1), blue, M=D @ Matrix.Translation((0.07, 0.0, 0.21)))
    mb.add(box(0.42, 0.06, 0.24), lab, M=D @ Matrix.Translation((0, 0.003, -0.13)))
    for j in range(3):
        mb.add(box(0.34, 0.065, 0.012), plastic('Ink', '#1f1238'), M=D @ Matrix.Translation((0, 0.004, -0.07 - 0.06 * j)))
    mb.add(cyl(0.05, 0.065, 16, z0=-0.0325), sil, M=D @ Matrix.Rotation(R(90), 4, 'X'))
    main(rig, mb, k)
    return done(rig, it)


# ================================================================= week 4: the first neon
def neonHeadphones(it):
    k = it['key']; rig = start(k)
    blk = plastic('Black', '#1a1530', rough=0.3); pad = plastic('Pad', '#3a2f5c', rough=0.6)
    mb = MB()
    pts = [Vector((0.52 * math.sin(t), 0.0, -0.36 + 0.62 * math.cos(t))) for t in [R(-90 + 180 * j / 20) for j in range(21)]]
    mb.add(tube(pts, 0.035, 10, caps='flat'), blk)
    mb.add(tube([p + Vector((0, 0, 0.03)) for p in pts[4:17]], 0.014, 6), neon('Cyan', 'cyan'))
    for sx in (-1, 1):
        x = sx * 0.53
        mb.add(cyl(0.16, 0.12, 20, bevel=0.03, z0=-0.06), blk, loc=(x, 0, -0.36), rot=(0, R(90), 0))
        mb.add(torus(0.14, 0.022, 20, 5), neon('Magenta', 'magenta'), loc=(x + sx * 0.065, 0, -0.36), rot=(0, R(90), 0))
        mb.add(cyl(0.15, 0.05, 20, bevel=0.02, z0=-0.025), pad, loc=(x - sx * 0.07, 0, -0.36), rot=(0, R(90), 0))
    main(rig, mb, k)
    return done(rig, it)


def vrVisor(it):
    k = it['key']; rig = start(k)
    wh = plastic('White', '#f4f7ff', rough=0.25)
    mb = MB().add(box(0.84, 0.26, 0.52, bevel=0.09, segs=3), wh, loc=(0, -0.08, 0.0))
    mb.add(box(0.74, 0.03, 0.36, bevel=0.04), plastic('Glass', '#1a1530', rough=0.1), loc=(0, -0.215, 0.0))
    mb.add(box(0.64, 0.035, 0.06, bevel=0.015), neon('Magenta', 'magenta', 2.0), loc=(0, -0.23, 0.04))
    mb.add(box(0.44, 0.035, 0.03, bevel=0.01), neon('Cyan', 'cyan', 2.0), loc=(0, -0.23, -0.06))
    mb.add(torus(0.55, 0.035, 40, 6), plastic('Strap', '#3a2f5c', rough=0.6), loc=(0, 0.47, 0.02), scale=(1, 0.92, 1))
    main(rig, mb, k)
    return done(rig, it)


def skateDeck(it):
    k = it['key']; rig = start(k)
    deck = plastic('Deck', '#1a1530', rough=0.6)
    L, W = 0.42, 0.14
    # the deck stands on the back, nose up: an oval with kicked-up tails, its graphic facing out
    outline = [(W * math.cos(t), math.copysign(L - W, math.sin(t)) + W * math.sin(t)) for t in [2 * math.pi * j / 32 for j in range(32)]]
    bm_ = slab(outline, 0.035, bevel=0.012)
    warp(bm_, lambda v: v + Vector((0, 0.07 * smoothstep(L - W - 0.04, L, abs(v.z)), 0)))
    D = Matrix.Translation((0, 0.08, -0.04)) @ Matrix.Rotation(R(14), 4, 'Y')
    mb = MB().add(bm_, deck, M=D)
    for j, c in enumerate(('#ff8a3d', '#ff2bd6', '#a45cff')):
        mb.add(box(0.2, 0.01, 0.045), plastic('Stripe' + str(j), c, 0.4), M=D @ Matrix.Translation((0, 0.022, 0.1 - 0.09 * j)))
    mb.add(cyl(0.07, 0.01, 20, z0=-0.005), plastic('Sun', '#ffb340', 0.4), M=D @ Matrix.Translation((0, 0.024, 0.2)) @ Matrix.Rotation(R(90), 4, 'X'))
    for sz in (-1, 1):
        mb.add(box(0.2, 0.05, 0.05, bevel=0.012), metal('Truck', '#b9c2d6'), M=D @ Matrix.Translation((0, 0.05, sz * 0.25)))
        for sx in (-1, 1):
            c = ('Cyan', 'cyan') if sz > 0 else ('Magenta', 'magenta')
            mb.add(cyl(0.045, 0.045, 16, z0=-0.0225, bevel=0.012), neon(*c), M=D @ Matrix.Translation((sx * 0.11, 0.09, sz * 0.25)) @ Matrix.Rotation(R(90), 4, 'Y'))
    main(rig, mb, k)
    return done(rig, it)


# ================================================================= week 5: plated metal, neon
def neonVikingHelm(it):
    k = it['key']; rig = start(k)
    st = metal('Steel', '#b9c2d6'); br = gold()
    mb = MB().add(lathe([(0.0, -0.17), (0.43, -0.17), (0.42, -0.05), (0.38, 0.1), (0.28, 0.22), (0.14, 0.3), (0.0, 0.32)], 32), st)
    mb.add(torus(0.43, 0.035, 36, 8), br, loc=(0, 0, -0.15))
    for j in range(12):
        a = 2 * math.pi * j / 12
        mb.add(sphere(0.022, 8, 4), br, loc=(0.46 * math.cos(a), 0.46 * math.sin(a), -0.15))
    mb.add(box(0.06, 0.04, 0.3, bevel=0.015), st, loc=(0, -0.43, -0.22))
    mb.add(tube([Vector((0, -0.16 + 0.15 * t, 0.3 * math.sin(math.pi * t) + 0.14 - 0.0 * t)) for t in [j / 8 for j in range(9)]], 0.03, 8), br)
    for sx in (-1, 1):
        pts = [Vector((sx * (0.36 + 0.2 * t + 0.05 * t * t), -0.02, -0.02 + 0.08 * t + 0.32 * t * t)) for t in [j / 9 for j in range(10)]]
        mb.add(tube(pts, [0.075 - 0.007 * j for j in range(10)], 12), neon('Cyan', 'cyan', 1.8))
    main(rig, mb, k)
    return done(rig, it)


def laserEyes(it):
    k = it['key']; rig = start(k)
    las = neon('Laser', '#ff2b6a', 2.6); core = neon('LaserCore', '#ffd6e4', 2.6)
    mb = MB()
    for sx in (-1, 1):
        mb.add(torus(0.12, 0.02, 24, 6), las, loc=(sx * EX, -0.03, 0), rot=(R(90), 0, 0))
        mb.add(cyl(0.06, 0.95, 14, r2=0.03, z0=0.0), las, loc=(sx * EX, -0.03, 0), rot=(R(90), 0, 0))
        mb.add(cyl(0.025, 0.95, 10, r2=0.012, z0=0.0), core, loc=(sx * EX, -0.04, 0), rot=(R(90), 0, 0))
        mb.add(sphere(0.08, 14, 7), core, loc=(sx * EX, -0.04, 0), scale=(1, 0.4, 1))
    main(rig, mb, k)
    return done(rig, it, view=(35, 10))


def jetPack(it):
    k = it['key']; rig = start(k)
    st = metal('Chrome', '#d9e0ec'); dk = metal('Dark', '#3a3f5a')
    mb = MB().add(box(0.36, 0.08, 0.36, bevel=0.03), dk, loc=(0, 0.05, 0))
    for sx in (-1, 1):
        x = sx * 0.15
        mb.add(cyl(0.12, 0.5, 20, bevel=0.06, z0=-0.28), st, loc=(x, 0.2, 0))
        mb.add(torus(0.123, 0.02, 20, 6), neon('Lime', 'lime2'), loc=(x, 0.2, 0.06))
        mb.add(cyl(0.07, 0.1, 16, r2=0.1, z0=-0.38), dk, loc=(x, 0.2, 0))
    main(rig, mb, k)
    fm = MB()
    for sx in (-1, 1):
        flame_cones(fm, at=(sx * 0.15, 0, 0), k=0.95)
    flicker(rig, k, fm, (0, 0.2, -0.38))
    return done(rig, it)


# ================================================================= week 6
def wagmiWizardHat(it):
    k = it['key']; rig = start(k)
    robe = plastic('Violet', '#5a3fd0', rough=0.5); g = gold()
    cone_bm = lathe([(0.31, -0.02), (0.27, 0.15), (0.18, 0.4), (0.09, 0.62), (0.0, 0.82)], 24)
    bend(cone_bm, -0.3)
    mb = MB().add(cone_bm, robe)
    mb.add(cyl(0.5, 0.035, 36, bevel=0.012), robe, loc=(0, 0, -0.04))
    mb.add(torus(0.3, 0.03, 32, 6), neon('Cyan', 'cyan'), loc=(0, 0, 0.03))
    for (a, zz) in ((0.4, 0.2), (2.3, 0.32), (4.2, 0.24), (5.4, 0.48), (1.3, 0.55)):
        rr = 0.31 - 0.33 * zz
        mb.add(slab(star_pts(5, 0.05, 0.02), 0.015), g, loc=(rr * math.cos(a), rr * math.sin(a) + 0.3 * zz * zz, zz), rot=(0, 0, a + R(90)))
    mb.add(slab(star_pts(5, 0.08, 0.035), 0.03, bevel=0.008), neon('Gold', 'gold', 1.6), loc=(0, 0.3 * 0.82 ** 2 + 0.02, 0.86))
    main(rig, mb, k)
    return done(rig, it)


def starGlasses(it):
    k = it['key']; rig = start(k)
    fr_ = neon('Magenta', 'magenta', 1.6); ln = glass('Pink', '#ff9ad5', 0.45)

    def star(mb, sx):
        pts = star_pts(5, 0.27, 0.13)
        mb.add(slab(pts, 0.05, bevel=0.012), fr_, loc=(sx * EX, -0.04, 0.0))
        mb.add(slab(star_pts(5, 0.2, 0.09), 0.055), ln, loc=(sx * EX, -0.045, 0.0))
    mb = MB()
    frames(mb, fr_, shape=star, temple_mat=plastic('Black', '#1a1530'))
    main(rig, mb, k)
    return done(rig, it)


def hodlCape(it):
    k = it['key']; rig = start(k)
    vio = plastic('Cape', '#5a3fd0', rough=0.6); lin = plastic('Lining', '#ff2bd6', rough=0.6)
    mb = MB().add(cape_sheet(), vio)
    mb.add(cape_sheet(off=0.015, top=0.3, segs=10, n=7), lin)
    mb.add(torus(0.07, 0.025, 20, 6), neon('Lime', 'lime2'), loc=(0, 0.02, 0.28), rot=(R(90), 0, 0))
    bz = -0.32
    r = max(prof_r(sendling.PROF, bz + F['back_z'] - sendling.Z0), 0.32) + 0.08
    mb.add(torus(0.12, 0.02, 24, 6), gold(), loc=(0, r - F['back_y'] + 0.02, bz), rot=(R(90), 0, 0))
    mb.add(gem(0.09, 0.04, 0.1, 8), gemm('Diamond', 'dia', 0.4), loc=(0, r - F['back_y'] + 0.05, bz), rot=(R(-90), 0, 0))
    main(rig, mb, k)
    return done(rig, it)


# ================================================================= week 7: metal and cyber
def cyberKabuto(it):
    k = it['key']; rig = start(k)
    gm = metal('Gunmetal', '#6c7699'); tr = neon('Magenta', 'magenta', 1.8)
    mb = MB().add(lathe([(0.0, -0.1), (0.42, -0.1), (0.41, 0.02), (0.36, 0.16), (0.25, 0.27), (0.1, 0.32), (0.0, 0.33)], 24), gm)
    for j in range(5):
        a = 2 * math.pi * j / 5 + R(90)
        mb.add(tube([Vector((0.415 * math.cos(a), 0.415 * math.sin(a), -0.08)), Vector((0.34 * math.cos(a), 0.34 * math.sin(a), 0.18)),
                     Vector((0.12 * math.cos(a), 0.12 * math.sin(a), 0.31))], 0.012, 5), tr)
    for i in range(3):
        sh = lathe([(0.0, 0.0), (0.46 + 0.07 * i, 0.0), (0.47 + 0.07 * i, 0.05), (0.0, 0.05)], 24, caps=True)
        keep = [f for f in sh.faces if f.calc_center_median().y < -0.15]
        bmesh.ops.delete(sh, geom=keep, context='FACES')
        mb.add(sh, gm, loc=(0, 0.04, -0.14 - 0.09 * i), rot=(R(-6 * i), 0, 0))
        mb.add(torus(0.47 + 0.07 * i, 0.008, 20, 4, arc=R(220), a0=R(-20)), tr, loc=(0, 0.04, -0.09 - 0.09 * i), rot=(R(-6 * i), 0, 0))
    for sx in (-1, 1):
        mb.add(box(0.06, 0.2, 0.18, bevel=0.02, segs=2), gm, loc=(sx * 0.46, -0.16, -0.12), rot=(0, 0, R(sx * 30)))
    moon = [(0.42 * math.cos(t), 0.42 * math.sin(t)) for t in [R(15 + 150 * j / 16) for j in range(17)]]
    moon += [(0.31 * math.cos(t), 0.31 * math.sin(t) - 0.03) for t in [R(165 - 150 * j / 16) for j in range(17)]]
    mb.add(slab(moon, 0.03, bevel=0.008), neon('Cyan', 'cyan', 2.0), loc=(0, -0.4, -0.08))
    mb.add(sphere(0.05, 12, 6), gold(), loc=(0, -0.42, 0.02))
    main(rig, mb, k)
    return done(rig, it)


def cyberVisor(it):
    k = it['key']; rig = start(k)
    gm = metal('Gunmetal', '#4a5070')
    # (its lower edge stays above an arm reaching forward past the cheeks: 0.04 up, 0.02 shallower)
    zv = 0.04
    band = torus(0.56, 0.14, 48, 4, arc=R(150), a0=R(195))
    mb = MB().add(band, glass('Visor', '#00e5ff', 0.55, glow=0.8), loc=(0, 0.47, zv), scale=(1, 0.95, 0.95))
    mb.add(torus(0.575, 0.018, 48, 4, arc=R(150), a0=R(195)), neon('Cyan', 'cyan', 2.0), loc=(0, 0.47, zv + 0.13), scale=(1, 0.95, 1))
    mb.add(torus(0.575, 0.018, 48, 4, arc=R(150), a0=R(195)), neon('Cyan', 'cyan', 2.0), loc=(0, 0.47, zv - 0.13), scale=(1, 0.95, 1))
    for sx in (-1, 1):
        mb.add(cyl(0.08, 0.08, 16, bevel=0.02, z0=-0.04), gm, loc=(sx * 0.52, 0.26, zv), rot=(0, R(90), R(sx * 20)))
        mb.add(torus(0.55, 0.022, 24, 4, arc=R(50), a0=R(145 if sx < 0 else 345)), gm, loc=(0, 0.47, zv))
    main(rig, mb, k)
    return done(rig, it)


def mechaWings(it):
    k = it['key']; rig = start(k)
    gm = metal('Gunmetal', '#5a6080'); edge = neon('Cyan', 'cyan', 2.0)

    def build(mb, sx):
        mb.add(cyl(0.08, 0.08, 16, bevel=0.02, z0=-0.04), gm, rot=(R(90), 0, 0))
        mb.add(sphere(0.045, 12, 6), neon('Magenta', 'magenta', 2.0), loc=(0, 0.04, 0))
        for j, (ang, L) in enumerate(((62, 0.66), (38, 0.72), (14, 0.6), (-8, 0.44))):
            M_ = Matrix.Rotation(R(-sx * ang), 4, 'Y') @ Matrix.Translation((sx * 0.05, 0.025 * j, 0))
            blade = [(0, -0.07), (sx * L * 0.8, -0.1), (sx * (L + 0.05), 0.0), (sx * L * 0.85, 0.1), (0, 0.08)]
            blade = blade if sx > 0 else list(reversed(blade))
            mb.add(slab(blade, 0.03, bevel=0.008), gm, M=M_)
            mb.add(box(L * 0.8, 0.035, 0.016), edge, M=M_ @ Matrix.Translation((sx * L * 0.45, 0, 0.09)))
    wings(rig, k, build, pivot=(0.08, 0.1, 0.08), flap=10)
    return done(rig, it)


# ================================================================= week 8: space
def astroHelmet(it):
    k = it['key']; rig = start(k)
    wh = plastic('White', '#f4f7ff', rough=0.2); gv = M('Metal_GoldVisor', 'gold', rough=0.1, metal=0.45)
    mb = MB().add(lathe([(0.0, -0.22), (0.46, -0.22), (0.47, -0.05), (0.43, 0.12), (0.32, 0.27), (0.16, 0.35), (0.0, 0.37)], 36), wh)
    vis = lathe([(0.475, -0.12), (0.47, -0.02), (0.44, 0.1)], 36, caps=False)
    bmesh.ops.delete(vis, geom=[f for f in vis.faces if f.calc_center_median().y > -0.25], context='FACES')
    mb.add(vis, gv, scale=(1.02, 1.02, 1.0))
    mb.add(torus(0.47, 0.03, 40, 6), plastic('Grey', '#8d98ad', rough=0.4), loc=(0, 0, -0.22))
    for sx in (-1, 1):
        mb.add(cyl(0.09, 0.06, 20, bevel=0.02, z0=-0.03), plastic('Grey', '#8d98ad'), loc=(sx * 0.47, 0, -0.04), rot=(0, R(90), 0))
        mb.add(torus(0.075, 0.015, 20, 6), neon('Cyan', 'cyan', 1.8), loc=(sx * 0.505, 0, -0.04), rot=(0, R(90), 0))
    mb.add(cyl(0.015, 0.22, 8), plastic('Grey', '#8d98ad'), loc=(0.2, 0.1, 0.28), rot=(0, R(25), 0))
    mb.add(sphere(0.045, 12, 6), neon('Lime', 'lime2', 2.0), loc=(0.29, 0.1, 0.48))
    main(rig, mb, k)
    return done(rig, it)


def moonLens(it):
    k = it['key']; rig = start(k)
    sil = metal('Silver', '#d9e0ec')
    mb = MB().add(torus(0.22, 0.035, 32, 8), sil, loc=(EX, -0.04, 0), rot=(R(90), 0, 0))
    mb.add(cyl(0.21, 0.014, 32, z0=-0.007), glass('Night', '#1a1a5a', 0.75, glow=0.3), loc=(EX, -0.04, 0), rot=(R(90), 0, 0))
    moon = [(0.13 * math.cos(t), 0.13 * math.sin(t)) for t in [R(60 + 240 * j / 16) for j in range(17)]]
    moon += [(0.09 * math.cos(t) + 0.05, 0.09 * math.sin(t)) for t in [R(300 - 240 * j / 16) for j in range(17)]]
    mb.add(slab(moon, 0.02), neon('Moon', '#fff3c4', 2.2), loc=(EX - 0.02, -0.06, 0.0), rot=(0, 0, R(90)))
    for (x, z) in ((0.08, 0.1), (0.12, -0.06), (0.03, -0.12)):
        mb.add(slab(star_pts(4, 0.025, 0.008), 0.01), neon('Star', '#ffffff', 2.0), loc=(EX + x, -0.06, z))
    mb.add(tube([Vector((EX + 0.22, -0.04, 0.0)), Vector((0.5, 0.05, 0.03)), Vector((0.55, 0.3, 0.02))], 0.018, 6), sil)
    main(rig, mb, k)
    return done(rig, it)


def satellitePack(it):
    k = it['key']; rig = start(k)
    wh = plastic('White', '#f4f7ff', rough=0.25); sil = metal('Silver', '#d9e0ec'); pan = M('Plastic_Panel', '#2a4fb0', rough=0.15, metal=0.3)
    mb = MB().add(box(0.36, 0.16, 0.42, bevel=0.05, segs=3), wh, loc=(0, 0.1, -0.04))
    for sx in (-1, 1):
        mb.add(cyl(0.015, 0.22, 8, z0=0.0), sil, loc=(sx * 0.18, 0.12, 0.0), rot=(0, R(sx * 90), 0))
        P_ = Matrix.Translation((sx * 0.55, 0.12, 0.0))
        mb.add(box(0.36, 0.02, 0.22), pan, M=P_)
        for j in range(3):
            mb.add(box(0.008, 0.024, 0.22), sil, M=P_ @ Matrix.Translation((-0.12 + 0.12 * j, 0, 0)))
        mb.add(box(0.36, 0.024, 0.008), sil, M=P_)
    mb.add(cyl(0.025, 0.25, 8), sil, loc=(0, 0.12, 0.17))
    mb.add(sphere(0.035, 10, 5), neon('Lime', 'lime2', 2.0), loc=(0.14, 0.02, 0.15))
    main(rig, mb, k)
    dish = MB().add(lathe([(0.0, 0.0), (0.12, 0.02), (0.22, 0.08), (0.2, 0.09), (0.11, 0.035), (0.0, 0.015)], 28), wh, rot=(R(-70), 0, 0))
    dish.add(cyl(0.012, 0.16, 6), sil, rot=(R(-70), 0, 0))
    dish.add(sphere(0.025, 8, 4), neon('Magenta', 'magenta', 2.0), loc=(0, -0.15, 0.06))
    spinner(rig, k, dish, (0, 0.12, 0.43), turns=1)
    return done(rig, it)


# ================================================================= week 9: gems and hologram
def diamondTiara(it):
    k = it['key']; rig = start(k)
    sil = metal('Silver', '#e6ecf6', 0.18); dia = gemm('Diamond', 'dia', 0.6); pk = gemm('Pink', '#ff7ab8', 0.6)
    mb = MB().add(torus(0.33, 0.025, 40, 8), sil, loc=(0, 0, 0.0), scale=(1, 1, 1))
    for j in range(9):
        a = R(-90 + (j - 4) * 16)
        hgt = 0.18 - 0.03 * abs(j - 4)
        x, y = 0.335 * math.cos(a), 0.335 * math.sin(a)
        mb.add(tube([Vector((x, y, 0.0)), Vector((x * 1.02, y * 1.02, hgt))], 0.012, 6), sil)
        mb.add(gem(0.03 + 0.008 * (j == 4) * 4, 0.015, 0.04, 6), pk if j % 2 else dia, loc=(x * 1.02, y * 1.02, hgt + 0.02), rot=(R(90), 0, a + R(90)))
    arch = [(0.3 * math.cos(t), 0.26 * math.sin(t)) for t in [R(180 * j / 16) for j in range(17)]]
    arch += [(0.22 * math.cos(t), 0.17 * math.sin(t)) for t in [R(180 - 180 * j / 16) for j in range(17)]]
    mb.add(slab(arch, 0.03, bevel=0.008), sil, loc=(0, -0.3, 0.02), rot=(R(-12), 0, 0))
    for j in range(7):
        t = R(15 + 25 * j)
        mb.add(gem(0.025, 0.012, 0.03, 6), pk if j % 2 else dia, loc=(0.26 * math.cos(t), -0.33, 0.02 + 0.215 * math.sin(t)), rot=(R(-80), 0, 0))
    mb.add(gem(0.09, 0.04, 0.12, 8), dia, loc=(0, -0.34, 0.33), rot=(R(-80), 0, 0))
    main(rig, mb, k)
    return done(rig, it)


def hologramMask(it):
    k = it['key']; rig = start(k)
    holo = glass('Holo', '#00e5ff', 0.42, glow=1.2)
    sh = lathe([(0.0, -0.3), (0.55, -0.3), (0.58, 0.0), (0.55, 0.3), (0.0, 0.3)], 28, caps=False)
    bmesh.ops.delete(sh, geom=[f for f in sh.faces if f.calc_center_median().y > -0.2], context='FACES')
    mb = MB().add(sh, holo, loc=(0, 0.5, 0.0), scale=(1.0, 1.0, 0.9))
    for j in range(7):
        z = -0.24 + 0.08 * j
        r = 0.58 * math.sqrt(max(0.0, 1 - (z / 0.3) ** 2 * 0.3))
        mb.add(torus(r, 0.006, 20, 4, arc=R(110), a0=R(215)), neon('Cyan', 'cyan', 2.0), loc=(0, 0.5, z * 0.9))
    for sx in (-1, 1):
        mb.add(torus(0.15, 0.012, 24, 4), neon('White', '#d8fbff', 2.4), loc=(sx * EX, -0.06, 0), rot=(R(90), 0, 0))
    main(rig, mb, k)
    return done(rig, it)


def dragonWings(it):
    k = it['key']; rig = start(k)
    bone = metal('Bone', '#3a1f5a'); mem = M('Plastic_Membrane', '#7a3fd0', rough=0.35, metal=0.2); edge = neon('Magenta', 'magenta', 1.8)

    def build(mb, sx):
        arm = [Vector((0, 0.04, 0)), Vector((sx * 0.3, 0.1, 0.22)), Vector((sx * 0.62, 0.14, 0.38))]
        mb.add(tube(arm, [0.04, 0.035, 0.02], 8), bone)
        tips = [Vector((sx * 0.85, 0.16, 0.05)), Vector((sx * 0.7, 0.14, -0.25)), Vector((sx * 0.42, 0.1, -0.4))]
        for t in tips:
            mb.add(tube([arm[2], t], [0.02, 0.008], 6), bone)
        pts = [arm[0], arm[1], arm[2], tips[0], tips[1], tips[2], Vector((sx * 0.12, 0.06, -0.2))]
        bm_ = bmesh.new()
        vs = [bm_.verts.new(p) for p in pts]
        for a_, b_, c_ in ((0, 1, 6), (1, 2, 6), (2, 3, 4), (2, 4, 5), (2, 5, 6)):
            bm_.faces.new((vs[a_], vs[b_], vs[c_]))
        bm_.verts.index_update()
        geom = bmesh.ops.solidify(bm_, geom=bm_.faces[:], thickness=0.015)
        mb.add(bm_, mem, smooth=False)
        for t in tips:
            mb.add(tube([arm[2] + (t - arm[2]) * 1.0, t + Vector((0, 0, -0.01))], 0.01, 4), edge)
        mb.add(cone(0.03, 0.08, 6), M('Plastic_Claw', '#fff1d6'), loc=tuple(arm[2] + Vector((0, 0, 0.02))))
    wings(rig, k, build, pivot=(0.1, 0.1, 0.08), flap=14)
    return done(rig, it)


# ================================================================= week 10: glowing and gem-cut
def phoenixCrest(it):
    k = it['key']; rig = start(k)
    g = gold()
    mb = MB().add(torus(0.32, 0.03, 40, 8), g)
    mb.add(gem(0.06, 0.03, 0.06, 8), gemm('Ruby', '#ff2b6a', 1.0), loc=(0, -0.34, 0.02), rot=(R(-90), 0, 0))
    main(rig, mb, k)
    fl = MB()
    cols = [neon('Flame', '#ff5a05', 1.8), neon('FlameCore', '#ffb300', 2.0), neon('Magenta', 'magenta', 1.6)]
    for j in range(7):
        a = R(-90 + (j - 3) * 22)
        hgt = 0.48 - 0.07 * abs(j - 3)
        x, y = 0.3 * math.cos(a), 0.3 * math.sin(a)
        feather = [Vector((x, y, 0.0)), Vector((x * 1.1, y * 1.05 + 0.04, hgt * 0.5)), Vector((x * 1.25, y + 0.14, hgt))]
        fl.add(tube(feather, [0.045, 0.06, 0.01], 10), cols[j % 3])
    flicker(rig, k, fl, (0, 0, 0.02), amp=0.12, k=4)
    return done(rig, it)


def plasmaGoggles(it):
    k = it['key']; rig = start(k)
    gm = metal('Gunmetal', '#4a5070'); pl = neon('Plasma', '#ff2bd6', 2.2); pc = neon('PlasmaCore', '#ffd6f6', 2.4)

    def lens(mb, sx):
        mb.add(cyl(0.22, 0.1, 22, bevel=0.03, z0=-0.05), gm, loc=(sx * EX, -0.04, 0), rot=(R(90), 0, 0))
        mb.add(cyl(0.18, 0.02, 22, z0=-0.01), pl, loc=(sx * EX, -0.1, 0), rot=(R(90), 0, 0))
        mb.add(torus(0.1, 0.02, 20, 6, arc=R(250)), pc, loc=(sx * EX, -0.115, 0), rot=(R(90), 0, R(40 * sx)))
        mb.add(torus(0.05, 0.015, 16, 6, arc=R(250)), pc, loc=(sx * EX, -0.115, 0), rot=(R(90), 0, R(-80 * sx)))
    mb = MB()
    frames(mb, gm, shape=lens, temples=False)
    mb.add(torus(0.55, 0.04, 40, 6), plastic('Strap', '#1a1530', rough=0.6), loc=(0, 0.47, 0.0), scale=(1, 0.92, 1))
    main(rig, mb, k)
    return done(rig, it)


def neonAngelWings(it):
    k = it['key']; rig = start(k)
    fw = neon('Feather', '#e8fbff', 1.6); fc = neon('Cyan', 'cyan', 2.0)

    def build(mb, sx):
        for j in range(8):
            ang = R(70 - 17 * j)
            L = 0.75 - 0.05 * abs(j - 2)
            base = Vector((sx * 0.05, 0.02 * j, 0.1 - 0.02 * j))
            tip = base + Vector((sx * L * math.cos(ang), 0.05, L * math.sin(ang)))
            mid = base.lerp(tip, 0.5) + Vector((0, 0.03, 0.04))
            mb.add(tube([base, mid, tip], [0.04, 0.07, 0.02], 10), fw if j % 2 == 0 else fc)
    wings(rig, k, build, pivot=(0.08, 0.1, 0.1), flap=16)
    return done(rig, it)


# ================================================================= week 11
def lightningCrown(it):
    k = it['key']; rig = start(k)
    g = gold(); bolt = neon('Bolt', '#ffd23a', 2.2); core = neon('Cyan', 'cyan', 2.0)
    mb = MB().add(torus(0.33, 0.035, 40, 8), g)
    for j in range(7):
        a = 2 * math.pi * j / 7 + R(-90)
        x, y = 0.34 * math.cos(a), 0.34 * math.sin(a)
        sz = 0.55 if j == 0 else 0.42
        mb.add(slab(bolt_pts(sz), 0.04, bevel=0.008), bolt, loc=(x, y, sz * 0.5), rot=(0, 0, a + R(90)))
        mb.add(slab(bolt_pts(sz * 0.55), 0.045), core, loc=(x * 1.01, y * 1.01, sz * 0.5), rot=(0, 0, a + R(90)))
    for (x, y, z) in ((0.25, -0.3, 0.5), (-0.32, -0.15, 0.42), (0.1, 0.32, 0.46)):
        mb.add(slab(star_pts(4, 0.04, 0.012), 0.01), neon('Spark', '#ffffff', 2.4), loc=(x, y, z))
    main(rig, mb, k)
    return done(rig, it)


def galaxyEyes(it):
    k = it['key']; rig = start(k)
    g = gold(); sky = neon('Galaxy', '#3a1a8a', 1.2); arm_ = neon('Magenta', 'magenta', 1.8); st = neon('Star', '#ffffff', 2.4)

    def lens(mb, sx):
        mb.add(torus(0.22, 0.03, 32, 8), g, loc=(sx * EX, -0.04, 0), rot=(R(90), 0, 0))
        mb.add(cyl(0.21, 0.02, 32, z0=-0.01), sky, loc=(sx * EX, -0.04, 0), rot=(R(90), 0, 0))
        for j in range(2):
            mb.add(torus(0.07 + 0.05 * j, 0.012, 20, 4, arc=R(200), a0=R(180 * j + 40 * sx)), arm_, loc=(sx * EX, -0.055, 0), rot=(R(90), 0, 0))
        for (x, z) in ((0.1, 0.08), (-0.12, 0.05), (0.04, -0.13), (-0.06, -0.06), (0.14, -0.04)):
            mb.add(sphere(0.012, 6, 3), st, loc=(sx * EX + x, -0.06, z))
        mb.add(sphere(0.03, 10, 5), st, loc=(sx * EX, -0.06, 0))
    mb = MB()
    frames(mb, g, shape=lens)
    main(rig, mb, k)
    return done(rig, it)


def blackHolePack(it):
    k = it['key']; rig = start(k)
    hole = M('Plastic_Void', '#05030e', rough=0.08)
    mb = MB().add(sphere(0.2, 24, 12), hole)
    mb.add(cyl(0.05, 0.16, 12), metal('Gunmetal', '#4a5070'), loc=(0, -0.16, 0), rot=(R(90), 0, 0))
    main(rig, mb, k).location = (0, 0.36, 0.05)
    disk = MB()
    for j, (r0, c, s_) in enumerate(((0.26, '#ffb340', 2.2), (0.34, '#ff5a05', 1.8), (0.42, '#ff2bd6', 1.6), (0.5, '#a45cff', 1.2))):
        disk.add(torus(r0, 0.035 - 0.004 * j, 32, 5), neon('Disk' + str(j), c, s_), scale=(1, 1, 0.35))
    disk.add(torus(0.215, 0.015, 32, 4), neon('Horizon', '#fff3c4', 2.4))
    spinner(rig, k, disk, (0, 0.36, 0.05), axis=(0, 0, 1), turns=1, rot=(R(18), R(12), 0))
    return done(rig, it, view=(200, 22))


# ================================================================= week 12
def goldenLaurel(it):
    k = it['key']; rig = start(k)
    g = M('Metal_GoldGlow', 'gold', rough=0.2, metal=0.45, emit='gold', emit_str=0.35)
    mb = MB().add(torus(0.33, 0.016, 32, 5, arc=R(320), a0=R(-70)), g)
    for side in (-1, 1):
        for j in range(9):
            a = R(-90 + side * (12 + 17 * j))
            x, y = 0.33 * math.cos(a), 0.33 * math.sin(a)
            for up in (-1, 1):
                mb.add(sphere(1, 8, 4), g, loc=(x, y, 0.035 * up + 0.01 * j), rot=(R(90), R(up * 35 - side * 20), a + R(90)), scale=(0.075, 0.028, 0.012))
    mb.add(gem(0.06, 0.03, 0.07, 8), gemm('Emerald', '#3fffd0', 0.9), loc=(0, -0.36, 0.0), rot=(R(-90), 0, 0))
    mb.add(torus(0.3, 0.012, 32, 4), neon('Halo', '#fff3c4', 2.0), loc=(0, 0, 0.3))
    main(rig, mb, k)
    return done(rig, it)


def prismLens(it):
    k = it['key']; rig = start(k)
    pr = glass('Prism', '#e8fbff', 0.45, glow=0.3); g = gold()
    mb = MB().add(slab([(-0.2, -0.13), (0.2, -0.13), (0.0, 0.22)], 0.12, bevel=0.01), pr, loc=(EX, -0.08, 0))
    mb.add(torus(0.24, 0.02, 32, 6), g, loc=(EX, -0.04, 0.0), rot=(R(90), 0, 0))
    for j, c in enumerate(('#ff3d4f', '#ff8a3d', '#ffd23a', '#9ee81f', '#00e5ff', '#a45cff')):
        a = R(-20 + 8 * j)
        mb.add(slab([(0.0, -0.012), (0.42, -0.02 + 0.0), (0.42, 0.02), (0.0, 0.012)], 0.01), neon('Ray' + str(j), c, 2.0),
               loc=(EX + 0.12, -0.12, 0.0), rot=(0, a, R(-30)))
    mb.add(tube([Vector((EX + 0.24, -0.04, 0.0)), Vector((0.5, 0.05, 0.03)), Vector((0.55, 0.3, 0.02))], 0.016, 6), g)
    main(rig, mb, k)
    return done(rig, it)


def diamondWings(it):
    k = it['key']; rig = start(k)
    dia = gemm('Diamond', 'dia', 0.7); edge = neon('Diamond', '#d8f4ff', 2.0)

    def build(mb, sx):
        for j in range(6):
            ang = R(62 - 15 * j)
            L = 0.72 - 0.07 * abs(j - 1)
            base = Vector((sx * 0.12, 0.03 * j, 0.06 - 0.03 * j))
            M_ = Matrix.Translation(base) @ Matrix.Rotation(sx * (R(90) - ang), 4, 'Y') @ Matrix.Translation((0, 0, L / 2))
            mb.add(gem(0.055, L / 2, L / 2, 4), dia, M=M_ @ Matrix.Diagonal((1, 0.45, 1, 1)))
            mb.add(cyl(0.008, L * 0.8, 4, z0=-L * 0.4), edge, M=M_)
    wings(rig, k, build, pivot=(0.08, 0.1, 0.08), flap=12)
    return done(rig, it)


# ================================================================= week 13: everything
def sendysHaloCrown(it):
    k = it['key']; rig = start(k)
    g = M('Metal_GoldGlow', 'gold', rough=0.2, metal=0.45, emit='gold', emit_str=0.3)
    lime = gemm('Lime', '#9ee81f', 0.9)
    mb = MB().add(lathe([(0.32, -0.02), (0.345, 0.0), (0.35, 0.12), (0.33, 0.13), (0.31, 0.02)], 32, caps=False), g)
    for j in range(5):
        a = 2 * math.pi * j / 5 + R(-90)
        x, y = 0.34 * math.cos(a), 0.34 * math.sin(a)
        mb.add(slab([(-0.08, 0.0), (0.08, 0.0), (0.0, 0.2)], 0.035, bevel=0.01), g, loc=(x, y, 0.1), rot=(0, 0, a + R(90)))
        mb.add(gem(0.035, 0.015, 0.04, 6), lime, loc=(x * 1.04, y * 1.04, 0.27), rot=(R(90), 0, a + R(90)))
    # a little Sendy on the front: lime rocket-egg, fins, a flame
    sp = hull(0.2, 0.065, n=(6, 8))
    S_ = Matrix.Translation((0, -0.37, 0.05))
    mb.add(lathe(sp, 14), gemm('Sendy', '#9ee81f', 0.5), M=S_)
    for sx in (-1, 1):
        mb.add(sphere(0.022, 10, 5), M('Plastic_EyeWhite', '#ffffff', rough=0.2), M=S_ @ Matrix.Translation((sx * 0.026, -0.05, 0.11)))
        mb.add(sphere(0.012, 8, 4), M('Plastic_Pupil', '#101a06', rough=0.1), M=S_ @ Matrix.Translation((sx * 0.026, -0.068, 0.108)))
    mb.add(cone(0.035, 0.08, 10), neon('Flame', '#ff5a05', 1.8), M=S_ @ Matrix.Rotation(R(180), 4, 'X'))
    main(rig, mb, k)
    halo = MB().add(torus(0.3, 0.03, 36, 6), neon('Lime', 'lime2', 2.0))
    halo.add(torus(0.3, 0.012, 36, 4), neon('Halo', '#fff3c4', 2.4), loc=(0, 0, 0.025))
    spinner(rig, k, halo, (0, 0.04, 0.5), turns=1, bob=0.03, rot=(R(-10), 0, 0))
    return done(rig, it)


def infinityVisor(it):
    k = it['key']; rig = start(k)
    g = gold()
    pts = []
    for j in range(48):
        t = 2 * math.pi * j / 48
        d = 1 + math.sin(t) ** 2
        pts.append(Vector((0.42 * math.cos(t) / d * 1.25, -0.05 - 0.04 * math.cos(t) ** 2, 0.42 * math.sin(t) * math.cos(t) / d * 1.4)))
    pts.append(pts[0])
    mb = MB().add(tube(pts, 0.05, 10, caps=None), neon('Lime', 'lime2', 2.2))
    mb.add(tube(pts, 0.065, 10, caps=None), glass('Glow', '#00e5ff', 0.3, glow=1.5))
    for sx in (-1, 1):
        mb.add(tube([Vector((sx * 0.5, -0.03, 0.0)), Vector((sx * 0.55, 0.2, 0.02)), Vector((sx * 0.52, 0.45, 0.0))], 0.022, 6), g)
    mb.add(gem(0.04, 0.02, 0.04, 6), gemm('Diamond', 'dia', 0.9), loc=(0, -0.12, 0.0), rot=(R(-90), 0, 0))
    main(rig, mb, k)
    return done(rig, it)


def rocketThrone(it):
    k = it['key']; rig = start(k)
    g = M('Metal_GoldGlow', 'gold', rough=0.2, metal=0.45, emit='gold', emit_str=0.25)
    lime = neon('Lime', 'lime2', 2.0); cush = plastic('Velvet', '#ff2bd6', rough=0.7)
    mb = MB()
    back = [(-0.3, -0.35), (0.3, -0.35), (0.3, 0.25), (0.18, 0.42), (0.0, 0.48), (-0.18, 0.42), (-0.3, 0.25)]
    T = Matrix.Translation((0, 0.2, 0.0))
    mb.add(slab(back, 0.08, bevel=0.025, smooth=True), g, M=T)
    mb.add(slab([(x * 0.8, z * 0.8 - 0.02) for x, z in back], 0.05, bevel=0.015, smooth=True), cush, M=T @ Matrix.Translation((0, -0.04, 0)))
    mb.add(box(0.66, 0.4, 0.08, bevel=0.03, segs=2), g, M=T @ Matrix.Translation((0, -0.18, -0.36)))
    mb.add(box(0.56, 0.32, 0.06, bevel=0.03, segs=2), cush, M=T @ Matrix.Translation((0, -0.18, -0.3)))
    mb.add(gem(0.06, 0.03, 0.07, 8), gemm('Lime', '#9ee81f', 1.0), M=T @ Matrix.Translation((0, -0.05, 0.42)) @ Matrix.Rotation(R(-90), 4, 'X'))
    for sx in (-1, 1):
        R_ = T @ Matrix.Translation((sx * 0.38, -0.02, -0.12))
        mb.add(lathe(hull(0.62, 0.11, n=(6, 8)), 14), M('Plastic_Rocket', '#f4f7ff', rough=0.25), M=R_ @ Matrix.Translation((0, 0, -0.2)))
        mb.add(torus(0.105, 0.018, 16, 5), lime, M=R_ @ Matrix.Translation((0, 0, 0.0)))
        mb.add(torus(0.08, 0.015, 16, 5), lime, M=R_ @ Matrix.Translation((0, 0, 0.25)))
        mb.add(cyl(0.07, 0.08, 14, r2=0.09, z0=-0.28), metal('Dark', '#3a3f5a'), M=R_)
    mb.add(torus(0.02, 0.01, 8, 4), lime)
    main(rig, mb, k)
    fm = MB()
    for sx in (-1, 1):
        flame_cones(fm, at=(sx * 0.38, 0, 0), k=0.9)
    flicker(rig, k, fm, (0, 0.18, -0.4))
    return done(rig, it)


# ================================================================= the finale crowns
def _crown(it, metal_col, gem_cols, points, glow, emit=0.25):
    k = it['key']; rig = start(k)
    m = M('Metal_Crown', metal_col, rough=0.2, metal=0.45, emit=metal_col, emit_str=emit)
    mb = MB().add(lathe([(0.32, -0.02), (0.35, 0.0), (0.36, 0.14), (0.34, 0.15), (0.31, 0.02)], 40, caps=False), m)
    mb.add(torus(0.355, 0.02, 40, 6), m, loc=(0, 0, 0.0))
    for j in range(points):
        a = 2 * math.pi * j / points + R(-90)
        x, y = 0.35 * math.cos(a), 0.35 * math.sin(a)
        mb.add(slab([(-0.07, 0.0), (0.07, 0.0), (0.0, 0.22)], 0.04, bevel=0.012, smooth=True), m, loc=(x, y, 0.12), rot=(0, 0, a + R(90)))
        mb.add(sphere(0.035, 12, 6), m, loc=(x * 1.0, y * 1.0, 0.36))
        c = gem_cols[j % len(gem_cols)]
        mb.add(gem(0.045, 0.02, 0.05, 8), gemm('G' + c[1:], c, glow), loc=(x * 1.05, y * 1.05, 0.07), rot=(R(90), 0, a + R(90)))
    main(rig, mb, k)
    return done(rig, it)


def goldCrown(it):
    return _crown(it, 'gold', ['#ff2b6a', '#3fffd0', '#00a8ff'], 5, 1.0, 0.35)


def silverCrown(it):
    return _crown(it, '#dfe6f2', ['#00e5ff', '#9fe0ff'], 5, 0.8, 0.2)


def bronzeCrown(it):
    return _crown(it, 'bronze', ['#ffb340', '#ff8a3d'], 4, 0.6, 0.1)


def laurelCrown(it):
    k = it['key']; rig = start(k)
    leaf = M('Plastic_Leaf', '#4caf50', rough=0.4); g = gold()
    mb = MB().add(torus(0.33, 0.016, 32, 5, arc=R(320), a0=R(-70)), g)
    for side in (-1, 1):
        for j in range(9):
            a = R(-90 + side * (12 + 17 * j))
            x, y = 0.33 * math.cos(a), 0.33 * math.sin(a)
            for up in (-1, 1):
                mb.add(sphere(1, 8, 4), leaf, loc=(x, y, 0.035 * up + 0.01 * j), rot=(R(90), R(up * 35 - side * 20), a + R(90)), scale=(0.075, 0.028, 0.012))
            if j % 3 == 1:
                mb.add(sphere(0.022, 8, 4), M('Gem_Berry', 'gold', rough=0.1, emit='gold', emit_str=0.6), loc=(x * 1.08, y * 1.08, 0.0))
    main(rig, mb, k)
    return done(rig, it)


# ================================================================= trail icons (no model: the client draws particles)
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
    path = os.path.join(ICONS, f'{key}.png')
    sprite(path, 128, over=4)
    fr.off()
    rec = dict(kind='item', id=key, slot='trail', week=it['week'], idx=it['idx'], name=it['name'], rarity=it['rarity'],
               icon=f'img/meta/items/{key}.png', file=None)
    record('item', key, rec)
    print('BUILT trail icon', key, flush=True)


def swoosh(n=7, s=1.0):
    """Points along a rising arc, lower left to upper right: where a trail's particles fly."""
    return [Vector((-0.5 + 1.0 * t, 0.0, -0.45 + 0.75 * t + 0.25 * math.sin(math.pi * t))) * s for t in [j / (n - 1) for j in range(n)]]


def _chalk(mb):
    m = M('Paper_Chalk', '#f4f2ff', rough=0.95)
    for j, p in enumerate(swoosh(8)):
        r = 0.05 + 0.06 * (j / 7)
        for d in ((0, 0), (0.05, 0.03), (-0.04, 0.04)):
            mb.add(sphere(r * (1 - 0.3 * abs(d[0]) * 10), 10, 5), m, loc=(p.x + d[0], 0, p.z + d[1]))
    mb.add(cyl(0.05, 0.3, 12, bevel=0.01), M('Paper_Stick', '#ffffff', rough=0.9), loc=(0.42, 0, 0.32), rot=(0, R(-50), 0))


def _bubbles(mb):
    gl = glass('Bubble', '#bff5ff', 0.35); hi = neon('Glint', '#ffffff', 2.0)
    for j, p in enumerate(swoosh(6)):
        r = 0.06 + 0.035 * j
        mb.add(sphere(r, 24, 12), gl, loc=(p.x, 0, p.z))
        mb.add(sphere(r * 0.18, 8, 4), hi, loc=(p.x - r * 0.4, -r * 0.8, p.z + r * 0.4))


def _confetti(mb):
    cols = ['#ff2bd6', '#00e5ff', '#9ee81f', '#ffb340', '#a45cff']
    for j in range(22):
        t = j / 21
        p = swoosh(2)[0].lerp(swoosh(2)[1], t)
        x = -0.5 + t + 0.18 * math.sin(7 * j)
        z = -0.4 + 0.8 * t + 0.2 * math.cos(5 * j)
        mb.add(box(0.07, 0.01, 0.035), plastic('C' + str(j % 5), cols[j % 5]), loc=(x, 0, z), rot=(R(30 * j), R(47 * j), R(13 * j)), smooth=False)


def _notes(mb):
    cols = [neon('Magenta', 'magenta', 1.6), neon('Cyan', 'cyan', 1.6), neon('Lime', 'lime2', 1.6)]
    for j, p in enumerate(swoosh(4)):
        c = cols[j % 3]
        s_ = 0.8 + 0.15 * j
        mb.add(sphere(1, 16, 8), c, loc=(p.x, 0, p.z), rot=(0, R(-25), 0), scale=(0.07 * s_, 0.04, 0.05 * s_))
        mb.add(box(0.018 * s_, 0.03, 0.3 * s_), c, loc=(p.x + 0.06 * s_, 0, p.z + 0.15 * s_))
        mb.add(box(0.1 * s_, 0.03, 0.03 * s_), c, loc=(p.x + 0.1 * s_, 0, p.z + 0.29 * s_), rot=(0, R(-20), 0))


def _sparks(mb):
    for j, p in enumerate(swoosh(7)):
        c = neon('Spark' + str(j % 2), '#ffd23a' if j % 2 else '#ffffff', 2.2)
        s_ = 0.06 + 0.02 * j
        mb.add(slab(star_pts(4, s_, s_ * 0.25), 0.02), c, loc=(p.x, 0, p.z), rot=(0, R(15 * j), 0))


def _rainbow(mb):
    for j, c in enumerate(('#ff3d4f', '#ff8a3d', '#ffd23a', '#9ee81f', '#00e5ff', '#a45cff')):
        mb.add(torus(0.5 - 0.055 * j, 0.03, 40, 6, arc=R(180)), M('Plastic_Band' + str(j), c, rough=0.4, emit=c, emit_str=0.3), loc=(0, 0, -0.2), rot=(R(90), 0, 0))
    for sx in (-1, 1):
        for d in ((0, 0), (0.08, 0.02), (-0.07, 0.03)):
            mb.add(sphere(0.08, 12, 6), M('Plastic_Cloud', '#ffffff', rough=0.6), loc=(sx * 0.37 + d[0], -0.05, -0.22 + d[1]))


def _glitch(mb):
    cols = [neon('Magenta', 'magenta', 2.0), neon('Cyan', 'cyan', 2.0), neon('Lime', 'lime2', 2.0)]
    for j in range(14):
        x = -0.45 + 0.07 * j + 0.05 * math.sin(3 * j)
        z = -0.35 + 0.05 * j + 0.15 * math.cos(2.3 * j)
        w = 0.06 + 0.1 * ((j * 7) % 3) / 2
        mb.add(box(w, 0.03, 0.06), cols[j % 3], loc=(x, 0, z), smooth=False)
        mb.add(box(w, 0.03, 0.06), cols[(j + 1) % 3], loc=(x + 0.02, 0.02, z - 0.015), smooth=False)


def _comet(mb):
    mb.add(sphere(0.14, 24, 12), neon('Comet', '#e8fbff', 2.4), loc=(0.32, 0, 0.3))
    mb.add(sphere(0.2, 24, 12), glass('CometGlow', '#00e5ff', 0.3, glow=1.0), loc=(0.32, 0, 0.3))
    mb.add(cone(0.18, 0.95, 24), neon('Tail', '#00e5ff', 1.4), loc=(0.32, 0, 0.3), rot=(0, R(-125), 0))
    mb.add(cone(0.1, 0.7, 20), neon('TailCore', '#ffffff', 1.8), loc=(0.32, -0.02, 0.3), rot=(0, R(-125), 0))


def _coderain(mb):
    lime = neon('Code', '#9ee81f', 1.8); dim = M('Plastic_CodeDim', '#2b5209', rough=0.5, emit='#4a8a14', emit_str=0.6)
    for c in range(6):
        x = -0.45 + 0.18 * c
        n = 4 + (c * 5) % 4
        top = 0.45 - 0.08 * ((c * 3) % 4)
        for r in range(n):
            mb.add(box(0.09, 0.03, 0.06), lime if r == n - 1 else dim, loc=(x, 0, top - 0.11 * r), smooth=False)
            mb.add(box(0.05, 0.032, 0.02), M('Plastic_Black', '#05030e'), loc=(x + (0.015 if (r + c) % 2 else -0.015), -0.002, top - 0.11 * r), smooth=False)


def _flame(mb):
    for j, p in enumerate(swoosh(5)):
        k_ = 0.5 + 0.18 * j
        flame_cones(mb, at=(p.x, 0, p.z - 0.1 * k_), k=k_ * 1.4, down=False)


def _starfield(mb):
    for j in range(16):
        x = -0.5 + ((j * 37) % 100) / 100
        z = -0.45 + ((j * 61) % 100) / 100 * 0.9
        s_ = 0.025 + 0.05 * ((j * 13) % 5) / 4
        c = neon('Star' + str(j % 3), ('#ffffff', '#fff3c4', '#bff5ff')[j % 3], 2.2)
        mb.add(slab(star_pts(4 if j % 2 else 5, s_, s_ * 0.35), 0.015), c, loc=(x, 0, z))


def _aurora(mb):
    for j, (c, ph) in enumerate((('#3fffd0', 0.0), ('#00e5ff', 0.8), ('#a45cff', 1.6))):
        pts = [Vector((-0.5 + t, 0.02 * j, -0.1 + 0.25 * math.sin(2.5 * t * math.pi + ph) * 0.6 + 0.12 * j)) for t in [i / 20 for i in range(21)]]
        bm_ = bmesh.new()
        lo = [bm_.verts.new(p) for p in pts]
        hi = [bm_.verts.new(p + Vector((0, 0, 0.32 - 0.06 * j))) for p in pts]
        for a_ in range(20):
            f = bm_.faces.new((lo[a_], lo[a_ + 1], hi[a_ + 1], hi[a_]))
            f.smooth = True
        bmesh.ops.solidify(bm_, geom=bm_.faces[:], thickness=0.01)
        mb.add(bm_, M('Glass_Aurora' + str(j), c, rough=0.1, alpha=0.6, emit=c, emit_str=1.4))


def _supernova(mb):
    mb.add(sphere(0.16, 24, 12), neon('Core', '#ffffff', 3.0))
    mb.add(sphere(0.24, 24, 12), glass('Glow', '#ffd23a', 0.35, glow=1.5))
    for j in range(12):
        a = 2 * math.pi * j / 12
        L = 0.5 if j % 2 == 0 else 0.34
        mb.add(slab([(0.0, -0.03), (L, 0.0), (0.0, 0.03)], 0.02), neon('Ray' + str(j % 3), ('#ffd23a', '#ff2bd6', '#00e5ff')[j % 3], 2.2), rot=(0, -a, 0))
    mb.add(torus(0.36, 0.015, 48, 6), neon('Ring', '#ff2bd6', 2.0), rot=(R(90), 0, 0))


TRAILS = dict(chalkDust=_chalk, bubbles=_bubbles, confetti=_confetti, musicNotes=_notes, sparks=_sparks, rainbow=_rainbow,
              glitch=_glitch, comet=_comet, codeRain=_coderain, flame=_flame, starfield=_starfield, aurora=_aurora, supernova=_supernova)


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
            print('FAILED', it['key'], e, flush=True)
            bad.append(it['key'])
    if bad:
        raise SystemExit('items failed: ' + ', '.join(bad))
