# Pet and backdrop templates. A pet stands (or hovers) on Attach_Pet, a ground spot left of the Sendling and a
# little behind it, on the root (it does not squash or lean with the body; the client may let it trail behind).
# Every pet has its own Idle loop (a bob, a hop, a flap). A backdrop stands on Attach_Backdrop, 1.05 behind the
# Sendling, facing the same way.
from wkit import *


def face_on(mb, cx, cy, cz, r, dx, mouth=True, blush_=True):
    eyes_pair(mb, cx, cy, cz, r, dx)
    if mouth:
        smile(mb, cx, cy - r * 0.2, cz - r * 1.5, r * 1.3, mat_('plastic', 'ink'), 0.55, r * 0.16)
    if blush_:
        blush(mb, cx, cy + r * 0.1, cz - r * 1.1, dx * 1.55, r * 0.55)


def bloop(I, main='mint', glow_=None):
    """A Bloop: a soft blob with Sendy's eyes, a curl on top and two nubs; it hovers and bobs."""
    F = I.F
    t = I.tier
    st = ['felt', 'plastic', 'gloss', 'jelly', 'gloss', 'jelly'][t]
    body = F.main(main, st) if st != 'jelly' else mat_('jelly', main)
    mb = MB()
    prof = [(0.0, 0.0), (0.16, 0.01), (0.23, 0.08), (0.24, 0.17), (0.2, 0.27), (0.12, 0.33), (0.0, 0.35)]
    mb.add(lathe(prof, 20), body)
    if st == 'jelly':
        mb.add(sphere(0.09, 12, 6), F.glow(glow_ or main, 1.4), loc=(0, 0.03, 0.15))
    curl = [Vector((0, 0, 0.34)), Vector((0.02, 0, 0.42)), Vector((0.07, 0, 0.45)), Vector((0.08, 0, 0.4)), Vector((0.05, 0, 0.38))]
    mb.add(tube(curl, [0.035, 0.03, 0.024, 0.018, 0.01], 8), body)
    for sx in (-1, 1):
        mb.add(sphere(0.06, 10, 5), body, loc=(sx * 0.23, -0.01, 0.1), scale=(0.8, 0.7, 1.0))
    face_on(mb, 0, -0.205, 0.19, 0.055, 0.075)
    if t >= 4:
        r_ = 0.07
        for k in range(5):
            a = 2 * math.pi * k / 5
            mb.add(cone(0.02, 0.05, 6), F.gold(), loc=(r_ * math.cos(a), r_ * math.sin(a), 0.33))
        mb.add(torus(r_, 0.012, 14, 4), F.gold(), loc=(0, 0, 0.33))
        mb.add(gem(0.025, 0.012, 0.025, 6), F.gem('ruby'), loc=(0, -r_, 0.35), rot=(R(-90), 0, 0))
    if t == 3:
        for k in range(3):
            mb.add(slab(star_pts(4, 0.03, 0.009), 0.01), F.glow('white', 1.6), loc=(0.1 * (k - 1), -0.15, 0.3 + 0.03 * (k % 2)))
    I.mover(mb, 'Pet', (0, 0, 0.55), (0, 0, 0), bob(0.05, 2, roll=6, sq=0.08))


def cactus(I, pot='terracotta', main='green', flower=None, tier_pot=None):
    F = I.F
    t = I.tier
    mb = MB()
    potm = {0: F.main('coral', 'ceramic'), 1: F.main('coral', 'ceramic'), 2: F.main('sky', 'ceramic'), 3: F.main('pink', 'ceramic'),
            4: F.gold(), 5: F.main('violet', 'holo')}[t]
    mb.add(lathe([(0.0, 0.0), (0.13, 0.0), (0.16, 0.16), (0.18, 0.17), (0.18, 0.21), (0.0, 0.21)], 18), potm)
    mb.add(cyl(0.155, 0.01, 18), F.main('cocoa', 'felt'), loc=(0, 0, 0.205))
    cm = F.main(main, 'plastic' if t < 5 else None) if t < 5 else F.glow(main, 0.8)
    body = lathe([(0.0, 0.2), (0.1, 0.21), (0.12, 0.3), (0.11, 0.42), (0.07, 0.5), (0.0, 0.52)], 14)
    for v in body.verts:
        a = math.atan2(v.co.y, v.co.x)
        k = 1 + 0.08 * math.cos(6 * a)
        v.co.x *= k; v.co.y *= k
    mb.add(body, cm)
    for sx in (-1, 1):
        if t >= 2 or sx > 0:
            arm = [Vector((sx * 0.1, 0, 0.33)), Vector((sx * 0.18, 0, 0.34)), Vector((sx * 0.2, 0, 0.42))]
            mb.add(tube(arm, [0.04, 0.04, 0.035], 8), cm)
    for k in range(10):
        a = 2.39996 * k
        z = 0.26 + 0.023 * k
        mb.add(cone(0.008, 0.03, 4), F.main('cream', 'plastic'), loc=(0.115 * math.cos(a), 0.115 * math.sin(a), z), rot=(0, R(90), a))
    eyes_pair(mb, 0, -0.11, 0.37, 0.03, 0.045)
    smile(mb, 0, -0.118, 0.32, 0.04, F.dark('ink'), 0.6, 0.006)
    if flower or t >= 2:
        fc = flower or 'pink'
        fm = F.gem(fc) if t >= 4 else (F.glow(fc, 1.2) if t >= 5 else F.main(fc, 'gloss'))
        for j in range(5):
            a = 2 * math.pi * j / 5
            mb.add(sphere(0.03, 8, 4), fm, loc=(0.035 * math.cos(a), 0.035 * math.sin(a), 0.53), scale=(1, 1, 0.5))
        mb.add(sphere(0.022, 8, 4), F.main('yellow', 'gloss'), loc=(0, 0, 0.54))
    if t >= 4:
        mb.add(torus(0.18, 0.012, 20, 4), F.gem('dia') if t == 4 else F.glow('cyan', 1.6), loc=(0, 0, 0.19))
    I.mover(mb, 'Pet', (0, 0, 0), (0, 0, 0), hop(0.06, 4, 0.1))


def pebble(I, main='grey', second=None, crystal=False, pal=False):
    F = I.F
    t = I.tier
    mb = MB()
    bm = sphere(0.17, 18, 9)
    for v in bm.verts:
        d = v.co.normalized()
        v.co *= 1 + 0.05 * math.sin(3 * d.x + 1) * math.cos(2 * d.y)
    m = F.gem(main) if crystal else F.main(main, 'ceramic' if t >= 1 else 'felt')
    if crystal:
        mb.add(gem(0.17, 0.08, 0.14, 8), m, loc=(0, 0, 0.16), rot=(0, 0, 0))
    else:
        mb.add(bm, m, loc=(0, 0, 0.13), scale=(1.15, 1, 0.8))
    if second and not crystal:
        for k in range(8):
            a = 2.39996 * k
            mb.add(sphere(0.018, 6, 3), F.main(second, 'ceramic'), loc=(0.17 * math.cos(a) * 0.9, 0.17 * math.sin(a) * 0.9, 0.13 + 0.06 * math.sin(k)))
    face_on(mb, 0, -0.17 if not crystal else -0.13, 0.17, 0.04, 0.055)
    if pal:
        for sx in (-1, 1):
            mb.add(tube([Vector((sx * 0.18, 0, 0.12)), Vector((sx * 0.25, -0.02, 0.18)), Vector((sx * 0.27, -0.03, 0.24))], 0.022, 6), m)
            mb.add(sphere(0.03, 8, 4), m, loc=(sx * 0.27, -0.03, 0.25))
            mb.add(sphere(0.04, 8, 4), m, loc=(sx * 0.08, -0.02, 0.01), scale=(1.2, 1.4, 0.6))
        mb.add(lathe([(0.0, 0.0), (0.1, 0.0), (0.06, 0.02), (0.05, 0.08), (0.0, 0.09)], 14), F.main('red', 'felt'), loc=(0.03, 0.02, 0.22), rot=(0, R(15), 0))
        mb.add(torus(0.1, 0.012, 14, 4), F.main('red', 'felt'), loc=(0.03, 0.02, 0.225), rot=(0, R(15), 0))
    I.mover(mb, 'Pet', (0, 0, 0), (0, 0, 0), hop(0.05, 2 if not pal else 4, 0.12))


def critter(I, kind, main='red', second='white', third='yellow'):
    F = I.F
    t = I.tier
    mb = MB()
    if kind == 'bot':
        mb.add(box(0.26, 0.22, 0.22, bevel=0.06, segs=2), F.main(main, 'chrome'), loc=(0, 0, 0.0))
        mb.add(box(0.2, 0.02, 0.13, bevel=0.03), F.dark('ink', 'gloss'), loc=(0, -0.11, 0.01))
        for sx in (-1, 1):
            mb.add(sphere(0.03, 10, 5), F.glow(second, 1.8), loc=(sx * 0.045, -0.125, 0.02), scale=(1, 0.4, 1.2))
            mb.add(cyl(0.04, 0.03, 12, z0=-0.015, bevel=0.008), F.main(third, 'gloss'), loc=(sx * 0.14, 0, 0.0), rot=(0, R(90), 0))
        mb.add(tube([Vector((0.0, -0.13, -0.035)), Vector((0.03, -0.135, -0.045)), Vector((0.06, -0.13, -0.035))], 0.006, 4), F.glow(second, 1.6))
        mb.add(cyl(0.008, 0.16, 6), F.metal('silver'), loc=(0, 0, 0.11))
        mb.add(sphere(0.03, 10, 5), F.glow(third, 2.0), loc=(0, 0, 0.28))
        mb.add(cone(0.06, 0.05, 12), F.main(main, 'chrome'), loc=(0, 0, -0.16), rot=(R(180), 0, 0))
        mb.add(cone(0.04, 0.08, 10), F.glow('cyan', 1.8), loc=(0, 0, -0.2), rot=(R(180), 0, 0))
        if t >= 4:
            mb.add(gem(0.025, 0.01, 0.025, 6), F.gem('ruby'), loc=(0, -0.11, 0.1), rot=(R(-90), 0, 0))
        I.mover(mb, 'Pet', (0, 0, 0.75), (0, 0, 0), bob(0.04, 2, yaw=12))
        return
    if kind == 'butterfly':
        mb.add(tube([Vector((0, 0.06, -0.06)), Vector((0, 0, 0.0)), Vector((0, -0.05, 0.05))], [0.025, 0.03, 0.035], 8), F.dark('ink', 'gloss'))
        mb.add(sphere(0.045, 10, 5), F.dark('ink', 'gloss'), loc=(0, -0.08, 0.08))
        eyes_pair(mb, 0, -0.115, 0.09, 0.018, 0.022, shine=True)
        for sx in (-1, 1):
            mb.add(tube([Vector((sx * 0.01, -0.09, 0.12)), Vector((sx * 0.04, -0.1, 0.2)), Vector((sx * 0.06, -0.08, 0.23))], 0.004, 3), F.dark('ink'))
            mb.add(sphere(0.012, 6, 3), F.glow(third, 1.6), loc=(sx * 0.06, -0.08, 0.235))
        I.mover(mb, 'Pet', (0, 0, 0.8), (R(-30), 0, 0), bob(0.05, 2, roll=4))
        wm1 = F.main(main, 'gloss') if t < 3 else M('Neon_Shift' + cname(main), hexof(main), rough=0.2, metal=0.3, emit=hexof(second), emit_str=0.45)
        wm2 = F.main(second, 'gloss') if t < 3 else M('Neon_Shift' + cname(second), hexof(second), rough=0.2, metal=0.3, emit=hexof(main), emit_str=0.45)

        def build(mb_, sx):
            up = [(0.0, 0.0), (0.12, 0.12), (0.24, 0.2), (0.28, 0.12), (0.22, 0.0)]
            lo = [(0.0, 0.0), (0.18, -0.02), (0.2, -0.14), (0.1, -0.16)]
            for pts, m in ((up, wm1), (lo, wm2)):
                P = [(sx * x, z) for x, z in pts]
                if sx < 0:
                    P = P[::-1]
                mb_.add(slab(P, 0.012), m, loc=(0, 0, 0))
            mb_.add(slab(circle_pts(0.035, 10), 0.016), F.main(third, 'gloss'), loc=(sx * 0.17, 0, 0.1))
        rig = I.rig
        for side, sx in (('L', -1), ('R', 1)):
            mbw = MB()
            build(mbw, sx)

            def fn(u, sx=sx):
                a = 55 * (0.5 + 0.5 * wave(u, 8))
                return ((0, 0, 0.05 * wave(u, 2)), Quaternion((0, 1, 0), R(-sx * a)), (1, 1, 1))
            I.mover(mbw, f'Wing_{side}', (sx * 0.015, 0.0, 0.8), (R(-30) * 0, 0, 0), fn)
        return
    if kind == 'gingerbread':
        # a gingerbread pal: a flat biscuit body, arms and legs, white icing at the cuffs, gumdrop buttons, an iced smile
        b = F.main(main, 'felt')
        mb.add(sphere(0.085, 16, 8), b, loc=(0, 0, 0.32), scale=(1, 0.5, 1))
        mb.add(sphere(0.1, 16, 8), b, loc=(0, 0, 0.17), scale=(1, 0.5, 1.15))
        ice = F.main(second, 'gloss')
        for sx in (-1, 1):
            arm = [Vector((sx * 0.06, 0, 0.22)), Vector((sx * 0.13, 0, 0.2)), Vector((sx * 0.17, 0, 0.16))]
            mb.add(tube(arm, 0.036, 8), b, scale=(1, 0.55, 1))
            leg = [Vector((sx * 0.04, 0, 0.08)), Vector((sx * 0.06, 0, 0.03)), Vector((sx * 0.08, 0, -0.01))]
            mb.add(tube(leg, 0.04, 8), b, scale=(1, 0.55, 1))
            zig = [Vector((sx * (0.145 + 0.01 * (k % 2)), -0.022, 0.2 - 0.012 * k)) for k in range(5)]
            mb.add(tube(zig, 0.006, 4), ice)
            zig = [Vector((sx * (0.055 + 0.012 * k), -0.024, 0.03 + 0.01 * (k % 2))) for k in range(4)]
            mb.add(tube(zig, 0.006, 4), ice)
        for k, c in enumerate((third, 'leaf', third)):
            mb.add(sphere(0.017, 8, 4), F.main(c, 'gloss'), loc=(0, -0.05, 0.22 - 0.05 * k))
        face_on(mb, 0, -0.045, 0.34, 0.016, 0.035, blush_=False)
        I.mover(mb, 'Pet', (0, 0, 0.055), (0, 0, 0), hop(0.06, 4, 0.12)) # (its feet on the ground)
        return
    if kind == 'snowman':
        # a snowman pal: three snowballs, coal eyes and buttons, a carrot nose, a scarf, a little top hat, twig arms
        snow = F.main(main, 'cotton')
        for r_, z in ((0.13, 0.12), (0.1, 0.3), (0.075, 0.44)):
            mb.add(sphere(r_, 16, 8), snow, loc=(0, 0, z))
        coal = F.main('ink', 'gloss')
        for sx in (-1, 1):
            mb.add(sphere(0.012, 8, 4), coal, loc=(sx * 0.028, -0.068, 0.46))
            mb.add(tube([Vector((sx * 0.09, 0, 0.32)), Vector((sx * 0.16, -0.01, 0.38)), Vector((sx * 0.2, 0.0, 0.42))], 0.008, 4), F.main('brown', 'wood'))
        for k in range(3):
            mb.add(sphere(0.012, 8, 4), coal, loc=(0, -0.1 + 0.005 * k, 0.33 - 0.045 * k))
        mb.add(cone(0.014, 0.08, 8), F.main('orange', 'gloss'), loc=(0, -0.07, 0.44), rot=(R(90), 0, 0))
        mb.add(torus(0.07, 0.022, 16, 6), F.main(second, 'yarn'), loc=(0, 0, 0.385))
        mb.add(tube([Vector((0.05, -0.05, 0.38)), Vector((0.07, -0.08, 0.32)), Vector((0.06, -0.085, 0.27))], 0.018, 6), F.main(second, 'yarn'), scale=(1, 0.6, 1))
        mb.add(cyl(0.085, 0.012, 16, z0=0.505), F.main('ink', 'felt'))
        mb.add(cyl(0.05, 0.08, 16, z0=0.515), F.main('ink', 'felt'))
        mb.add(cyl(0.051, 0.018, 16, z0=0.525), F.main(third, 'satin'))
        I.mover(mb, 'Pet', (0, 0, 0), (0, 0, 0), bob(0.02, 2, roll=4))
        return
    if kind == 'bauble':
        # a bauble pal: a shiny round ornament with glitter bands, a gold cap and its hanging loop, a happy face; it floats
        b = F.main(main, 'gloss')
        mb.add(sphere(0.16, 20, 10), b, loc=(0, 0, 0.2))
        for z, rr, c in ((0.2, 0.161, second), (0.27, 0.145, third), (0.13, 0.145, third)):
            mb.add(torus(rr, 0.014 if c == second else 0.009, 28, 5), F.trim(c) if F.tier >= 2 else F.main(c, 'satin'), loc=(0, 0, z))
        mb.add(cyl(0.05, 0.05, 14, z0=0.34, bevel=0.008), F.gold())
        mb.add(torus(0.028, 0.008, 12, 4), F.gold(), loc=(0, 0, 0.415), rot=(R(90), 0, 0))
        face_on(mb, 0, -0.152, 0.22, 0.022, 0.055)
        I.mover(mb, 'Pet', (0, 0, 0.12), (0, 0, 0), bob(0.05, 2, roll=6, yaw=14))
        return
    if kind == 'parrot':
        # a pirate's parrot: a scarlet macaw, yellow and blue wings, a long tail, a hooked beak, a gold ring in its ear
        m = F.main(main, 'felt')
        mb.add(sphere(0.11, 16, 8), m, loc=(0, 0, 0.2), scale=(0.9, 1, 1.3))
        mb.add(sphere(0.085, 14, 7), m, loc=(0, -0.02, 0.37))
        mb.add(sphere(0.05, 10, 5), F.main('white', 'felt'), loc=(0, -0.07, 0.37), scale=(1, 0.5, 0.8))
        mb.add(tube([Vector((0, -0.08, 0.37)), Vector((0, -0.13, 0.35)), Vector((0, -0.12, 0.3))], [0.03, 0.022, 0.006], 6), F.main('ink', 'gloss'))
        for sx in (-1, 1):
            mb.add(sphere(0.018, 8, 4), F.main('white', 'gloss'), loc=(sx * 0.05, -0.06, 0.39))
            mb.add(sphere(0.01, 6, 3), F.dark('ink', 'gloss'), loc=(sx * 0.055, -0.07, 0.395))
            mb.add(cyl(0.012, 0.08, 6, z0=0.0), F.main('grey', 'felt'), loc=(sx * 0.035, 0, 0.01))
        for k, (dx, c) in enumerate(((-0.03, main), (0.0, third), (0.03, second))):
            mb.add(tube([Vector((dx, 0.06, 0.14)), Vector((dx * 1.5, 0.16, 0.07)), Vector((dx * 2, 0.27, 0.03))], [0.025, 0.018, 0.005], 6), F.main(c, 'felt'))
        mb.add(torus(0.018, 0.005, 10, 4), F.gold(), loc=(0.085, 0.0, 0.35), rot=(0, R(90), 0))
        pet = I.mover(mb, 'Pet', (0, 0, 0.0), (0, 0, 0), hop(0.04, 4, 0.1))
        # its wings flap (Wing_L / Wing_R, like the butterfly's): each hinged at its shoulder and riding the body's hop,
        # folded at rest just as before, lifting out to the side and back 8 times an Idle
        for side, sx in (('L', -1), ('R', 1)):
            w = [Vector((sx * 0.08, 0.0, 0.3)), Vector((sx * 0.11, 0.03, 0.18)), Vector((sx * 0.08, 0.07, 0.04))]
            hinge = Vector((sx * 0.04, 0.0, 0.3))  # the wing's top (its x halved by the flattening)
            mbw = MB()
            mbw.add(tube(w, [0.05, 0.045, 0.02], 8), F.main(second, 'felt'), loc=-hinge, scale=(0.5, 1, 1))
            mbw.add(tube([p + Vector((sx * 0.012, 0.012, -0.02)) for p in w], [0.035, 0.03, 0.012], 6), F.main(third, 'felt'),
                    loc=-hinge, scale=(0.5, 1, 1))

            def fn(u, sx=sx):
                a = 70 * (0.5 - 0.5 * math.cos(2 * math.pi * 8 * u))  # 0 at rest: the folded wing of the icon
                return ((0, 0, 0), Quaternion((0, 1, 0), R(-sx * a)), (1, 1, 1))
            I.mover(mbw, f'Wing_{side}', hinge, (0, 0, 0), fn).parent = pet
        return
    if kind == 'penguin':
        # a penguin pal: a round black body with a white front, an orange beak and feet, flippers, a red scarf and bobble hat
        m = F.main(main, 'felt')
        mb.add(sphere(0.14, 16, 8), m, loc=(0, 0, 0.17), scale=(1, 0.92, 1.2))
        mb.add(sphere(0.115, 16, 8), F.main(second, 'felt'), loc=(0, -0.045, 0.16), scale=(1, 0.65, 1.15))
        mb.add(sphere(0.1, 16, 8), m, loc=(0, 0, 0.36))
        mb.add(sphere(0.078, 14, 7), F.main(second, 'felt'), loc=(0, -0.04, 0.35), scale=(1, 0.75, 0.85))
        mb.add(cone(0.024, 0.06, 8), F.main('orange', 'gloss'), loc=(0, -0.085, 0.335), rot=(R(90), 0, 0))
        for sx in (-1, 1):
            mb.add(sphere(0.045, 10, 5), F.main('orange', 'felt'), loc=(sx * 0.055, -0.05, 0.015), scale=(0.8, 1.3, 0.35))
            mb.add(sphere(0.06, 10, 5), m, loc=(sx * 0.135, 0.0, 0.18), rot=(0, R(sx * 20), 0), scale=(0.35, 0.7, 1.2))
        sc = F.main(third, 'yarn')
        mb.add(torus(0.088, 0.024, 18, 6), sc, loc=(0, 0, 0.275))
        mb.add(tube([Vector((0.05, -0.07, 0.27)), Vector((0.07, -0.1, 0.22)), Vector((0.065, -0.11, 0.17))], 0.02, 6), sc, scale=(1, 0.6, 1))
        mb.add(dome(0.085, 0.08, 16, 5), sc, loc=(0, 0.005, 0.405))
        mb.add(torus(0.084, 0.016, 16, 5), F.main(second, 'yarn'), loc=(0, 0.005, 0.41))
        mb.add(sphere(0.03, 8, 4), F.main(second, 'fur'), loc=(0, 0.005, 0.5))
        face_on(mb, 0, -0.088, 0.39, 0.014, 0.032, mouth=False)
        I.mover(mb, 'Pet', (0, 0, 0.0), (0, 0, 0), hop(0.04, 4, 0.1))
        return
    if kind == 'cloud':
        for k, (x, z, r_) in enumerate(((0, 0.0, 0.16), (-0.15, -0.03, 0.11), (0.15, -0.03, 0.12), (-0.07, 0.1, 0.11), (0.08, 0.1, 0.12), (0.0, -0.08, 0.12))):
            mb.add(sphere(r_, 14, 7), F.main(main, 'cotton'), loc=(x, 0, z))
        face_on(mb, 0, -0.15, 0.02, 0.035, 0.05)
        for k in range(3):
            mb.add(cyl(0.008, 0.06, 6), mat_('glass', 'sky'), loc=(-0.08 + 0.08 * k, 0, -0.22 - 0.03 * (k % 2)))
        I.mover(mb, 'Pet', (0, 0, 0.95), (0, 0, 0), bob(0.04, 1, roll=3))
        return
    if kind == 'sprout':
        b = F.main(main, 'gloss')
        mb.add(sphere(0.15, 16, 8), b, loc=(0, 0, 0.14), scale=(1, 1, 0.95))
        mb.add(tube([Vector((0, 0, 0.27)), Vector((0.01, 0, 0.34)), Vector((0.0, 0, 0.38))], 0.012, 6), F.main('green', 'gloss'))
        for sx in (-1, 1):
            leaf = [(0, 0), (0.06, 0.04), (0.12, 0.02), (0.06, -0.02)]
            mb.add(slab([(sx * x, z) for x, z in (leaf if sx > 0 else leaf[::-1])], 0.012), F.main('leaf', 'gloss'), loc=(0, 0, 0.37), rot=(0, R(-sx * 20), 0))
        face_on(mb, 0, -0.145, 0.15, 0.035, 0.05)
        for sx in (-1, 1):
            mb.add(sphere(0.035, 8, 4), b, loc=(sx * 0.07, -0.03, 0.01), scale=(1.2, 1.4, 0.6))
        I.mover(mb, 'Pet', (0, 0, 0), (0, 0, 0), hop(0.06, 4, 0.12))
        return
    if kind == 'toadstool':
        mb.add(lathe([(0.0, 0.0), (0.1, 0.0), (0.09, 0.08), (0.075, 0.2), (0.0, 0.2)], 16), F.main('cream', 'gloss'))
        cap = lathe([(0.0, 0.18), (0.22, 0.17), (0.24, 0.2), (0.2, 0.28), (0.12, 0.33), (0.0, 0.35)], 20)
        mb.add(cap, F.main(main, 'gloss'))
        for k in range(7):
            a = 2.39996 * k
            rr = 0.08 + 0.1 * ((k * 0.618) % 1)
            mb.add(sphere(0.025, 8, 4), F.main('white', 'gloss'), loc=(rr * math.cos(a), rr * math.sin(a), 0.35 - 0.6 * (rr / 0.24) ** 2 * 0.17), scale=(1, 1, 0.4))
        face_on(mb, 0, -0.085, 0.11, 0.025, 0.035)
        I.mover(mb, 'Pet', (0, 0, 0), (0, 0, 0), hop(0.05, 4, 0.14))
        return
    if kind == 'jelly':
        jm = mat_('jelly', main)
        mb.add(dome(0.18, 0.16, 20, 6), jm, loc=(0, 0, 0.0))
        mb.add(torus(0.17, 0.02, 20, 4), jm, loc=(0, 0, 0.0))
        mb.add(sphere(0.07, 10, 5), F.glow(second, 1.2), loc=(0, 0, 0.06))
        for k in range(7):
            a = 2 * math.pi * k / 7
            r_ = 0.12
            pts = [Vector((r_ * math.cos(a), r_ * math.sin(a), 0.0)) + Vector((0.02 * math.sin(i + k), 0.02 * math.cos(i + k), -0.07 * i)) for i in range(5)]
            mb.add(tube(pts, [0.02, 0.018, 0.015, 0.01, 0.005], 5), jm if k % 2 else F.glow(second, 1.0))
        face_on(mb, 0, -0.15, 0.08, 0.035, 0.05)
        I.mover(mb, 'Pet', (0, 0, 0.85), (0, 0, 0), bob(0.06, 2, sq=0.12))
        return
    if kind == 'fox':
        p = F.main(main, 'paper')
        w = F.main('white', 'paper')
        mb.add(slab([(-0.12, 0.0), (0.12, 0.0), (0.08, 0.16), (-0.08, 0.16)], 0.12, bevel=0.0), p, loc=(0, 0.02, 0.06), smooth=False)
        head = [(-0.1, 0.0), (0.1, 0.0), (0.0, -0.1)]
        mb.add(slab([(-0.1, 0.06), (0.1, 0.06), (0.0, -0.08)], 0.1), p, loc=(0, -0.08, 0.24), smooth=False)
        mb.add(slab([(-0.05, 0.0), (0.05, 0.0), (0.0, -0.07)], 0.102), w, loc=(0, -0.08, 0.22), smooth=False)
        for sx in (-1, 1):
            mb.add(slab([(0, 0), (0.05, 0), (0.025, 0.08)], 0.02), p, loc=(sx * 0.06 - 0.025, -0.08, 0.3), smooth=False)
            mb.add(sphere(0.012, 6, 3), F.dark('ink'), loc=(sx * 0.035, -0.135, 0.27))
        mb.add(sphere(0.012, 6, 3), F.dark('ink'), loc=(0, -0.14, 0.17))
        tail = [(0.0, 0.0), (0.18, 0.06), (0.32, 0.2), (0.36, 0.34), (0.28, 0.3), (0.2, 0.2), (0.06, 0.1)]
        mb.add(slab(tail, 0.08), p, loc=(0.08, 0.12, 0.08), rot=(0, 0, R(-70)), smooth=False)
        mb.add(slab([(0.28, 0.3), (0.36, 0.34), (0.38, 0.44), (0.3, 0.38)], 0.082), w, loc=(0.08, 0.12, 0.08), rot=(0, 0, R(-70)), smooth=False)
        I.mover(mb, 'Pet', (0, 0, 0), (0, 0, 0), hop(0.06, 4, 0.1))
        return
    if kind == 'boat':
        hullm = F.main(main, 'holo')
        bm = lathe([(0.0, 0.0), (0.16, 0.0), (0.22, 0.08), (0.24, 0.14), (0.0, 0.14)], 20)
        for v in bm.verts:
            v.co.y *= 1.7
            if v.co.y < 0:
                v.co.x *= 1 - 0.5 * min(1, -v.co.y / 0.4)
        mb.add(bm, hullm)
        mb.add(torus(0.23, 0.02, 24, 5), F.main(second, 'holo'), loc=(0, 0, 0.14), scale=(1, 1.7, 1))
        mb.add(cyl(0.012, 0.42, 8, z0=0.0), F.metal('silver'), loc=(0, 0.05, 0.14))
        sail = [(0.0, 0.0), (0.0, 0.36), (0.24, 0.04)]
        mb.add(slab(sail, 0.012), F.main('white', 'gloss'), loc=(0.012, 0.05, 0.16), rot=(0, 0, R(90)))
        mb.add(slab(S_pts(), 0.016), F.glow('lime', 1.4), loc=(0.02, 0.05, 0.25), rot=(0, 0, R(90)), scale=(0.12, 1, 0.12))
        prof = [(u * 0.07, v * 0.2) for u, v in [(0, 0), (0.6, 0.0), (1.0, 0.15), (1.0, 0.45), (0.8, 0.75), (0.45, 0.95), (0, 1)]]
        mb.add(lathe(prof, 14), F.main('lime', 'gloss'), loc=(0, -0.12, 0.13))
        mb.add(lathe([(0.0, 0.17), (0.04, 0.17), (0.0, 0.2)], 12), F.main('magenta', 'gloss'), loc=(0, -0.12, 0.13))
        eyes_pair(mb, 0, -0.19, 0.24, 0.018, 0.025)
        water = MB().add(cyl(0.32, 0.01, 24), M('Glass_Water', '#5ff0ff', rough=0.05, alpha=0.45))
        for k in range(3):
            water.add(torus(0.2 + 0.05 * k, 0.008, 24, 3), F.glow('aqua', 0.8), loc=(0, 0, 0.01))
        I.node(water, 'Water')
        I.mover(mb, 'Pet', (0, 0, 0.0), (0, 0, 0), sway((1, 0, 0), 6, 2))
        return
    raise KeyError(kind)


def backdrop(I, main='navy', second='kraft'):
    """Launch Day: a cardboard stage set behind the Sendling, a painted night sky, paper stars, a cardboard
    rocket lifting off its pad in a puff of cotton smoke, standing on cardboard braces."""
    F = I.F
    mb = MB()
    W, H = 2.6, 2.1
    card = F.main(second, 'card')
    sky = F.main(main, 'card')
    panel = rrect_pts(W, H, 0.12, 3)
    mb.add(slab(panel, 0.05), card, loc=(0, 0.02, H / 2 + 0.05))
    mb.add(slab([(x * 0.96, z * 0.95) for x, z in panel], 0.055), sky, loc=(0, 0.02, H / 2 + 0.05))
    for k in range(14):
        x = -1.1 + 2.2 * ((k * 0.618) % 1)
        z = 0.75 + 1.25 * ((k * 0.381 + 0.17) % 1)
        s = 0.05 + 0.04 * ((k * 7) % 3)
        mb.add(slab(star_pts(5, s, s * 0.45), 0.012), F.main('lemon' if k % 3 else 'white', 'paper'), loc=(x, -0.01, z))
    mb.add(slab(circle_pts(0.22, 20), 0.012), F.main('butter', 'paper'), loc=(-0.85, -0.012, 1.75))
    mb.add(slab(circle_pts(0.19, 20), 0.014), sky, loc=(-0.77, -0.014, 1.8))
    rk = [(0, 0.55), (0.12, 0.35), (0.14, -0.2), (0.3, -0.42), (0.3, -0.55), (0.12, -0.42), (-0.12, -0.42), (-0.3, -0.55), (-0.3, -0.42), (-0.14, -0.2), (-0.12, 0.35)]
    rz = 1.15
    mb.add(slab(rk, 0.04), F.main('white', 'card'), loc=(0.45, -0.03, rz), scale=(1.1, 1, 1.1))
    mb.add(slab(rk[:3] + [(0.0, 0.25)] + rk[-2:], 0.045), F.main('red', 'card'), loc=(0.45, -0.032, rz + 0.08), scale=(1.1, 1, 1.1))
    mb.add(slab(circle_pts(0.07, 14), 0.05), F.main('sky', 'paper'), loc=(0.45, -0.034, rz + 0.12))
    mb.add(slab(S_pts(), 0.05), F.main('lime', 'paper'), loc=(0.45, -0.034, rz - 0.15), scale=(0.18, 1, 0.18))
    fl = [(0, -0.1), (0.12, 0.1), (0.05, 0.06), (0.0, 0.2), (-0.05, 0.06), (-0.12, 0.1)]
    mb.add(slab([(x, -z) for x, z in fl], 0.04), F.main('orange', 'paper'), loc=(0.45, -0.03, rz - 0.62), scale=(1.4, 1, 1.6))
    mb.add(slab([(x, -z) for x, z in fl], 0.045), F.main('yellow', 'paper'), loc=(0.45, -0.032, rz - 0.58), scale=(0.8, 1, 0.9))
    for k in range(9):
        a = math.pi * k / 8
        mb.add(sphere(0.13 + 0.03 * (k % 2), 10, 5), F.main('white', 'cotton'), loc=(0.45 + 0.55 * math.cos(a), -0.08, 0.32 + 0.12 * math.sin(a)), scale=(1, 0.5, 0.8))
    mb.add(box(0.9, 0.3, 0.12, bevel=0.02), F.main('grey', 'card'), loc=(0.45, -0.2, 0.06))
    for k in range(5):
        mb.add(box(0.06, 0.32, 0.03), F.main('yellow', 'card'), loc=(0.1 + 0.18 * k, -0.2, 0.125))
    for sx in (-1, 1):
        mb.add(slab([(0, 0), (0.5, 0), (0.0, 1.0)], 0.04), card, loc=(sx * 0.9, 0.3, 0.0), rot=(0, 0, R(90)))
    for k in range(6):
        x = -1.2 + 0.48 * k
        mb.add(slab([(-0.16, 0), (0.16, 0), (0.0, -0.18)], 0.03), F.main(['red', 'yellow', 'royal', 'green', 'magenta', 'orange'][k], 'paper'), loc=(x, -0.035, H + 0.0))
    mb.add(tube([Vector((-1.25, -0.04, H + 0.02)), Vector((0, -0.06, H - 0.08)), Vector((1.25, -0.04, H + 0.02))], 0.008, 4), F.main('white', 'cloth'))
    I.node(mb)


def snowy_night(I, main='navy', second='kraft'):
    """Snowy Night: a cardboard stage set behind the Sendling, a painted winter night, paper snowflakes and a moon,
    a lit Christmas tree with presents round it and two little pines, a cotton snowdrift, standing on cardboard braces."""
    F = I.F
    mb = MB()
    W, H = 2.6, 2.1
    card = F.main(second, 'card')
    sky = F.main(main, 'card')
    panel = rrect_pts(W, H, 0.12, 3)
    mb.add(slab(panel, 0.05), card, loc=(0, 0.02, H / 2 + 0.05))
    mb.add(slab([(x * 0.96, z * 0.95) for x, z in panel], 0.055), sky, loc=(0, 0.02, H / 2 + 0.05))
    for k in range(16):
        x = -1.1 + 2.2 * ((k * 0.618) % 1)
        z = 0.85 + 1.15 * ((k * 0.381 + 0.17) % 1)
        s = 0.05 + 0.035 * ((k * 7) % 3)
        flake = [((0.5 if j % 4 == 0 else 0.3 if j % 2 == 0 else 0.16) * s * 2 * math.cos(2 * math.pi * j / 24), (0.5 if j % 4 == 0 else 0.3 if j % 2 == 0 else 0.16) * s * 2 * math.sin(2 * math.pi * j / 24)) for j in range(24)]
        mb.add(slab(flake, 0.012), F.main('white', 'paper'), loc=(x, -0.01, z))
    mb.add(slab(circle_pts(0.2, 20), 0.012), F.main('butter', 'paper'), loc=(0.85, -0.012, 1.78))
    mb.add(slab(circle_pts(0.17, 20), 0.014), sky, loc=(0.92, -0.014, 1.83))
    # the tree: three tiers of card, baubles, a star
    green = F.main('leaf', 'card')
    for k, (w, z0, h) in enumerate(((0.62, 0.35, 0.5), (0.48, 0.7, 0.42), (0.32, 1.0, 0.36))):
        mb.add(slab([(-w, 0), (w, 0), (0, h)], 0.04), green, loc=(0.25, -0.03 - 0.005 * k, z0))
    mb.add(box(0.12, 0.04, 0.12), F.main('brown', 'card'), loc=(0.25, -0.03, 0.3))
    for k in range(12):
        a, t = 2.4 * k, (k + 0.5) / 12
        z = 0.42 + 0.85 * t
        x = 0.25 + (0.5 - 0.38 * t) * math.sin(a) * 0.8
        mb.add(sphere(0.035, 8, 4), F.main(['red', 'yellow', 'royal', 'magenta', 'white'][k % 5], 'gloss'), loc=(x, -0.07, z), scale=(1, 0.5, 1))
    mb.add(slab(star_pts(5, 0.1, 0.045), 0.03), F.glow('yellow', 1.4) if F.tier >= 3 else F.main('yellow', 'paper'), loc=(0.25, -0.07, 1.4))
    for k, x in enumerate((-0.15, 0.12, 0.6)):
        mb.add(box(0.14, 0.1, 0.12, bevel=0.01), F.main(['red', 'royal', 'magenta'][k], 'paper'), loc=(x, -0.12, 0.38))
        mb.add(box(0.03, 0.105, 0.125), F.main('yellow', 'satin'), loc=(x, -0.12, 0.38))
    # two little pines
    for x in (-0.85, -0.55):
        for k, (w, z0, h) in enumerate(((0.2, 0.32, 0.26), (0.15, 0.5, 0.22), (0.1, 0.66, 0.18))):
            mb.add(slab([(-w, 0), (w, 0), (0, h)], 0.03), F.main('jade', 'card'), loc=(x, -0.025, z0))
    # the snowdrift along the foot
    for k in range(11):
        a = math.pi * k / 10
        mb.add(sphere(0.14 + 0.03 * (k % 2), 10, 5), F.main('snow', 'cotton'), loc=(-1.2 + 0.24 * k, -0.08, 0.3 + 0.04 * math.sin(a * 3)), scale=(1, 0.5, 0.7))
    mb.add(box(2.5, 0.3, 0.12, bevel=0.02), F.main('white', 'card'), loc=(0, -0.2, 0.06))
    for sx in (-1, 1):
        mb.add(slab([(0, 0), (0.5, 0), (0.0, 1.0)], 0.04), card, loc=(sx * 0.9, 0.3, 0.0), rot=(0, 0, R(90)))
    I.node(mb)


def northern_lights(I, main='ink', second='kraft'):
    """Northern Lights: a cardboard stage set behind the Sendling, a polar night with glowing ribbons of aurora, paper
    stars, snow-capped card mountains, snowy pines and a cotton snowdrift, standing on cardboard braces."""
    F = I.F
    mb = MB()
    W, H = 2.6, 2.1
    card = F.main(second, 'card')
    sky = F.main(main, 'card')
    panel = rrect_pts(W, H, 0.12, 3)
    mb.add(slab(panel, 0.05), card, loc=(0, 0.02, H / 2 + 0.05))
    mb.add(slab([(x * 0.96, z * 0.95) for x, z in panel], 0.055), sky, loc=(0, 0.02, H / 2 + 0.05))
    for k in range(18):
        x = -1.15 + 2.3 * ((k * 0.618) % 1)
        z = 1.25 + 0.8 * ((k * 0.381 + 0.17) % 1)
        s = 0.025 + 0.02 * ((k * 7) % 3)
        mb.add(slab(star_pts(4, s, s * 0.4), 0.012), F.main('white', 'paper'), loc=(x, -0.01, z))
    # the aurora: three wavy ribbons, brightest at the top edge
    for k, (col, z0, amp, w) in enumerate((('lime', 1.55, 0.14, 0.2), ('aqua', 1.36, 0.12, 0.16), ('magenta', 1.72, 0.09, 0.12))):
        top = [(-1.18 + 2.36 * j / 24, z0 + amp * math.sin(j / 24 * 7.0 + k * 1.7) + 0.05 * math.sin(j / 24 * 17.0 + k)) for j in range(25)]
        bot = [(x, z - w - 0.06 * math.sin(i * 0.9 + k)) for i, (x, z) in enumerate(top)][::-1]
        mb.add(slab(top + bot, 0.012), F.glow(col, 0.9) if F.tier >= 3 else F.main(col, 'paper'), loc=(0, -0.012 - 0.002 * k, 0))
    # the mountains, their snow caps
    for x, w, h in ((-0.75, 0.75, 0.95), (0.55, 0.85, 1.1), (-0.05, 0.6, 0.75)):
        mb.add(slab([(-w, 0), (w, 0), (0, h)], 0.03), F.main('lavender', 'card'), loc=(x, -0.02, 0.3))
        mb.add(slab([(-w * 0.32, h * 0.68), (-w * 0.12, h * 0.6), (0, h * 0.66), (w * 0.14, h * 0.58), (w * 0.32, h * 0.68), (0, h)], 0.035), F.main('snow', 'card'), loc=(x, -0.024, 0.3))
    # snowy pines
    for x, sc in ((-1.0, 1.0), (-0.78, 0.75), (0.95, 0.9), (0.72, 0.7)):
        for k, (w, z0, h) in enumerate(((0.2, 0.32, 0.26), (0.15, 0.5, 0.22), (0.1, 0.66, 0.18))):
            mb.add(slab([(-w * sc, 0), (w * sc, 0), (0, h * sc)], 0.03), F.main('jade', 'card'), loc=(x, -0.04, 0.3 + (z0 - 0.3) * sc))
            mb.add(slab([(-w * sc * 0.6, h * sc * 0.55), (w * sc * 0.6, h * sc * 0.55), (0, h * sc)], 0.034), F.main('snow', 'card'), loc=(x, -0.042, 0.3 + (z0 - 0.3) * sc))
    # the snowdrift along the foot
    for k in range(11):
        a = math.pi * k / 10
        mb.add(sphere(0.14 + 0.03 * (k % 2), 10, 5), F.main('snow', 'cotton'), loc=(-1.2 + 0.24 * k, -0.08, 0.3 + 0.04 * math.sin(a * 3)), scale=(1, 0.5, 0.7))
    mb.add(box(2.5, 0.3, 0.12, bevel=0.02), F.main('white', 'card'), loc=(0, -0.2, 0.06))
    for sx in (-1, 1):
        mb.add(slab([(0, 0), (0.5, 0), (0.0, 1.0)], 0.04), card, loc=(sx * 0.9, 0.3, 0.0), rot=(0, 0, R(90)))
    I.node(mb)
