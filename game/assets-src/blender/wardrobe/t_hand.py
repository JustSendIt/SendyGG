# Hand slot templates (Attach_Hand_R / Attach_Hand_L: the centre of the mitten, radius 0.135, turned upright at
# rest). A held item's grip is at the origin: a handle runs up through the mitten, a ball or a cup sits in it
# (centred a little above it). Items stand up (+Z) and face the front (-Y). Either hand takes the same model.
from wkit import *
from t_body import gear_pts, controller_pts, bang_pts, flame_pts, rocket_pts

HAND_R = 0.135


def handle(mb, mtl, z0=-0.2, z1=0.25, r=0.03, knob=None, segs=10):
    mb.add(cyl(r, z1 - z0, seg(segs), z0=z0, bevel=r * 0.4), mtl)
    if knob:
        mb.add(sphere(r * 1.6, seg(10), seg(5)), knob, loc=(0, 0, z0))


def vessel(mb, prof, mtl, segs=20):
    mb.add(lathe(prof, seg(segs)), mtl)


def liquid_top(mb, r, z, mtl, segs=20):
    mb.add(cyl(r, 0.01, seg(segs), z0=z - 0.005), mtl)


def straw(mb, mtl, base, top, stripe=None):
    mb.add(tube([Vector(base), Vector(top)], 0.014, 6), mtl)
    if stripe:
        d = Vector(top) - Vector(base)
        for k in range(1, 5):
            p = Vector(base) + d * (k / 5)
            mb.add(torus(0.0145, 0.004, 8, 3), stripe, loc=p, rot=Vector((0, 0, 1)).rotation_difference(d.normalized()).to_euler())


def bubbles_up(mb, mtl, at, n=4, r=0.018, spread=0.05):
    for k in range(n):
        mb.add(sphere(r * (1 - 0.15 * k), 8, 4), mtl, loc=Vector(at) + Vector((spread * math.sin(k * 2.1), 0, 0.04 * k)))


def steam(mb, at, n=3, h=0.2):
    st = M('Glass_Steam', '#ffffff', rough=0.6, alpha=0.5)
    for j in range(n):
        x = (j - (n - 1) / 2) * 0.05
        pts = [Vector((at[0] + x + 0.025 * math.sin(7 * t + 2 * j), at[1], at[2] + h * t)) for t in [i / 7 for i in range(8)]]
        mb.add(tube(pts, [0.012, 0.016, 0.017, 0.016, 0.014, 0.011, 0.007, 0.003], 6), st)


def front_slab(mb, pts, size, depth, mtl, loc, bevel=0.0, rot=0.0):
    c, s = math.cos(R(rot)), math.sin(R(rot))
    P = [((x * c - z * s) * (size if isinstance(size, (int, float)) else size[0]), (x * s + z * c) * (size if isinstance(size, (int, float)) else size[1])) for x, z in pts]
    mb.add(slab(P, depth, bevel=bevel), mtl, loc=loc)


# ================================================================ drinks and things in the hand
def drink(I, kind='cup', main='white', liquid='orange', second='red', glass_=False):
    F = I.F
    mb = MB()
    cup = F.glass('ice') if glass_ else F.main(main, None if F.tier >= 2 else ('plastic' if F.tier == 1 else 'paper'))
    liq = mat_('jelly', liquid) if glass_ else F.main(liquid, 'gloss')
    if kind == 'mug':
        vessel(mb, [(0.0, -0.08), (0.11, -0.08), (0.12, -0.07), (0.125, 0.14), (0.105, 0.14), (0.1, 0.12), (0.0, 0.12)], F.main(main, 'ceramic'))
        liquid_top(mb, 0.103, 0.115, F.main(liquid, 'gloss'))
        mb.add(torus(0.06, 0.02, 16, 6), F.main(main, 'ceramic'), loc=(0.135, 0, 0.03), rot=(R(90), 0, 0))
        if second == 'sendy':
            p = (0, -0.124, 0.03)
            for sx in (-1, 1):
                mb.add(sphere(0.022, 10, 5), F.main('white', 'gloss'), loc=(sx * 0.035, -0.122, 0.06), scale=(1, 0.5, 1.2))
                mb.add(sphere(0.011, 8, 4), F.dark('ink', 'gloss'), loc=(sx * 0.035, -0.134, 0.055))
            mb.add(sphere(0.045, 12, 6), F.dark('ink', 'gloss'), loc=(0, -0.118, 0.0), scale=(1, 0.3, 0.6))
            mb.add(cyl(0.126, 0.04, 20, z0=0.1), F.main('magenta', 'ceramic'))
            mb.add(cyl(0.126, 0.02, 20, z0=-0.06), F.main('magenta', 'ceramic'))
            vessel(mb, [(0.0, -0.08), (0.11, -0.08), (0.12, -0.07), (0.125, 0.14), (0.105, 0.14), (0.1, 0.12), (0.0, 0.12)], F.main('lime', 'ceramic'))
        else:
            if second == 'marsh':
                # hot cocoa: marshmallows bobbing on top
                for k, (x, y) in enumerate(((0.04, 0.02), (-0.035, 0.035), (0.0, -0.045), (-0.045, -0.03))):
                    mb.add(box(0.038, 0.038, 0.032, bevel=0.01), F.main('white', 'cotton'), loc=(x, y, 0.122), rot=(0, 0, R(25 * k)))
            steam(mb, (0, 0, 0.14))
    elif kind == 'cup':
        vessel(mb, [(0.0, -0.1), (0.075, -0.1), (0.1, 0.14), (0.0, 0.14)], cup)
        mb.add(torus(0.1, 0.012, 20, 4), cup, loc=(0, 0, 0.14))
        mb.add(cyl(0.103, 0.06, 20, z0=-0.02, r2=0.1), F.main(second, 'paper'))
        mb.add(dome(0.1, 0.04, 20, 4), F.main('white', 'plastic'), loc=(0, 0, 0.15))
        straw(mb, F.main(second, 'plastic'), (0.02, 0, 0.17), (0.06, -0.02, 0.32))
    elif kind == 'fizz':
        vessel(mb, [(0.0, -0.1), (0.08, -0.1), (0.105, 0.15), (0.0, 0.15)], F.main(main, 'gloss'))
        mb.add(dome(0.105, 0.045, 20, 4), F.glass('ice'), loc=(0, 0, 0.15))
        straw(mb, F.main('lime', 'gloss'), (0.0, 0, 0.17), (0.04, -0.02, 0.34), F.main('white', 'gloss'))
        front_slab(mb, [(0, 0.5), (0.18, 0.1), (0.18, -0.35), (0.35, -0.5), (-0.35, -0.5), (-0.18, -0.35), (-0.18, 0.1)], 0.12, 0.012, F.main('white', 'gloss'), (0, -0.1, 0.03))
        bubbles_up(mb, F.glow('lime', 0.8), (0.0, 0.0, 0.22), 3, 0.015, 0.03)
    elif kind == 'bottle':
        vessel(mb, [(0.0, -0.12), (0.075, -0.12), (0.08, -0.1), (0.08, 0.1), (0.04, 0.18), (0.03, 0.26), (0.0, 0.26)], F.glass(main, 'tinted') if glass_ else F.main(main, 'gloss'))
        mb.add(cyl(0.083, 0.08, 20, z0=-0.04), F.main(second, 'paper'))
        mb.add(cyl(0.035, 0.03, 12, z0=0.25, bevel=0.008), F.main('red', 'gloss'))
        bubbles_up(mb, F.glass('white'), (0, 0, 0.29), 4, 0.016, 0.03)
    elif kind == 'jug':
        vessel(mb, [(0.0, -0.14), (0.13, -0.14), (0.14, -0.12), (0.15, 0.08), (0.11, 0.18), (0.07, 0.22), (0.0, 0.22)], F.glass('ice'))
        mb.add(cyl(0.135, 0.18, 20, z0=-0.13), mat_('jelly', liquid))
        mb.add(torus(0.08, 0.025, 16, 6, arc=R(200), a0=R(-100)), F.main(main, 'gloss'), loc=(0.15, 0, 0.05), rot=(R(90), 0, 0))
        mb.add(cyl(0.075, 0.04, 16, z0=0.21, bevel=0.01), F.main(main, 'gloss'))
        mb.add(cone(0.03, 0.06, 8), F.main(main, 'gloss'), loc=(-0.08, -0.04, 0.2), rot=(0, R(-60), 0))
    elif kind == 'baby':
        vessel(mb, [(0.0, -0.12), (0.07, -0.12), (0.075, -0.1), (0.075, 0.1), (0.0, 0.1)], F.glass('ice'))
        mb.add(cyl(0.07, 0.15, 16, z0=-0.11), mat_('jelly', liquid))
        mb.add(cyl(0.08, 0.05, 16, z0=0.1, bevel=0.01), F.main(second, 'gloss'))
        mb.add(lathe([(0.0, 0.15), (0.05, 0.15), (0.03, 0.2), (0.025, 0.24), (0.0, 0.26)], 16), F.main('peach', 'rubber'))
        for z in (-0.06, 0.0, 0.06):
            mb.add(box(0.03, 0.01, 0.005), F.main(second, 'plastic'), loc=(0, -0.077, z))
    elif kind == 'squeeze':
        vessel(mb, [(0.0, -0.13), (0.07, -0.13), (0.08, -0.1), (0.07, 0.0), (0.08, 0.1), (0.075, 0.13), (0.0, 0.13)], F.main(main, 'plastic'))
        mb.add(cyl(0.08, 0.05, 16, z0=-0.02), F.main(second, 'plastic'))
        mb.add(lathe([(0.0, 0.13), (0.045, 0.13), (0.03, 0.18), (0.012, 0.22), (0.0, 0.22)], 12), F.main('white', 'plastic'))
    elif kind == 'shake':
        vessel(mb, [(0.0, -0.13), (0.06, -0.13), (0.065, -0.11), (0.1, 0.15), (0.0, 0.15)], F.glass('ice'))
        mb.add(lathe([(0.0, -0.11), (0.06, -0.11), (0.092, 0.13), (0.0, 0.13)], 20), mat_('jelly', liquid))
        for k, (r_, z_) in enumerate(((0.09, 0.17), (0.07, 0.22), (0.045, 0.26))):
            mb.add(sphere(r_, 14, 7), F.main('white', 'gloss'), loc=(0, 0, z_), scale=(1, 1, 0.7))
        mb.add(sphere(0.03, 10, 5), F.main('cherry', 'gloss'), loc=(0, 0, 0.3))
        straw(mb, F.main(second, 'gloss'), (0.03, 0, 0.1), (0.08, -0.03, 0.38), F.main('white', 'gloss'))
        if F.tier >= 4:
            for k in range(5):
                mb.add(box(0.012, 0.012, 0.03), F.main(['yellow', 'cyan', 'magenta', 'lime', 'orange'][k], 'gloss'), loc=(0.05 * math.cos(k * 1.3), 0.05 * math.sin(k * 1.3), 0.2 + 0.01 * k), rot=(k, k * 2, 0))
    elif kind == 'mocktail':
        vessel(mb, [(0.0, -0.15), (0.06, -0.15), (0.015, -0.13), (0.015, 0.02), (0.13, 0.17), (0.0, 0.17)], F.glass('ice'))
        mb.add(lathe([(0.0, 0.04), (0.11, 0.155), (0.0, 0.155)], 20), mat_('jelly', liquid))
        mb.add(cyl(0.05, 0.012, 16, z0=-0.006), F.main('lime', 'gloss'), loc=(0.12, 0, 0.17), rot=(R(90), 0, 0))
        mb.add(cyl(0.006, 0.2, 6), F.main('wood', 'wood'), loc=(-0.05, 0, 0.12), rot=(0, R(-20), 0))
        um = F.main(second, 'paper')
        mb.add(cone(0.1, 0.05, 8), um, loc=(-0.12, 0, 0.31), rot=(0, R(-20), 0), smooth=False)
    elif kind == 'coconut':
        mb.add(sphere(0.13, 18, 9), F.main('brown', 'fur'), loc=(0, 0, 0.03), scale=(1, 1, 0.9))
        mb.add(cyl(0.11, 0.01, 18), F.main('cream'), loc=(0, 0, 0.13))
        straw(mb, F.main(second, 'plastic'), (0.02, 0, 0.12), (0.06, -0.02, 0.3), F.main('white', 'plastic'))
        mb.add(cyl(0.006, 0.18, 6), F.main('wood', 'wood'), loc=(-0.05, 0, 0.12), rot=(0, R(-25), 0))
        mb.add(cone(0.09, 0.045, 8), F.main('pink', 'paper'), loc=(-0.13, 0, 0.28), rot=(0, R(-25), 0), smooth=False)
    elif kind == 'glass':
        vessel(mb, [(0.0, -0.12), (0.08, -0.12), (0.09, 0.14), (0.0, 0.14)], F.glass('ice'))
        mb.add(lathe([(0.0, -0.11), (0.075, -0.11), (0.084, 0.09), (0.0, 0.09)], 18), mat_('jelly', liquid))
        for k in range(5):
            mb.add(sphere(0.03, 10, 5), F.main(second, 'gloss'), loc=(0.09 + 0.03 * math.cos(k * 1.2), -0.05, 0.16 + 0.025 * (k % 3)))
        mb.add(slab([(0, 0), (0.05, 0.04), (0.02, 0.07)], 0.01), F.main('green', 'gloss'), loc=(0.1, -0.05, 0.22))
    elif kind == 'juicebox':
        mb.add(box(0.15, 0.1, 0.22, bevel=0.012), F.main(main, 'card'), loc=(0, 0, 0.05))
        front_slab(mb, circle_pts(0.5, 14), 0.08, 0.012, F.main('red', 'gloss'), (0, -0.054, 0.06))
        mb.add(slab([(0, 0), (0.03, 0.03), (0.0, 0.05)], 0.01), F.main('green', 'card'), loc=(0.01, -0.055, 0.1))
        straw(mb, F.main('white', 'plastic'), (0.04, 0, 0.16), (0.05, 0, 0.27))
        mb.add(tube([Vector((0.05, 0, 0.27)), Vector((0.07, -0.02, 0.3))], 0.014, 6), F.main('white', 'plastic'))
    elif kind == 'milkcup':
        vessel(mb, [(0.0, -0.08), (0.1, -0.08), (0.11, 0.12), (0.095, 0.12), (0.09, 0.1), (0.0, 0.1)], F.main(main, 'ceramic'))
        liquid_top(mb, 0.093, 0.095, F.main('white', 'gloss'))
        mb.add(torus(0.05, 0.016, 12, 5), F.main(main, 'ceramic'), loc=(0.12, 0, 0.02), rot=(R(90), 0, 0))
        front_slab(mb, star_pts(5, 0.5, 0.22), 0.06, 0.01, F.main(second, 'gloss'), (0, -0.105, 0.02))
        steam(mb, (0, 0, 0.12))
    I.node(mb)


def ball(I, kind='bouncy', main='red', second='white', third='yellow'):
    F = I.F
    mb = MB()
    zc = 0.13
    if kind == 'globe':
        # a snow globe: a wooden base in the mitten, a glass ball, a little tree and its star inside, snow in the water
        mb.add(cyl(0.1, 0.07, 20, r2=0.085, z0=-0.01, bevel=0.01), F.main(second, 'wood'))
        mb.add(torus(0.088, 0.008, 20, 4), F.metal('gold'), loc=(0, 0, 0.06))
        mb.add(sphere(0.12, 22, 11), mat_('glass', 'sky'), loc=(0, 0, 0.17))
        mb.add(cyl(0.075, 0.02, 16, z0=0.06), F.main('snow', 'cotton'))
        mb.add(cone(0.05, 0.12, 12, z0=0.08), F.main(main, 'gloss'))
        mb.add(slab(star_pts(5, 0.022, 0.01), 0.008), F.glow('yellow', 1.4), loc=(0, 0, 0.205), rot=(R(90), 0, 0))
        for k in range(9):
            a, z = 2.4 * k, 0.11 + 0.012 * k
            mb.add(sphere(0.008, 6, 3), F.main('white', 'gloss'), loc=(0.07 * math.cos(a), 0.07 * math.sin(a), z))
        I.node(mb)
        return
    if kind == 'balloon':
        mb.add(sphere(0.15, 18, 9), mat_('jelly', main), loc=(0, 0, 0.2), scale=(1, 1, 1.15))
        mb.add(cone(0.03, 0.04, 10), mat_('jelly', main), loc=(0, 0, 0.03))
        mb.add(torus(0.02, 0.008, 10, 4), F.main(main, 'rubber'), loc=(0, 0, 0.03))
        mb.add(sphere(0.03, 8, 4), F.glow('white', 0.6), loc=(-0.06, -0.12, 0.27))
    elif kind == 'snowball':
        bm = sphere(0.14, 16, 8)
        for v in bm.verts:
            d = v.co.normalized()
            v.co *= 1 + 0.06 * math.sin(5 * d.x + 2) * math.cos(4 * d.z)
        mb.add(bm, F.main('snow', 'cotton'), loc=(0, 0, zc))
        for k in range(5):
            mb.add(sphere(0.03, 6, 3), F.main('white', 'cotton'), loc=(0.12 * math.cos(k * 1.3), 0.12 * math.sin(k * 1.3), zc + 0.05 * math.sin(k)))
    elif kind == 'bouncy':
        mb.add(sphere(0.14, 18, 9), F.main(main, 'gloss'), loc=(0, 0, zc))
        for k in range(3):
            mb.add(torus(0.141, 0.018, 24, 4), F.main([second, third, second][k], 'gloss'), loc=(0, 0, zc), rot=(R(90), R(60 * k), 0))
    elif kind == 'sparkler':
        mb.add(sphere(0.12, 16, 8), F.glow(main, 0.9), loc=(0, 0, zc))
        for k in range(14):
            a = 2.39996 * k
            zz = 1 - 2 * (k + 0.5) / 14
            rr = math.sqrt(1 - zz * zz)
            d = Vector((rr * math.cos(a), rr * math.sin(a), zz))
            q = Vector((0, 0, 1)).rotation_difference(d)
            mb.add(cone(0.02, 0.11, 5), F.glow([second, third][k % 2], 2.0), loc=Vector((0, 0, zc)) + d * 0.11, rot=q.to_euler())
    elif kind == 'riceball':
        tri = [(0.0, 0.17), (0.15, -0.08), (0.12, -0.12), (-0.12, -0.12), (-0.15, -0.08)]
        mb.add(slab(tri, 0.12, bevel=0.05, segs=2), F.main('white', 'cotton'), loc=(0, 0, 0.1))
        mb.add(box(0.13, 0.13, 0.09), F.main('forest', 'paper'), loc=(0, 0, 0.0))
        mb.add(sphere(0.025, 8, 4), F.main('red', 'gloss'), loc=(0, -0.07, 0.15))
    elif kind == 'cube':
        s_ = 0.075
        cols = [main, second, third, 'magenta', 'cyan', 'lime']
        for i in range(2):
            for j in range(2):
                for k in range(2):
                    c = cols[(i + 2 * j + k * 3) % len(cols)]
                    mb.add(box(s_ * 0.96, s_ * 0.96, s_ * 0.96, bevel=0.01, segs=1), F.glow(c, 0.8) if F.tier >= 5 else F.main(c, 'gloss'),
                           loc=((i - 0.5) * s_, (j - 0.5) * s_, zc + (k - 0.5) * s_))
        mb.add(box(s_ * 1.9, s_ * 1.9, s_ * 1.9), F.dark('ink', 'gloss'), loc=(0, 0, zc))
        I.node(mb, rot=(R(18), R(20), R(30)))
        return
    elif kind == 'diamond':
        mb.add(gem(0.15, 0.06, 0.18, 10), F.gem(main), loc=(0, 0, 0.2), rot=(0, 0, 0))
        mb.add(sphere(0.02, 6, 3), F.glow('white', 2.0), loc=(-0.06, -0.1, 0.24))
    elif kind == 'egg':
        mb.add(sphere(0.12, 18, 9), F.gold() if F.tier >= 2 else F.main(main, 'gloss'), loc=(0, 0, 0.16), scale=(1, 1, 1.3))
        for k in range(6):
            mb.add(slab(star_pts(4, 0.025, 0.008), 0.008), F.gem('dia') if F.tier >= 2 else F.main(second), loc=(0.12 * math.cos(k), -0.08 + 0.0, 0.1 + 0.03 * k), rot=(0, 0, 0))
        mb.add(torus(0.12, 0.012, 20, 4), F.main(second, 'gloss'), loc=(0, 0, 0.16))
    elif kind in ('coin', 'bigcoin', 'token', 'choc'):
        r_ = {'coin': 0.13, 'bigcoin': 0.2, 'token': 0.11, 'choc': 0.12}[kind]
        rim = F.gold() if kind != 'choc' else F.main('gold', 'tin')
        face = F.main(main, 'gloss' if kind != 'choc' else 'gloss')
        mb.add(cyl(r_, 0.035, 24, z0=-0.0175, bevel=0.01), rim, loc=(0, 0, r_ * 0.9), rot=(R(90), 0, 0))
        mb.add(cyl(r_ * 0.82, 0.04, 24, z0=-0.02), face, loc=(0, 0, r_ * 0.9), rot=(R(90), 0, 0))
        if kind == 'bigcoin':
            front_slab(mb, S_pts(), r_ * 1.3, 0.012, F.main('lime', 'gloss') if F.tier < 2 else F.glow('lime', 1.2), (0, -0.026, r_ * 0.9))
        elif kind == 'token':
            front_slab(mb, star_pts(5, 0.5, 0.22), r_ * 0.9, 0.012, F.main(second, 'gloss'), (0, -0.026, r_ * 0.9))
        elif kind == 'choc':
            mb.add(cyl(r_ * 0.6, 0.044, 20, z0=-0.022), F.main('chocolate', 'gloss'), loc=(0.0, 0.0, r_ * 0.9), rot=(R(90), 0, 0))
            mb.add(slab([(0.0, 0.0), (r_ * 0.5, r_ * 0.3), (r_ * 0.8, -0.0), (r_ * 0.5, -r_ * 0.5)], 0.045), F.main('chocolate', 'gloss'), loc=(r_ * 0.2, 0, r_ * 0.9))
        else:
            front_slab(mb, diamond_pts(), r_ * 0.9, 0.012, F.main(second, 'gloss'), (0, -0.026, r_ * 0.9))
    elif kind == 'ring':
        mb.add(torus(0.07, 0.02, 20, 8), F.main(main, 'plastic'), loc=(0, 0, 0.05), rot=(R(90), 0, 0))
        mb.add(gem(0.08, 0.04, 0.08, 8), mat_('jelly', second), loc=(0, 0, 0.17))
    I.node(mb)


# ================================================================ things on a handle
def tool(I, kind, main='red', second='wood', third='silver', glow_=None):
    F = I.F
    mb = MB()
    if kind == 'candycane':
        # a candy cane: the grip through the mitten, the crook over the top, red stripes wound round the white
        crook = [Vector((0.07 - 0.07 * math.cos(math.pi * t), 0, 0.35 + 0.075 * math.sin(math.pi * t))) for t in [i / 10 for i in range(11)]]
        shaft = [Vector((0, 0, -0.2 + 0.05 * k)) for k in range(11)] + crook + [Vector((0.14, 0, 0.3))]
        mb.add(tube(shaft, 0.027, 10), F.main(second, 'gloss'))
        hel = [Vector((0.029 * math.cos(z * 42), 0.029 * math.sin(z * 42), z)) for z in [-0.19 + 0.006 * k for k in range(90)]]
        mb.add(tube(hel, 0.009, 5), F.main(main, 'gloss'))
        for t in (0.15, 0.35, 0.55, 0.75, 0.95):
            p0 = Vector((0.07 - 0.07 * math.cos(math.pi * t), 0, 0.35 + 0.075 * math.sin(math.pi * t)))
            d = Vector((math.sin(math.pi * t), 0, math.cos(math.pi * t)))
            mb.add(torus(0.028, 0.008, 12, 4), F.main(main, 'gloss'), loc=p0, rot=Vector((0, 0, 1)).rotation_difference(d).to_euler())
        I.node(mb)
        return
    if kind == 'lollipop':
        # a peppermint swirl lollipop: a white stick through the mitten, a round sweet of red and white swirls, a bow
        mb.add(cyl(0.016, 0.52, 10, z0=-0.2), F.main('white', 'plastic'))
        r0, zc, n = 0.17, 0.48, 8
        mb.add(slab(circle_pts(r0 + 0.012, 32), 0.05, bevel=0.012), F.main(second, 'gloss'), loc=(0, 0, zc))
        for k in range(n):
            a0, da = 2 * math.pi * k / n, math.pi / n
            edge = [(r0 * t * math.cos(a0 + 1.4 * t), r0 * t * math.sin(a0 + 1.4 * t)) for t in [j / 8 for j in range(9)]]
            rim = [(r0 * math.cos(a0 + 1.4 + da * j / 4), r0 * math.sin(a0 + 1.4 + da * j / 4)) for j in range(1, 5)]
            back = [(r0 * t * math.cos(a0 + da + 1.4 * t), r0 * t * math.sin(a0 + da + 1.4 * t)) for t in [j / 8 for j in range(8, 0, -1)]]
            mb.add(slab(edge + rim + back, 0.056), F.main(main, 'gloss'), loc=(0, 0, zc))
        for sx in (-1, 1):
            mb.add(torus(0.035, 0.011, 12, 6), F.main(third, 'satin'), loc=(sx * 0.035, 0, zc - r0 - 0.03), rot=(R(90), R(sx * 25), 0))
        mb.add(sphere(0.018, 8, 4), F.main(third, 'satin'), loc=(0, 0, zc - r0 - 0.03))
        I.node(mb)
        return
    wood = F.main(second, 'wood' if second in ('wood', 'woodD', 'brown') else ('foam' if 'foam' in I.it['name'].lower() else None))
    if kind in ('wand', 'starwand', 'witchwand'):
        L = 0.42
        mb.add(cyl(0.022, L, 10, z0=-0.12, r2=0.014), wood)
        if kind == 'wand':
            mb.add(sphere(0.025, 8, 4), F.main(main), loc=(0, 0, L - 0.12))
            for k in range(3):
                mb.add(slab([(0, 0), (0.05, 0.02), (0.02, 0.05)], 0.01), F.main('leaf', 'felt'), loc=(0.01, 0, 0.1 + 0.08 * k), rot=(0, R(60 * k), R(90 * k)))
        elif kind == 'starwand':
            mb.add(slab(star_pts(5, 0.13, 0.06), 0.04, bevel=0.012), F.glow(main, 1.4) if F.tier >= 3 else F.main(main, 'gloss'), loc=(0, 0, L - 0.04))
            for k in range(3):
                mb.add(tube([Vector((0, 0, L - 0.1)), Vector((0.04 * (k - 1), 0.02, L - 0.25)), Vector((0.06 * (k - 1), 0.01, L - 0.38))], 0.006, 4), F.main(['pink', 'cyan', 'yellow'][k], 'satin'))
        else:
            mb.add(cyl(0.024, 0.08, 10), F.main('black', 'gloss'), loc=(0, 0, -0.12))
            mb.add(sphere(0.06, 14, 7), F.glow(main, 1.4), loc=(0, 0, L - 0.08))
            for k in range(4):
                a = 2 * math.pi * k / 4
                mb.add(cone(0.015, 0.07, 5), F.trim('gold'), loc=(0.05 * math.cos(a), 0.05 * math.sin(a), L - 0.1), rot=(R(30) * math.sin(a), -R(30) * math.cos(a), 0))
        I.node(mb, rot=(0, R(-12), 0))
        return
    if kind in ('staff', 'charmstaff', 'sceptre'):
        L = 1.1 if kind != 'sceptre' else 0.6
        z0 = -0.45 if kind != 'sceptre' else -0.18
        mb.add(cyl(0.035, L, 12, z0=z0, bevel=0.012), wood)
        top = z0 + L
        if kind == 'staff':
            mb.add(torus(0.1, 0.022, 20, 6), F.gold(), loc=(0, 0, top + 0.06), rot=(R(90), 0, 0))
            mb.add(sphere(0.07, 14, 7), F.glow(main, 1.6), loc=(0, 0, top + 0.06))
            for k in range(3):
                a = 2 * math.pi * k / 3
                mb.add(cone(0.02, 0.12, 6), F.trim(third), loc=(0.05 * math.cos(a), 0.05 * math.sin(a), top - 0.04), rot=(R(-20) * math.sin(a), R(20) * math.cos(a), 0))
            mb.add(slab(gear_pts(), 0.03), F.gold(), loc=(0, 0, top - 0.06), scale=(0.18, 1, 0.18), rot=(R(90), 0, 0))
        elif kind == 'charmstaff':
            mb.add(slab(heart_pts(0.3, 18), 0.05, bevel=0.015), F.glow(main, 1.4), loc=(0, 0, top + 0.1))
            mb.add(torus(0.15, 0.015, 24, 4), F.gold(), loc=(0, 0, top + 0.1), rot=(R(90), 0, 0))
            for k in range(2):
                mb.add(slab([(0, 0), (0.12, 0.08), (0.1, -0.02)], 0.015), F.main('white', 'gloss'), loc=(0.1 * (1 if k else -1), 0, top + 0.12), scale=(1 if k else -1, 1, 1))
        else:
            mb.add(sphere(0.06, 14, 7), F.gold() if F.tier >= 3 else F.main('gold', 'gloss'), loc=(0, 0, top + 0.04))
            crown_r = 0.07
            for k in range(5):
                a = 2 * math.pi * k / 5
                mb.add(cone(0.02, 0.06, 6), F.main('gold', 'gloss'), loc=(crown_r * math.cos(a), crown_r * math.sin(a), top + 0.08))
            mb.add(gem(0.04, 0.02, 0.04, 6), F.main(main, 'gloss'), loc=(0, 0, top + 0.13))
            mb.add(torus(0.04, 0.012, 12, 4), F.main('gold', 'gloss'), loc=(0, 0, z0 + 0.1))
        I.node(mb)
        return
    if kind in ('axe', 'nightaxe', 'foamaxe', 'pickaxe', 'hammer', 'thunderhammer', 'cracker', 'rake', 'cleaver', 'saw', 'hook', 'brush', 'setsquare'):
        L = {'axe': 0.7, 'nightaxe': 0.7, 'foamaxe': 0.62, 'pickaxe': 0.6, 'hammer': 0.45, 'thunderhammer': 0.55, 'cracker': 0.42, 'rake': 0.95, 'cleaver': 0.32, 'saw': 0.3, 'hook': 0.25, 'brush': 0.5, 'setsquare': 0.0}[kind]
        z0 = -0.15
        if L:
            mb.add(cyl(0.03 if kind != 'brush' else 0.022, L, 10, z0=z0, bevel=0.01), wood)
        top = z0 + L
        hm = F.main(main, 'foam' if kind == 'foamaxe' else None)
        if kind in ('axe', 'nightaxe', 'foamaxe'):
            blade = [(0.0, 0.1), (0.1, 0.16), (0.24, 0.2), (0.28, 0.0), (0.24, -0.2), (0.1, -0.12), (0.0, -0.08)]
            mb.add(slab(blade, 0.04, bevel=0.012), hm, loc=(0.02, 0, top - 0.1))
            if kind != 'foamaxe':
                mb.add(slab(mirror_pts(blade[:4] + [(0.0, 0.0)])[:], 0.04, bevel=0.012), hm, loc=(-0.02, 0, top - 0.1), scale=(0.7, 1, 0.7))
                mb.add(box(0.06, 0.06, 0.2, bevel=0.015), F.main(third, 'gloss'), loc=(0, 0, top - 0.1))
                edge = [Vector((0.02 + 0.28 * math.cos(t) * 1.0, -0.0, top - 0.1 + 0.2 * math.sin(t))) for t in [R(-60 + 120 * k / 8) for k in range(9)]]
                mb.add(tube(edge, 0.012, 5), F.glow(glow_ or 'cyan', 1.6) if glow_ else F.trim(third))
                mb.add(cone(0.035, 0.12, 8), F.main(third, 'gloss'), loc=(0, 0, top), rot=(0, 0, 0))
                fins = [(0, 0), (0.08, -0.06), (0.08, -0.12), (0.0, -0.06)]
                for sx in (-1, 1):
                    mb.add(slab(fins, 0.02), F.main('red' if kind == 'axe' else 'violet', 'gloss'), loc=(sx * 0.03, 0, z0 + 0.05), scale=(sx, 1, 1))
            else:
                mb.add(box(0.05, 0.05, 0.2, bevel=0.02), hm, loc=(0, 0, top - 0.1))
        elif kind == 'pickaxe':
            arc = [Vector((0.3 * math.sin(t), 0, top - 0.02 + 0.06 * math.cos(t) - 0.06)) for t in [R(-80 + 160 * k / 10) for k in range(11)]]
            mb.add(tube(arc, [0.012, 0.025, 0.035, 0.04, 0.045, 0.045, 0.045, 0.04, 0.035, 0.025, 0.012], 8), F.main(main, 'gloss' if F.tier >= 2 else 'plastic'))
        elif kind in ('hammer', 'thunderhammer', 'cracker'):
            w = {'hammer': 0.22, 'thunderhammer': 0.3, 'cracker': 0.2}[kind]
            r_ = {'hammer': 0.06, 'thunderhammer': 0.09, 'cracker': 0.055}[kind]
            mb.add(cyl(r_, w, 16, z0=-w / 2, bevel=0.02), hm, loc=(0, 0, top), rot=(0, R(90), 0))
            mb.add(cyl(r_ * 1.05, 0.03, 16, z0=-0.015), F.main(third, 'gloss'), loc=(w / 2 - 0.01, 0, top), rot=(0, R(90), 0))
            mb.add(cyl(r_ * 1.05, 0.03, 16, z0=-0.015), F.main(third, 'gloss'), loc=(-w / 2 + 0.01, 0, top), rot=(0, R(90), 0))
            if kind == 'thunderhammer':
                mb.add(slab(bolt_pts(0.16), 0.02, bevel=0.005), F.main('yellow', 'gloss'), loc=(0, -r_ - 0.005, top))
                mb.add(torus(0.035, 0.01, 12, 4), F.main('yellow', 'gloss'), loc=(0, 0, z0 + 0.02))
            if kind == 'cracker':
                mb.add(sphere(0.05, 10, 5), F.main('cream', 'gloss'), loc=(0.18, -0.02, top + 0.02), scale=(1, 1, 1.25))
                mb.add(tube([Vector((0.15, -0.065, top + 0.05)), Vector((0.18, -0.07, top + 0.02)), Vector((0.2, -0.065, top + 0.06))], 0.005, 3), F.dark('ink'))
        elif kind == 'rake':
            mb.add(box(0.36, 0.04, 0.05, bevel=0.012), hm, loc=(0, 0, top))
            for k in range(7):
                mb.add(cyl(0.012, 0.1, 6, r2=0.006), hm, loc=(-0.16 + 0.0533 * k, -0.02, top - 0.11))
        elif kind == 'cleaver':
            mb.add(slab(rrect_pts(0.26, 0.2, 0.03), 0.025, bevel=0.006), F.main(main, 'gloss'), loc=(0.06, 0, top + 0.06))
            mb.add(cyl(0.02, 0.026, 12, z0=-0.013), F.dark('ink'), loc=(0.14, 0, top + 0.12), rot=(R(90), 0, 0))
        elif kind == 'saw':
            blade = [(0.0, 0.05), (0.42, 0.04)] + [(0.42 - 0.035 * k - (0.0175 if j else 0), -0.02 - (0.025 if j else 0)) for k in range(12) for j in (0, 1)] + [(0.0, -0.04)]
            mb.add(slab(blade, 0.015), F.main(third, 'tin'), loc=(0.02, 0, top + 0.02))
            mb.add(slab(rrect_pts(0.12, 0.16, 0.04), 0.04, bevel=0.012), F.main(main, 'plastic'), loc=(-0.02, 0, top - 0.04))
        elif kind == 'hook':
            arc = [Vector((0.07 * math.sin(t) + 0.07, 0, top + 0.05 + 0.08 * math.cos(t) + 0.04)) for t in [R(-180 + 200 * k / 10) for k in range(11)]]
            mb.add(tube([Vector((0, 0, top - 0.02)), Vector((0, 0, top + 0.06))] + arc[::-1][:1], 0.018, 6), F.main(third, 'tin'))
            arc = [Vector((0.07 - 0.07 * math.cos(t), 0, top + 0.06 + 0.07 * math.sin(t))) for t in [R(0 + 220 * k / 10) for k in range(11)]]
            mb.add(tube([Vector((0, 0, top - 0.02))] + arc, [0.02] * 6 + [0.018, 0.016, 0.014, 0.01, 0.008, 0.004], 6), F.main(third, 'gloss'))
            mb.add(cyl(0.08, 0.04, 16, z0=-0.02, bevel=0.01), F.main(main, 'plastic'), loc=(0, 0, top - 0.04))
        elif kind == 'brush':
            mb.add(cyl(0.028, 0.05, 10), F.metal('silver'), loc=(0, 0, top))
            mb.add(lathe([(0.0, top + 0.05), (0.035, top + 0.05), (0.04, top + 0.1), (0.0, top + 0.16)], 10), F.main('tan', 'fur'))
            mb.add(lathe([(0.0, top + 0.12), (0.032, top + 0.12), (0.0, top + 0.17)], 10), F.main(main, 'gloss'))
        elif kind == 'setsquare':
            tri = [(-0.05, -0.12), (0.4, -0.12), (-0.05, 0.36)]
            inner = [(0.02, -0.06), (0.22, -0.06), (0.02, 0.15)]
            mb.add(slab(tri, 0.02), mat_('tinted', main), loc=(0, 0, 0.02))
            mb.add(slab(inner, 0.024), F.glass('ice'), loc=(0, 0, 0.02))
            for k in range(8):
                mb.add(box(0.005, 0.026, 0.03 if k % 2 else 0.05), F.dark('ink'), loc=(-0.0 + 0.05 * k, 0, -0.08), rot=(0, 0, 0))
        I.node(mb, rot=(0, R(-8), 0))
        return
    if kind == 'spyglass':
        # a captain's telescope, drawn out: three brass tubes stepping down, leather on the barrel, glass at the ends
        for k, (r_, L, z) in enumerate(((0.05, 0.3, -0.12), (0.042, 0.22, 0.16), (0.034, 0.18, 0.36))):
            mb.add(cyl(r_, L, 16, z0=z, bevel=0.006), F.main(main, 'gloss') if k else F.main(second, 'cloth'))
            mb.add(torus(r_ + 0.004, 0.008, 16, 4), F.gold(), loc=(0, 0, z + L))
        mb.add(cyl(0.046, 0.01, 16, z0=-0.13), mat_('glass', 'sky'))
        mb.add(cyl(0.03, 0.01, 16, z0=0.54), mat_('glass', 'sky'))
        I.node(mb, rot=(R(-70), 0, 0))
        return
    if kind == 'map':
        # an old treasure map, half unrolled: parchment between two rolls, a dotted path and a red X
        mb.add(box(0.3, 0.006, 0.24, bevel=0.002), F.main(main, 'paper'), loc=(0, 0, 0.12))
        for z in (0.0, 0.24):
            mb.add(cyl(0.022, 0.32, 10, z0=-0.16), F.main(main, 'paper'), loc=(0, 0, z), rot=(0, R(90), 0))
        for k in range(6):
            mb.add(box(0.018, 0.008, 0.008), F.dark('ink'), loc=(-0.1 + 0.035 * k, -0.005, 0.06 + 0.02 * math.sin(k)))
        for a in (45, -45):
            mb.add(box(0.06, 0.008, 0.012), F.main(second, 'gloss'), loc=(0.1, -0.006, 0.16), rot=(0, R(a), 0))
        I.node(mb, rot=(R(-30), 0, 0))
        return
    if kind == 'pocketwatch':
        # an Edwardian pocket watch, open: a gold case and lid, the white dial, its hands, the bow and a length of chain
        mb.add(cyl(0.09, 0.03, 24, z0=-0.015, bevel=0.008), F.gold(), rot=(R(90), 0, 0))
        mb.add(cyl(0.078, 0.004, 24, z0=0.0), F.main(second, 'ceramic'), loc=(0, -0.017, 0), rot=(R(90), 0, 0))
        mb.add(box(0.006, 0.004, 0.06), F.dark('ink'), loc=(0, -0.021, 0.025))
        mb.add(box(0.045, 0.004, 0.006), F.dark('ink'), loc=(0.02, -0.021, 0.0))
        mb.add(cyl(0.09, 0.012, 24, z0=-0.006), F.gold(), loc=(0, 0.03, 0.09), rot=(R(150), 0, 0))
        mb.add(torus(0.02, 0.006, 10, 4), F.gold(), loc=(0, 0, 0.11), rot=(0, R(90), 0))
        mb.add(tube([Vector((0, 0, 0.13)), Vector((0.05, 0.0, 0.2)), Vector((0.03, 0.0, 0.3))], 0.007, 4), F.gold())
        I.node(mb, rot=(R(-20), 0, 0))
        return
    if kind == 'binoculars':
        # naval binoculars: two barrels on a hinge, rubber eyecups, the strap's loops
        for sx in (-1, 1):
            mb.add(cyl(0.045, 0.2, 16, z0=-0.1, bevel=0.01), F.main(main, 'rubber'), loc=(sx * 0.055, 0, 0.0))
            mb.add(cyl(0.05, 0.05, 16, z0=0.1), F.main(second, 'chrome'), loc=(sx * 0.055, 0, 0.0))
            mb.add(cyl(0.035, 0.02, 12, z0=-0.13), F.dark('ink'), loc=(sx * 0.055, 0, 0.0))
            mb.add(cyl(0.042, 0.004, 14, z0=0.15), mat_('glass', 'sky'), loc=(sx * 0.055, 0, 0.0))
            mb.add(torus(0.012, 0.004, 8, 4), F.main(second, 'chrome'), loc=(sx * 0.1, 0, 0.08))
        mb.add(box(0.06, 0.03, 0.12, bevel=0.008), F.main(second, 'chrome'), loc=(0, 0, 0.02))
        I.node(mb, rot=(R(-60), 0, 0))
        return
    if kind == 'compass':
        # a submarine's brass compass: a gimballed bowl, the card under glass, the lubber line
        mb.add(cyl(0.1, 0.05, 24, z0=-0.025, bevel=0.01), F.main(main, 'gloss'), rot=(R(90), 0, 0))
        mb.add(cyl(0.085, 0.004, 24, z0=0.0), F.main(second, 'ceramic'), loc=(0, -0.026, 0), rot=(R(90), 0, 0))
        mb.add(slab([(-0.012, 0.0), (0.012, 0.0), (0.0, 0.07)], 0.004), F.main('red', 'gloss'), loc=(0, -0.03, 0))
        mb.add(slab([(-0.012, 0.0), (0.012, 0.0), (0.0, -0.07)], 0.004), F.dark('ink'), loc=(0, -0.03, 0))
        mb.add(cyl(0.088, 0.006, 24, z0=0.0), mat_('glass', 'sky'), loc=(0, -0.032, 0), rot=(R(90), 0, 0))
        mb.add(torus(0.115, 0.01, 24, 4), F.main(main, 'gloss'), rot=(0, 0, 0))
        I.node(mb, rot=(R(-20), 0, 0))
        return
    if kind == 'cutlass':
        # a pirate's cutlass: a wrapped grip, a gold basket guard round the hand, a broad curved blade
        mb.add(cyl(0.028, 0.17, 10, z0=-0.1, bevel=0.01), F.main(second, 'cloth'))
        for k in range(4):
            mb.add(torus(0.03, 0.006, 10, 4), F.gold(), loc=(0, 0, -0.08 + 0.045 * k))
        mb.add(sphere(0.04, 10, 5), F.gold(), loc=(0, 0, -0.12))
        guard = [Vector((0.0, 0, 0.08)), Vector((-0.08, 0, 0.06)), Vector((-0.1, 0, -0.04)), Vector((-0.05, 0, -0.11))]
        mb.add(tube(guard, 0.014, 6), F.gold())
        mb.add(box(0.2, 0.05, 0.035, bevel=0.012), F.gold(), loc=(0, 0, 0.09))
        pts = [Vector((0.0 + 0.09 * t * t, 0, 0.11 + 0.62 * t)) for t in [k / 12 for k in range(13)]]
        mb.add(tube(pts, [0.04] * 10 + [0.032, 0.02, 0.004], 4), F.main(main, 'chrome'), scale=(1, 0.35, 1))
        mb.add(tube([p + Vector((-0.026, 0, 0)) for p in pts[:11]], 0.006, 4), F.main(third, 'chrome'))
        I.node(mb, rot=(0, R(-10), 0))
        return
    if kind == 'trident':
        # a sea king's trident: a long shaft, a gold collar, three barbed prongs, a pearl at the heart
        mb.add(cyl(0.03, 1.05, 12, z0=-0.45, bevel=0.01), F.main(second, 'chrome'))
        top = 0.6
        mb.add(torus(0.045, 0.016, 14, 5), F.gold(), loc=(0, 0, top - 0.02))
        mb.add(cyl(0.1, 0.035, 14, z0=top, bevel=0.01), F.gold(), scale=(1, 0.45, 1))
        for x, h in ((-0.085, 0.24), (0.0, 0.32), (0.085, 0.24)):
            curve = [Vector((x * 0.7, 0, top + 0.03)), Vector((x, 0, top + 0.1)), Vector((x, 0, top + h))]
            mb.add(tube(curve, 0.018, 6), F.gold())
            mb.add(cone(0.032, 0.09, 6), F.gold(), loc=(x, 0, top + h + 0.04))
            mb.add(cone(0.018, 0.05, 4), F.gold(), loc=(x - 0.02 * (1 if x >= 0 else -1), 0, top + h - 0.02), rot=(0, R(150 if x >= 0 else -150), 0))
        mb.add(sphere(0.035, 12, 6), F.glow(main, 1.8) if F.tier >= 4 else F.main(main, 'gloss'), loc=(0, -0.02, top + 0.05))
        I.node(mb, rot=(0, R(-6), 0))
        return
    if kind in ('sword', 'katana'):
        if kind == 'sword':
            mb.add(cyl(0.03, 0.18, 10, z0=-0.1, bevel=0.01), F.main('brown', 'foam'))
            mb.add(sphere(0.045, 10, 5), F.gold(), loc=(0, 0, -0.12))
            mb.add(box(0.28, 0.06, 0.05, bevel=0.02), F.gold(), loc=(0, 0, 0.1))
            blade = [(-0.055, 0.0), (0.055, 0.0), (0.055, 0.6), (0.0, 0.72), (-0.055, 0.6)]
            mb.add(slab(blade, 0.035, bevel=0.012), F.main(main, 'foam'), loc=(0, 0, 0.12))
            mb.add(slab([(-0.012, 0.0), (0.012, 0.0), (0.012, 0.55), (-0.012, 0.55)], 0.04), F.glow(glow_ or 'cyan', 1.6), loc=(0, 0, 0.15))
            mb.add(gem(0.03, 0.012, 0.03, 6), F.gem('sapphire'), loc=(0, -0.035, 0.1), rot=(R(-90), 0, 0))
        else:
            mb.add(cyl(0.028, 0.26, 10, z0=-0.13, bevel=0.01), F.main('ink', 'cloth'))
            for k in range(5):
                mb.add(box(0.06, 0.06, 0.012), F.main('white', 'cloth'), loc=(0, 0, -0.1 + 0.05 * k), rot=(0, 0, R(45)))
            mb.add(cyl(0.07, 0.02, 14, z0=-0.01, bevel=0.006), F.gold(), loc=(0, 0, 0.13))
            blade = [(Vector((0.012 * math.sin(t * 3), 0, 0.0)), t) for t in [k / 10 for k in range(11)]]
            pts = [Vector((0.06 * t * t, 0, 0.14 + 0.78 * t)) for t in [k / 10 for k in range(11)]]
            mb.add(tube(pts, [0.035] * 9 + [0.025, 0.006], 4), F.main(main, 'foam'))
            mb.add(tube([p + Vector((-0.02, 0, 0)) for p in pts], 0.008, 4), F.glow(glow_ or 'white', 1.4) if F.tier >= 4 else F.main('white', 'foam'))
        I.node(mb, rot=(0, R(-10), 0))
        return
    if kind == 'glowstick':
        mb.add(cyl(0.035, 0.42, 12, z0=-0.15, bevel=0.03), F.glow(main, 2.0))
        mb.add(cyl(0.038, 0.04, 12, z0=0.27, bevel=0.01), F.main('white', 'plastic'))
        mb.add(torus(0.025, 0.006, 10, 3), F.main('white', 'plastic'), loc=(0, 0, 0.33), rot=(R(90), 0, 0))
        I.node(mb, rot=(0, R(-12), 0))
        return
    raise KeyError(kind)


def sign(I, board='rrect', glyph_=None, main='white', second='red', third='black', post='wood', w=0.5, h=0.34, flag=False, cloth=None, n_stripes=0, left=False):
    """A sign on a stick, or a flag on a pole: the board faces the front."""
    F = I.F
    mb = MB()
    L = 0.75 if not flag else 1.05
    z0 = -0.2
    pm = F.main(post, 'wood' if post in ('wood', 'woodD') else 'gloss')
    mb.add(cyl(0.025, L, 10, z0=z0, bevel=0.01), pm)
    top = z0 + L
    if flag:
        mb.add(sphere(0.04, 10, 5), F.gold() if F.tier >= 2 else F.main('gold', 'gloss'), loc=(0, 0, top + 0.02))
        rows, cols_ = 4, 8
        bm = bmesh.new()
        grid = []
        for i in range(rows + 1):
            row = []
            for j in range(cols_ + 1):
                u, v = j / cols_, i / rows
                x = 0.03 + w * u
                y = 0.04 * math.sin(u * 5.0) * u
                z = top - 0.04 - h * (1 - v)
                row.append(bm.verts.new((x, y, z)))
            grid.append(row)
        for i in range(rows):
            for j in range(cols_):
                f = bm.faces.new((grid[i][j], grid[i][j + 1], grid[i + 1][j + 1], grid[i + 1][j]))
                f.smooth = True
                f.material_index = (i * n_stripes // rows) % 2 if n_stripes else 0
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
        bmesh.ops.solidify(bm, geom=bm.faces[:], thickness=0.012)
        for f in bm.faces:
            f.smooth = True
        multi_add(mb, bm, [F.main(main, cloth or 'cloth'), F.main(second, cloth or 'cloth')])
        if glyph_:
            gm = F.main(third, 'plastic') if F.tier < 3 else F.glow(third, 1.2)
            if glyph_ == 'sunset':
                mb.add(slab([(0.12 * math.cos(t), 0.12 * math.sin(t)) for t in [R(180 * k / 10) for k in range(11)]], 0.02), F.main('yellow', 'gloss'), loc=(0.03 + w / 2, -0.03, top - 0.04 - h * 0.62))
            else:
                mb.add(slab(scale_pts(glyph(glyph_), h * 0.6), 0.02), gm, loc=(0.03 + w / 2, 0.035 * math.sin(2.5) * 0.5 - 0.02, top - 0.04 - h / 2))
        I.node(mb, rot=(0, 0, R(20)))
        return
    shape = {'rrect': rrect_pts(w, h, 0.05), 'arrow': [(-w / 2, -h / 3), (w / 4, -h / 3), (w / 4, -h / 2), (w / 2, 0), (w / 4, h / 2), (w / 4, h / 3), (-w / 2, h / 3)],
             'circle': circle_pts(h / 2, 22), 'oct': poly_pts(8, h / 2, 22.5)}[board]
    zc = top + h / 2 - 0.04
    mb.add(slab(shape, 0.04, bevel=0.012), F.main(main, 'card' if F.tier < 2 else 'gloss'), loc=(0, 0, zc))
    mb.add(slab([(x * 0.9, z * 0.86) for x, z in shape], 0.045), F.main(second, 'card' if F.tier < 2 else 'gloss'), loc=(0, 0, zc))
    if glyph_:
        gm = F.main(third, 'plastic') if F.tier < 3 else F.glow(third, 1.4)
        if glyph_ == 'oops':
            mb.add(slab(bang_pts(), 0.05), gm, loc=(0.1, 0, zc + 0.03), scale=(0.35, 1, 0.35))
            mb.add(slab(circle_pts(0.03, 10), 0.05), gm, loc=(0.1, 0, zc - 0.11))
            mb.add(slab(circle_pts(0.07, 14), 0.05), gm, loc=(-0.1, 0, zc))
            mb.add(slab(circle_pts(0.04, 12), 0.052), F.main(second, 'gloss'), loc=(-0.1, 0, zc))
        elif glyph_ == 'soldout':
            for k in range(3):
                mb.add(box(w * 0.7, 0.05, 0.03), gm, loc=(0, 0, zc + 0.08 - 0.08 * k))
            mb.add(box(w * 0.95, 0.055, 0.05), F.main('red', 'gloss'), loc=(0, 0, zc), rot=(0, R(-24), 0))
        elif glyph_ == 'fast':
            for k in range(2):
                mb.add(slab([(0, 0.08), (0.07, 0.0), (0, -0.08), (-0.03, -0.08), (0.04, 0.0), (-0.03, 0.08)], 0.05), gm, loc=(-0.05 + 0.09 * k, 0, zc))
        elif glyph_ == 'vote':
            mb.add(slab(rrect_pts(0.16, 0.16, 0.02), 0.05), F.main('white', 'gloss'), loc=(0, 0, zc))
            mb.add(slab(scale_pts(tick_pts(), 0.2), 0.055), gm, loc=(0.01, 0, zc + 0.01))
        else:
            mb.add(slab(scale_pts(glyph(glyph_), h * 0.6), 0.05), gm, loc=(0, 0, zc))
    I.node(mb, rot=(0, R(-6 if not left else 6), 0))


def shield(I, kind='round', main='red', second='white', third='royal', mark='star', mark_col='white'):
    F = I.F
    mb = MB()
    if kind == 'round':
        rings = [(0.32, main), (0.25, second), (0.18, main), (0.12, third)]
        for k, (r_, c) in enumerate(rings):
            mb.add(cyl(r_, 0.04 + 0.008 * k, 28, z0=-0.02 - 0.004 * k, bevel=0.01), F.main(c, 'gloss' if F.tier >= 1 else 'plastic'), loc=(0, -0.04 - 0.004 * k, 0.12), rot=(R(90), 0, 0))
        mb.add(slab(scale_pts(glyph(mark), 0.2), 0.02), F.main(mark_col, 'gloss'), loc=(0, -0.075, 0.12))
    else:
        sh = [(-0.3, 0.32), (0.3, 0.32), (0.3, 0.02), (0.18, -0.24), (0.0, -0.38), (-0.18, -0.24), (-0.3, 0.02)]
        mb.add(slab(sh, 0.05, bevel=0.015), F.metal(main) if F.tier < 4 else F.main(main, 'chrome'), loc=(0, -0.05, 0.12))
        mb.add(slab([(x * 0.86, z * 0.86) for x, z in sh], 0.055), F.main(second, 'gloss'), loc=(0, -0.05, 0.12))
        mb.add(slab(plus_pts(0.3), 0.06), F.gold(), loc=(0, -0.05, 0.14), scale=(0.36, 1, 0.42))
        pipe(mb, [Vector((x, -0.05, z + 0.12)) for x, z in sh + [sh[0]]], 0.018, F.gold())
    mb.add(box(0.04, 0.08, 0.16, bevel=0.015), F.dark('charcoal'), loc=(0, 0.0, 0.0))
    I.node(mb)


def gadget(I, kind, main='red', second='white', third='yellow'):
    """Everything else that is held: phones, plushes, pillows, toys, a purse, a guitar."""
    F = I.F
    mb = MB()
    P = lambda c, st=None: F.main(c, st)
    if kind == 'bell':
        # a jingle bell: a round bell with a slot round its waist and a clapper under its lip, on a ribbon bow
        g = F.gold() if F.tier >= 1 else F.main(main, 'satin')
        mb.add(sphere(0.105, 18, 9), g, loc=(0, 0, 0.15))
        mb.add(torus(0.104, 0.01, 24, 4), F.dark('cocoa', 'satin'), loc=(0, 0, 0.14))
        mb.add(slab(rrect_pts(0.02, 0.07, 0.008, 2), 0.02), F.dark('cocoa', 'satin'), loc=(0, -0.1, 0.09))
        mb.add(sphere(0.022, 8, 4), F.dark('cocoa', 'satin'), loc=(0, -0.085, 0.065))
        mb.add(cyl(0.022, 0.035, 10, z0=0.245), g)
        rib = F.main(second, 'satin')
        for sx in (-1, 1):
            mb.add(torus(0.04, 0.013, 12, 6), rib, loc=(sx * 0.04, 0, 0.3), rot=(R(90), R(sx * 25), 0))
            mb.add(tube([Vector((0, -0.005, 0.29)), Vector((sx * 0.035, -0.01, 0.25)), Vector((sx * 0.05, -0.015, 0.21))], 0.012, 5), rib, scale=(1, 0.5, 1))
        mb.add(sphere(0.022, 8, 4), rib, loc=(0, -0.005, 0.295))
        I.node(mb)
        return
    if kind == 'gift':
        # a wrapped present: a box in paper sat in the mitten, a ribbon each way round it, a bow on top
        sz, zc = 0.21, 0.14
        mb.add(box(sz, sz, sz * 0.86, bevel=0.012), P(main, 'paper'), loc=(0, 0, zc))
        rib = P(second, 'satin')
        mb.add(box(sz * 1.03, sz * 0.2, sz * 0.88), rib, loc=(0, 0, zc))
        mb.add(box(sz * 0.2, sz * 1.03, sz * 0.88), rib, loc=(0, 0, zc))
        for sx in (-1, 1):
            mb.add(torus(0.036, 0.012, 12, 6), rib, loc=(sx * 0.032, 0, zc + sz * 0.43 + 0.028), rot=(R(90), R(sx * 30), 0))
        mb.add(sphere(0.018, 8, 4), rib, loc=(0, 0, zc + sz * 0.43 + 0.01))
        I.node(mb)
        return
    if kind == 'tincan':
        for x in (0.0, 0.32):
            mb.add(cyl(0.07, 0.15, 16, z0=0.0, bevel=0.01), F.metal('silver'), loc=(x, 0, 0.0 if x == 0 else -0.1))
            mb.add(torus(0.07, 0.008, 16, 3), F.metal('steel'), loc=(x, 0, 0.05 if x == 0 else -0.05))
            mb.add(cyl(0.071, 0.06, 16, z0=0.0), P(main, 'paper'), loc=(x, 0, 0.04 if x == 0 else -0.06))
        string_ = [Vector((0.0, 0, 0.16)), Vector((0.12, 0, 0.12)), Vector((0.24, 0, 0.0)), Vector((0.32, 0, 0.06))]
        mb.add(tube(string_, 0.006, 4), P('red', 'cloth'))
    elif kind == 'plush':
        b = P('lime', 'felt')
        prof = [(u * 0.12, v * 0.34) for u, v in [(0, 0), (0.6, 0.0), (1.0, 0.15), (1.0, 0.45), (0.8, 0.75), (0.45, 0.95), (0, 1)]]
        mb.add(lathe(prof, 16), b, loc=(0, 0, -0.02))
        mb.add(lathe([(0.0, 0.26), (0.07, 0.26), (0.0, 0.32)], 16), P('magenta', 'felt'), loc=(0, 0, 0.0))
        eyes_pair(mb, 0, -0.105, 0.17, 0.035, 0.045)
        mb.add(sphere(0.035, 10, 5), F.dark('ink'), loc=(0, -0.11, 0.09), scale=(1.2, 0.5, 0.7))
        for sx in (-1, 1):
            mb.add(sphere(0.035, 8, 4), P('hand', 'felt'), loc=(sx * 0.13, -0.02, 0.07))
        for k in range(5):
            mb.add(box(0.012, 0.004, 0.03), F.dark('ink', 'cloth'), loc=(0.0, 0.122, 0.04 + 0.04 * k), rot=(0, R(90), 0))
    elif kind == 'piggy':
        mb.add(sphere(0.15, 18, 9), P(main, 'ceramic'), loc=(0, 0, 0.14), scale=(1.1, 0.9, 0.9))
        mb.add(cyl(0.05, 0.05, 14, z0=-0.025, bevel=0.012), P(main, 'ceramic'), loc=(0, -0.14, 0.14), rot=(R(90), 0, 0))
        for sx in (-1, 1):
            mb.add(sphere(0.012, 6, 3), F.dark('ink'), loc=(sx * 0.018, -0.168, 0.14))
            mb.add(cone(0.04, 0.06, 6), P(main, 'ceramic'), loc=(sx * 0.08, -0.06, 0.25), rot=(R(-20), R(sx * 20), 0))
            mb.add(sphere(0.02, 8, 4), F.dark('ink', 'gloss'), loc=(sx * 0.06, -0.12, 0.2))
            for sy in (-1, 1):
                mb.add(cyl(0.035, 0.06, 10), P(main, 'ceramic'), loc=(sx * 0.08, sy * 0.06, 0.02))
        mb.add(box(0.07, 0.015, 0.008), F.dark('ink'), loc=(0, 0.0, 0.27))
        mb.add(cyl(0.03, 0.006, 14), F.gold(), loc=(0.0, 0.0, 0.29), rot=(R(90), 0, R(20)))
    elif kind in ('pillow', 'cloudpillow'):
        if kind == 'pillow':
            bm = box(0.36, 0.14, 0.26, bevel=0.06, segs=2)
            for v in bm.verts:
                v.co.y *= 1 - 0.5 * (abs(v.co.x) / 0.18) ** 2 * (abs(v.co.z) / 0.13) ** 2
            mb.add(bm, P(main, 'cloth'), loc=(0, 0, 0.12))
            mb.add(slab(heart_pts(0.14, 16), 0.02), P(second, 'felt'), loc=(0, -0.075, 0.12))
        else:
            for k, (x, z, r_) in enumerate(((0, 0.12, 0.13), (-0.12, 0.09, 0.09), (0.12, 0.09, 0.1), (-0.06, 0.2, 0.08), (0.07, 0.2, 0.09))):
                mb.add(sphere(r_, 14, 7), P(main, 'cotton'), loc=(x, 0, z), scale=(1, 0.7, 1))
            eyes_pair(mb, 0, -0.09, 0.13, 0.025, 0.05)
            smile(mb, 0, -0.095, 0.08, 0.05, F.dark('ink'), 0.6, 0.008)
            blush(mb, 0, -0.085, 0.1, 0.09, 0.02)
    elif kind == 'pistol':
        mb.add(box(0.1, 0.32, 0.12, bevel=0.035, segs=2), P(main, 'gloss'), loc=(0, -0.12, 0.12))
        mb.add(cyl(0.035, 0.12, 12, z0=0.0, bevel=0.01), P(second, 'gloss'), loc=(0, -0.28, 0.15), rot=(R(90), 0, 0))
        mb.add(box(0.08, 0.1, 0.2, bevel=0.03), P(main, 'gloss'), loc=(0, 0.0, 0.0), rot=(R(-12), 0, 0))
        mb.add(cyl(0.07, 0.08, 14, z0=-0.04, bevel=0.02), mat_('jelly', 'aqua'), loc=(0, -0.08, 0.24))
        mb.add(torus(0.035, 0.01, 10, 4), P(third, 'gloss'), loc=(0, -0.08, 0.04), rot=(0, R(90), 0))
    elif kind == 'skateboard':
        L, W = 0.32, 0.11
        outline = [(W * math.cos(t), math.copysign(L - W, math.sin(t)) + W * math.sin(t)) for t in [2 * math.pi * j / 24 for j in range(24)]]
        bm = slab(outline, 0.03, bevel=0.01)
        warp(bm, lambda v: v + Vector((0, 0.05 * smoothstep(L - W - 0.04, L, abs(v.z)), 0)))
        mb.add(bm, P(main, 'wood' if main in ('wood', 'tan') else 'gloss'), loc=(0, -0.06, 0.18))
        for j, c in enumerate((second, third)):
            mb.add(box(0.16, 0.01, 0.04), P(c, 'gloss'), loc=(0, -0.08, 0.2 - 0.07 * j))
        for sz in (-1, 1):
            mb.add(box(0.16, 0.04, 0.04, bevel=0.01), F.metal('silver'), loc=(0, -0.02, 0.18 + sz * 0.2))
            for sx in (-1, 1):
                mb.add(cyl(0.035, 0.035, 12, z0=-0.0175, bevel=0.01), P(third, 'gloss'), loc=(sx * 0.09, 0.01, 0.18 + sz * 0.2), rot=(0, R(90), 0))
    elif kind == 'parasol':
        mb.add(cyl(0.015, 0.75, 8, z0=-0.2), P('wood', 'wood'))
        prof = [(0.36, 0.45), (0.34, 0.47), (0.18, 0.56), (0.0, 0.62)]   # (edge → top: the canopy's top faces out)
        bm = lathe(prof, 12, smooth=False, caps=False)
        for f in bm.faces:
            c = f.calc_center_median()
            f.material_index = int((math.degrees(math.atan2(c.y, c.x)) + 360) // 30) % 2
        multi_add(mb, bm, [P(main, 'paper'), P(second, 'paper')])
        for k in range(12):
            a = 2 * math.pi * k / 12
            mb.add(tube([Vector((0, 0, 0.35)), Vector((0.34 * math.cos(a), 0.34 * math.sin(a), 0.46))], 0.004, 3), P('wood', 'wood'))
        mb.add(sphere(0.025, 8, 4), P(third, 'gloss'), loc=(0, 0, 0.64))
        I.node(mb, rot=(0, R(-14), 0))
        return
    elif kind == 'purse':
        bm = sphere(0.13, 16, 8)
        for v in bm.verts:
            v.co.y *= 0.55
            v.co.z *= 0.85
            if v.co.z > 0.04:
                v.co.z = 0.04 + (v.co.z - 0.04) * 0.3
        mb.add(bm, P(main, 'satin'), loc=(0, 0, 0.0))
        for k in range(14):
            a = R(10 + 160 * k / 13)
            mb.add(sphere(0.022, 8, 4), P([second, third][k % 2], 'gloss'), loc=(0.12 * math.cos(a), 0, 0.06 + 0.16 * math.sin(a)))
        mb.add(torus(0.025, 0.01, 10, 4), F.gold(), loc=(-0.05, 0, 0.08), rot=(R(90), 0, 0))
        mb.add(torus(0.025, 0.01, 10, 4), F.gold(), loc=(0.05, 0, 0.08), rot=(R(90), 0, 0))
        for k in range(10):
            a = R(30 + 120 * k / 9)
            mb.add(sphere(0.018, 6, 3), P(third, 'gloss'), loc=(0.11 * math.cos(a) * 0.0 + 0.06 * math.cos(a) * 2 - 0.0, -0.06, -0.04 + 0.05 * math.sin(a)))
    elif kind == 'controller':
        mb.add(slab(controller_pts(), 0.07, bevel=0.025), P(main, 'gloss'), loc=(0, 0, 0.12), scale=(0.3, 1, 0.3))
        mb.add(slab(plus_pts(0.3), 0.08), F.dark('ink'), loc=(-0.08, 0, 0.13), scale=(0.07, 1, 0.07))
        for k, (dx, dz, c) in enumerate(((0.08, 0.15, 'red'), (0.11, 0.13, 'royal'), (0.08, 0.11, 'lime'), (0.05, 0.13, 'yellow'))):
            mb.add(sphere(0.015, 8, 4), P(c, 'gloss'), loc=(dx, -0.035, dz))
        mb.add(tube([Vector((0, 0.0, 0.18)), Vector((0.0, 0.05, 0.3)), Vector((0.1, 0.1, 0.36))], 0.008, 4), F.dark('charcoal'))
    elif kind == 'laptop':
        mb.add(box(0.4, 0.27, 0.025, bevel=0.01), P(main, 'gloss'), loc=(0, -0.0, 0.02))
        mb.add(box(0.4, 0.025, 0.27, bevel=0.01), P(main, 'gloss'), loc=(0, 0.135, 0.16), rot=(R(-12), 0, 0))
        mb.add(box(0.35, 0.01, 0.22), F.glow(second, 0.9), loc=(0, 0.118, 0.16), rot=(R(-12), 0, 0))
        for k in range(4):
            mb.add(box(0.33, 0.21 / 4 * 0.6, 0.006), F.dark('charcoal'), loc=(0, -0.08 + 0.05 * k, 0.035))
        mb.add(slab(S_pts(), 0.01), P(third, 'gloss'), loc=(0, 0.15, 0.17), rot=(R(-12), 0, R(180)), scale=(0.15, 1, 0.15))
        I.node(mb, loc=(0, 0.0, 0.0), rot=(R(-15), 0, R(-10)))
        return
    elif kind == 'blaster':
        mb.add(cyl(0.07, 0.3, 14, z0=-0.15, bevel=0.03), P(main, 'gloss'), loc=(0, -0.08, 0.15), rot=(R(90), 0, 0))
        mb.add(torus(0.075, 0.02, 14, 5), P(second, 'gloss'), loc=(0, -0.24, 0.15), rot=(R(90), 0, 0))
        mb.add(box(0.07, 0.1, 0.2, bevel=0.03), P(main, 'gloss'), loc=(0, 0.02, 0.02), rot=(R(-12), 0, 0))
        mb.add(sphere(0.07, 12, 6), mat_('jelly', third), loc=(0, -0.05, 0.27))
        for k in range(4):
            mb.add(sphere(0.035 + 0.01 * k, 10, 5), M('Glass_Bubble', '#d8f4ff', rough=0.05, alpha=0.35), loc=(0.03 * math.sin(k * 2), -0.32 - 0.1 * k, 0.17 + 0.04 * k))
    elif kind == 'phone':
        mb.add(box(0.14, 0.025, 0.26, bevel=0.025, segs=2), P(main, 'gloss'), loc=(0, 0, 0.1))
        mb.add(box(0.12, 0.01, 0.22, bevel=0.01), F.glow(second, 0.8), loc=(0, -0.013, 0.1))
        for k in range(3):
            for j in range(2):
                mb.add(box(0.03, 0.006, 0.03, bevel=0.005), P([third, 'pink', 'lime', 'cyan', 'orange', 'yellow'][(k * 2 + j) % 6], 'gloss'), loc=(-0.03 + 0.06 * j, -0.02, 0.17 - 0.05 * k))
    elif kind == 'jar':
        vessel(mb, [(0.0, -0.06), (0.11, -0.06), (0.12, -0.04), (0.12, 0.16), (0.09, 0.2), (0.0, 0.2)], F.glass('ice'))
        mb.add(cyl(0.095, 0.04, 16, z0=0.18, bevel=0.01), P(main, 'gloss'))
        for k in range(14):
            a = 2.39996 * k
            mb.add(sphere(0.03, 8, 4), P(['red', 'yellow', 'lime', 'pink', 'cyan', 'orange'][k % 6], 'gloss'), loc=(0.07 * math.cos(a) * ((k % 3 + 1) / 3), 0.07 * math.sin(a) * ((k % 3 + 1) / 3), -0.03 + 0.012 * k))
        mb.add(slab(heart_pts(0.1, 12), 0.01), P(second, 'paper'), loc=(0, -0.122, 0.08))
    elif kind == 'guitar':
        body = [(0.0, -0.02)]
        prof = []
        for t in [k / 20 for k in range(21)]:
            a = 2 * math.pi * t
            r_ = 0.15 if math.sin(a) < 0 else 0.12
            prof.append((r_ * math.cos(a) * (1.0 if math.sin(a) < 0 else 0.85), r_ * math.sin(a) * 1.2 + (0.0 if math.sin(a) < 0 else 0.04)))
        mb.add(slab(prof, 0.07, bevel=0.02), P(main, 'gloss'), loc=(0, 0, 0.0))
        mb.add(slab(circle_pts(0.04, 14), 0.075), F.dark('ink'), loc=(0, 0, 0.06))
        mb.add(box(0.05, 0.03, 0.42, bevel=0.01), P('woodD', 'wood'), loc=(0, 0, 0.3))
        mb.add(box(0.08, 0.035, 0.1, bevel=0.015), P(main, 'gloss'), loc=(0, 0, 0.54))
        for k in range(3):
            mb.add(tube([Vector((-0.012 + 0.012 * k, -0.04, -0.06)), Vector((-0.012 + 0.012 * k, -0.02, 0.5))], 0.003, 3), F.metal('silver'))
        mb.add(box(0.1, 0.02, 0.02), F.dark('ink'), loc=(0, -0.04, -0.07))
        I.node(mb, loc=(0, 0, -0.05), rot=(0, R(-30), 0))
        return
    elif kind == 'fan':
        for k in range(9):
            a = R(-60 + 15 * k)
            seg_ = [(0.0, 0.0), (0.33 * math.sin(a - R(7.5)), 0.33 * math.cos(a - R(7.5))), (0.33 * math.sin(a + R(7.5)), 0.33 * math.cos(a + R(7.5)))]
            mb.add(slab(seg_, 0.008), P([main, second][k % 2], 'paper'), loc=(0, 0, 0.0))
        arc = [Vector((0.33 * math.sin(t), -0.006, 0.33 * math.cos(t))) for t in [R(-67.5 + 135 * k / 12) for k in range(13)]]
        mb.add(tube(arc, 0.008, 4), P(third, 'paper'))
        mb.add(cyl(0.02, 0.14, 8, z0=-0.14), P('wood', 'wood'))
        mb.add(slab(flower_pts(5, 0.06, 0.42, 1), 0.012), P(third, 'paper'), loc=(0.1, -0.008, 0.2))
    elif kind == 'palette':
        pal = [(0.24 * math.cos(t) * (1 + 0.1 * math.sin(3 * t)), 0.17 * math.sin(t)) for t in [2 * math.pi * k / 20 for k in range(20)]]
        mb.add(slab(pal, 0.025, bevel=0.008), P('wood', 'wood'), loc=(0.05, 0, 0.12))
        mb.add(slab(circle_pts(0.035, 12), 0.03), F.dark('ink'), loc=(-0.12, 0, 0.08))
        for k, c in enumerate(('red', 'yellow', 'royal', 'green', 'white', 'magenta')):
            a = R(30 + 40 * k)
            mb.add(sphere(0.035, 10, 5), P(c, 'gloss'), loc=(0.05 + 0.14 * math.cos(a), -0.02, 0.12 + 0.1 * math.sin(a)), scale=(1, 0.5, 0.8))
    elif kind == 'lasso':
        loop = [Vector((0.18 * math.cos(t), 0.0, 0.3 + 0.12 * math.sin(t))) for t in [2 * math.pi * k / 16 for k in range(17)]]
        mb.add(tube(loop, 0.016, 6), P(main, 'cloth'))
        mb.add(tube([Vector((0.0, 0, -0.12)), Vector((0.0, 0, 0.1)), Vector((-0.1, 0, 0.2)), loop[8]], 0.016, 6), P(main, 'cloth'))
        for z in (-0.12, 0.12):
            mb.add(cyl(0.035, 0.12, 10, z0=-0.06, bevel=0.012), P(second, 'wood' if second in ('wood',) else 'gloss'), loc=(0, 0, z))
    elif kind == 'tentacle':
        pts = [Vector((0.08 * math.sin(t * 4), 0.04 * math.sin(t * 3), -0.1 + 0.55 * t)) for t in [k / 10 for k in range(11)]]
        mb.add(tube(pts, [0.07, 0.068, 0.064, 0.06, 0.055, 0.05, 0.044, 0.038, 0.03, 0.02, 0.008], 10), mat_('jelly', main))
        for k in range(5):
            p = pts[2 + k]
            mb.add(sphere(0.02, 8, 4), mat_('jelly', second), loc=p + Vector((0, -0.05 + 0.005 * k, 0)))
    elif kind == 'seeds':
        mb.add(box(0.18, 0.03, 0.26, bevel=0.01), P(main, 'paper'), loc=(0, 0, 0.12))
        mb.add(box(0.18, 0.031, 0.04), P(second, 'paper'), loc=(0, 0, 0.23))
        mb.add(slab(flower_pts(5, 0.11, 0.42, 1), 0.01), P(third, 'paper'), loc=(0, -0.018, 0.12))
        mb.add(slab(circle_pts(0.025, 10), 0.012), P('yellow', 'paper'), loc=(0, -0.02, 0.12))
        mb.add(slab([(0, 0), (0.04, 0.03), (0.0, 0.06)], 0.01), P('green', 'paper'), loc=(0.0, -0.018, 0.02))
        for k in range(3):
            mb.add(sphere(0.012, 6, 3), P('cocoa'), loc=(0.03 * k - 0.03, -0.01, 0.27 + 0.02 * k))
    elif kind in ('bow', 'longbow'):
        L = 0.55 if kind == 'bow' else 0.85
        arc = [Vector((0.0, -0.12 * math.cos(t * math.pi - math.pi / 2) ** 1 * 1.0 * 0 - 0.15 * math.sin(math.pi * t), -L / 2 + L * t)) for t in [k / 12 for k in range(13)]]
        mb.add(tube(arc, [0.012, 0.02, 0.025, 0.028, 0.03, 0.032, 0.035, 0.032, 0.03, 0.028, 0.025, 0.02, 0.012], 6), P(main, 'wood' if kind == 'longbow' else 'gloss'), loc=(0, 0, 0.1))
        mb.add(tube([arc[0], arc[-1]], 0.005, 3), P('white', 'cloth'), loc=(0, 0, 0.1))
        mb.add(cyl(0.04, 0.12, 10, z0=-0.06), P(second, 'cloth'), loc=(0, -0.15, 0.1))
        if kind == 'bow':
            mb.add(cyl(0.01, 0.42, 6, z0=-0.21), P(third, 'gloss'), loc=(0.0, -0.06, 0.12), rot=(R(90), 0, 0))
            mb.add(cyl(0.035, 0.025, 12, r2=0.045), P('red', 'rubber'), loc=(0.0, -0.29, 0.12), rot=(R(90), 0, 0))
            for sx in (-1, 1):
                mb.add(slab([(0, 0), (0.04, -0.02), (0.04, -0.06), (0, -0.04)], 0.008), P('yellow', 'gloss'), loc=(sx * 0.005, 0.13, 0.12), rot=(R(90), 0, R(90)), scale=(sx, 1, 1))
        I.node(mb, rot=(0, 0, R(90)))
        return
    elif kind == 'grabber':
        mb.add(cyl(0.022, 0.7, 8, z0=-0.2, bevel=0.008), F.metal('silver'))
        mb.add(box(0.06, 0.1, 0.14, bevel=0.02), P(main, 'gloss'), loc=(0, 0.02, -0.06))
        mb.add(box(0.03, 0.06, 0.06, bevel=0.01), P(second, 'gloss'), loc=(0, -0.04, -0.03))
        for sx in (-1, 1):
            mb.add(tube([Vector((0, 0, 0.5)), Vector((sx * 0.08, 0, 0.56)), Vector((sx * 0.07, 0, 0.66)), Vector((sx * 0.02, 0, 0.7))], 0.018, 6), P(main, 'gloss'))
            mb.add(sphere(0.025, 8, 4), P(third, 'rubber'), loc=(sx * 0.02, 0, 0.7))
    elif kind == 'nailgun':
        mb.add(box(0.1, 0.34, 0.14, bevel=0.04, segs=2), P(main, 'gloss'), loc=(0, -0.08, 0.16))
        mb.add(box(0.08, 0.1, 0.22, bevel=0.03), P('charcoal', 'rubber'), loc=(0, 0.02, 0.0), rot=(R(-10), 0, 0))
        mb.add(box(0.06, 0.06, 0.14, bevel=0.01), F.metal('silver'), loc=(0, -0.24, 0.1))
        mb.add(box(0.12, 0.06, 0.06, bevel=0.015), P(second, 'gloss'), loc=(0, -0.08, 0.25))
        mb.add(box(0.12, 0.14, 0.03), P(third, 'gloss'), loc=(0, -0.1, 0.03))
    else:
        raise KeyError(kind)
    I.node(mb)
