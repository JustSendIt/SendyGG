# The New Year's outfit (catalogue event "newyear", ids 456-470: Sendy's New Year Hunt, January 2027): the pieces the
# slot templates had no shape for. Each is built like theirs, in its slot's space (wkit.py "Axes"): midnight black,
# gold and lime, with a clock at twelve, party paper and fireworks. A back piece's origin is the middle of the hull's
# back (+Y is away from it).
from wkit import *
import t_body as B
import t_face as E
import t_feet as T

GOLDS = ('gold', 'lemon', 'lime', 'white')


# ---------------------------------------------------------------- shared shapes
def digit_pts(d):
    """A digit's middle line, one unit tall and centred: 2, 0 and 7 are all this year needs."""
    if d == '0':
        return [(0.26 * math.cos(2 * math.pi * k / 18), 0.5 * math.sin(2 * math.pi * k / 18)) for k in range(19)]
    if d == '2':
        top = [(0.26 * math.cos(R(a)), 0.24 + 0.26 * math.sin(R(a))) for a in (165, 130, 95, 60, 25, -10, -38)]
        return top + [(0.02, -0.2), (-0.2, -0.43), (-0.23, -0.49), (-0.12, -0.5), (0.1, -0.5), (0.29, -0.5)]
    if d == '7':
        return [(-0.28, 0.5), (-0.05, 0.5), (0.2, 0.5), (0.27, 0.46), (0.22, 0.34), (0.05, -0.05), (-0.1, -0.5)]
    raise KeyError(d)


def digits(mb, text, mtl, at, h=0.24, pitch=0.24, w=1.0, r=0.026, bow=0.0, segs=6):
    """`text` in rounded tube digits, read from the front, centred at `at`; `bow` sets the outer ones further back."""
    n = len(text)
    for i, d in enumerate(text):
        x0 = (i - (n - 1) / 2) * pitch
        pts = [Vector((at[0] + x0 + x * h * w, at[1] + bow * (x0 + x * h * w) ** 2, at[2] + z * h)) for x, z in digit_pts(d)]
        mb.add(tube(pts, r, segs), mtl)


def clock(mb, F, r, M_, face='white', rim=None, hands='ink', ticks=12, depth=0.02):
    """A clock at midnight facing -Y, `r` big, placed by M_ (a matrix): a rim, a dial, ticks and both hands at twelve."""
    rim = rim or F.gold()
    mb.add(cyl(r, depth, seg(24), z0=-depth / 2, bevel=depth * 0.2), F.main(face, 'ceramic'), M=M_ @ Matrix.Rotation(R(90), 4, 'X'))
    mb.add(torus(r, r * 0.12, seg(24), 6), rim, M=M_ @ Matrix.Rotation(R(90), 4, 'X'))
    y = -depth / 2 - 0.004
    for k in range(ticks):
        a = 2 * math.pi * k / ticks
        big = k % (ticks // 4) == 0
        mb.add(box(r * (0.09 if big else 0.05), 0.006, r * (0.2 if big else 0.12)), F.dark(hands), M=M_ @ Matrix.Rotation(a, 4, 'Y') @ Matrix.Translation((0, y, r * 0.76)))
    for a, l, w in ((0, 0.62, 0.075), (-6, 0.44, 0.11)):          # the minute hand on twelve, the hour hand coming up to it
        mb.add(slab([(-w * r, -0.1 * r), (w * r, -0.1 * r), (w * r * 0.4, l * r), (-w * r * 0.4, l * r)], 0.008), F.dark(hands), M=M_ @ Matrix.Rotation(R(a), 4, 'Y') @ Matrix.Translation((0, y - 0.005, 0)))
    mb.add(sphere(r * 0.1, 8, 4), rim, M=M_ @ Matrix.Translation((0, y - 0.008, 0)))


def burst(mb, F, at, r, n=14, cols=GOLDS, glow=2.0, core=0.22, thick=0.014, up=None, light=False):
    """A firework's burst: rays out of one point, every other one longer and tipped with a spark (`light`: plain rays)."""
    at = Vector(at)
    mb.add(sphere(r * core, 6 if light else 10, 4 if light else 5), F.glow('white', glow), loc=at)
    for k in range(n):
        zz = 1 - 2 * (k + 0.5) / n
        rr = math.sqrt(max(0.0, 1 - zz * zz))
        a = 2.39996 * k
        d = Vector((rr * math.cos(a), rr * math.sin(a), zz))
        if up and d.z < 0:
            d.z *= up
            d.normalize()
        L = r * (1.0 if k % 2 else 0.72)
        m = F.glow(cols[k % len(cols)], glow)
        q = Vector((0, 0, 1)).rotation_difference(d)
        mb.add(cone(thick, L, 4 if light else 5), m, loc=at, rot=q.to_euler())
        if k % 2 and not light:
            mb.add(sphere(thick * 1.7, 6, 3), m, loc=at + d * L)


# ---------------------------------------------------------------- eyes
def year_glasses(I, frame='gold', lens='ice', text='2027', glow_='lime'):
    """Party glasses with the year standing along the top of the frame."""
    F = I.F
    gold = mat_('gold', frame)
    y = -0.05
    mb = MB()
    pts = E.lens_shape('round', 0.2)
    for sx in (-1, 1):
        mb.add(E.outline_ring(pts, 0.05, 0.05), gold, loc=(sx * EX, y, 0))
        mb.add(slab(pts, 0.012, smooth=False), F.glass(lens), loc=(sx * EX, y + 0.002, 0))
        mb.add(slab(star_pts(5, 0.07, 0.032), 0.03, bevel=0.008), F.glow(glow_, 1.4), loc=(sx * (EX + 0.235), y - 0.01, 0.17), rot=(0, R(sx * 14), 0))
    mb.add(tube([Vector((-0.06, y, 0.05)), Vector((0, y - 0.03, 0.08)), Vector((0.06, y, 0.05))], 0.022, 6), gold)
    bar = [Vector((x, y + 0.12 * x * x, 0.222)) for x in [-0.44 + 0.11 * k for k in range(9)]]
    mb.add(tube(bar, 0.02, 6), gold)
    digits(mb, text, F.glow(glow_, 1.5), (0, y - 0.026, 0.375), h=0.25, pitch=0.225, w=0.62, r=0.019, bow=0.12, segs=5)
    digits(mb, text, gold, (0, y + 0.004, 0.375), h=0.25, pitch=0.225, w=0.62, r=0.034, bow=0.12)
    E.temples(mb, gold, EX + 0.2, y)
    I.node(mb)


# ---------------------------------------------------------------- head
def countdown_hat(I, main='ink', stripe='gold', h=0.7, r0=0.3):
    """A paper party hat: a stripe winding up it, a clock at midnight on its front, tinsel round its foot and on top."""
    F = I.F
    bm, tip = B_cone(r0, h)
    mats = [F.main(main, 'card'), mat_('satin', stripe)]
    for f in bm.faces:
        c = f.calc_center_median()
        a = math.atan2(c.x, -c.y) / (2 * math.pi)
        f.material_index = 1 if ((c.z + 0.02) / h * 3.4 - a) % 1.0 < 0.36 else 0
    mb = MB()
    multi_add(mb, bm, mats)
    # tinsel round the foot: a gold roll with paper spikes sticking out of it
    mb.add(torus(r0 + 0.012, 0.034, seg(24), 6), mat_('satin', 'gold'), loc=(0, 0, 0.0))
    for k in range(20):
        a = 2 * math.pi * k / 20
        c = ('gold', 'lime', 'lemon')[k % 3]
        d = Vector((math.cos(a), math.sin(a), 0.5 if k % 2 else -0.25)).normalized()
        q = Vector((0, 0, 1)).rotation_difference(d)
        mb.add(cone(0.017, 0.085, 4), mat_('satin', c), loc=(r0 * math.cos(a), r0 * math.sin(a), 0.0), rot=q.to_euler(), smooth=False)
    # the clock, lying on the cone's front
    z = 0.23
    rr = r0 * (1 - (z + 0.02) / h)
    lean = math.atan2(r0, h)
    clock(mb, F, 0.115, Matrix.Translation((0, -rr - 0.018, z)) @ Matrix.Rotation(-lean, 4, 'X'), ticks=12)
    # the tassel on top
    for k in range(12):
        a = 2.39996 * k
        up = 0.09 + 0.05 * (k % 3) / 2
        p = [tip + Vector((0, 0, -0.02)), tip + Vector((0.035 * math.cos(a), 0.035 * math.sin(a), up)), tip + Vector((0.11 * math.cos(a), 0.11 * math.sin(a), up * 0.62))]
        mb.add(tube(p, [0.012, 0.011, 0.004], 4), mat_('satin', ('gold', 'lime', 'white')[k % 3]))
    I.node(mb, rot=(0, R(-7), 0))


def B_cone(r0, h, segs=30, rings=9):
    prof = [(r0 * (1 - k / rings), -0.02 + h * k / rings) for k in range(rings)] + [(0.0, h - 0.02)]
    return lathe(prof, seg(segs)), Vector((0, 0, h - 0.02))


def ball_drop(I, main='gold', cols=('white', 'ice', 'lime', 'lemon')):
    """A crown with the year's glittering ball on a pole: it comes down for midnight and goes up again."""
    F = I.F
    r = prof_r(PROF, HEAD_Z - 0.02 - Z0) + 0.03
    mb = MB()
    gold = F.gold()
    mb.add(cyl(r, 0.09, seg(28), z0=-0.04, bevel=0.012), gold)
    mb.add(torus(r + 0.004, 0.014, seg(28), 5), F.dark('ink', 'gloss'), loc=(0, 0, 0.005))
    for k in range(10):
        a = 2 * math.pi * k / 10
        x, y = r * math.cos(a), r * math.sin(a)
        big = k % 2 == 0
        mb.add(cone(0.05, 0.17 if big else 0.1, 6), gold, loc=(x, y, 0.045))
        if big:
            mb.add(slab(star_pts(5, 0.042, 0.019), 0.018), F.glow('lemon', 1.6), loc=(x, y, 0.235), rot=(0, 0, a + R(90)))
        else:
            mb.add(gem(0.026, 0.012, 0.024, 6), F.gem('lime'), loc=(x * 1.05, y * 1.05, 0.005), rot=(R(90), 0, a + R(90)))
    mb.add(dome(r - 0.02, 0.15, seg(24), 5), F.main('ink', 'satin'), loc=(0, 0, 0.0))
    top = 0.74
    mb.add(cyl(0.013, top - 0.1, 8, z0=0.12), gold)
    mb.add(slab(star_pts(5, 0.075, 0.034), 0.03, bevel=0.008), F.glow('lime', 1.8), loc=(0, 0, top + 0.05))
    I.node(mb)
    bl = MB()
    bm = sphere(0.125, 14, 8)
    mats = [mat_('chrome', cols[0]), F.glow(cols[1], 1.1), F.glow(cols[2], 1.3), F.glow(cols[3], 1.3)]
    for i, f in enumerate(sorted(bm.faces, key=lambda f: (round(f.calc_center_median().z, 4), math.atan2(f.calc_center_median().y, f.calc_center_median().x)))):
        f.smooth = False
        f.material_index = (i * 7 + i // 14 * 3) % 4
    multi_add(bl, bm, mats)
    for z_ in (-0.125, 0.125):
        bl.add(torus(0.026, 0.01, 10, 4), gold, loc=(0, 0, z_))

    def drop(u):
        k = u / 0.72 if u < 0.72 else 1 - smoothstep(0.8, 1.0, u)
        return ((0, 0, -0.32 * min(1.0, k)), Quaternion((0, 0, 1), 4 * math.pi * u), (1, 1, 1))
    I.mover(bl, 'Ball', (0, 0, top - 0.13), (0, 0, 0), drop)


# ---------------------------------------------------------------- face
def party_horn(I, cols=('gold', 'ink', 'lime')):
    """A party blower at the grin: a gold mouthpiece and a striped paper tongue that rolls out and back."""
    F = I.F
    z = E.MZ - 0.1
    y = E.fy(0, z, 0.0)
    mb = MB()
    mb.add(cyl(0.032, 0.1, 12, z0=-0.02, r2=0.045, bevel=0.006), mat_('gold', 'gold'), loc=(0, y, z), rot=(R(90), 0, 0))
    mb.add(torus(0.046, 0.011, 14, 5), F.main('white', 'gloss'), loc=(0, y - 0.08, z), rot=(R(90), 0, 0))
    I.node(mb)
    bl = MB()
    L, n = 0.4, 10
    for k in range(n):
        y0 = -L * k / n
        bl.add(cyl(0.05 + 0.004 * (k % 2), L / n + 0.002, 12), F.main(cols[k % len(cols)], 'satin'), loc=(0, y0, 0), rot=(R(90), 0, 0), scale=(1.25, 1.0, 1.0))
    # its end still rolled up: a flat paper curl
    turn = [Vector((0, -L - 0.075 * math.sin(R(a)) * (1 - a / 1100), 0.075 - 0.075 * math.cos(R(a)) * (1 - a / 1100))) for a in range(0, 640, 40)]
    bl.add(tube(turn, [0.04, 0.03, 0.02] + [0.013] * (len(turn) - 3), 8), F.main('gold', 'satin'), scale=(2.2, 1, 1))

    def toot(u):
        t = (u * 2 + 0.4) % 1.0                                   # (rolled out as the loop starts: its picture)
        k = smoothstep(0.05, 0.22, t) - smoothstep(0.55, 0.85, t)
        return ((0, 0, 0), Quaternion((1, 0, 0), R(-4 * k)), (1, 0.34 + 0.66 * k, 1))
    I.mover(bl, 'Blower', (0, y - 0.09, z), (0, 0, 0), toot)


# ---------------------------------------------------------------- hands
def sparkler(I):
    """A lit sparkler: a wire in a paper grip, its tip throwing sparks that turn and flicker."""
    F = I.F
    mb = MB()
    mb.add(cyl(0.024, 0.26, 10, z0=-0.17, bevel=0.006), F.main('ink', 'satin'))
    for k in range(4):
        mb.add(torus(0.025, 0.006, 10, 4), mat_('gold', 'gold'), loc=(0, 0, -0.14 + 0.065 * k))
    mb.add(cyl(0.009, 0.34, 6, z0=0.08), F.main('steel', 'chrome'))
    mb.add(cyl(0.014, 0.1, 8, z0=0.36), F.glow('orange', 1.8))
    I.node(mb)
    b1 = MB()
    burst(b1, F, (0, 0, 0), 0.22, n=18, cols=('lemon', 'gold', 'white'), glow=2.2, core=0.2, thick=0.012)

    def fizz(u):
        s = 1 + 0.1 * wave(u, 9) + 0.06 * wave(u, 14, 0.3)
        return ((0, 0, 0), Quaternion((0.3, 0.2, 1), 2 * math.pi * u), (s, s, s))
    I.mover(b1, 'Sparks', (0, 0, 0.47), (0, 0, 0), fizz)
    b2 = MB()
    for k in range(9):
        zz = 1 - 2 * (k + 0.5) / 9
        rr = math.sqrt(1 - zz * zz)
        a = 2.39996 * k + 0.7
        b2.add(slab(star_pts(4, 0.034, 0.01), 0.01), F.glow(GOLDS[k % 4], 2.2), loc=(0.25 * rr * math.cos(a), 0.25 * rr * math.sin(a), 0.25 * zz), rot=(0, 0, a))

    def fly(u):
        s = 0.55 + 0.55 * ((u * 4) % 1.0)
        return ((0, 0, 0), Quaternion((0, 0, 1), -2 * math.pi * u), (s, s, s))
    I.mover(b2, 'Stars', (0, 0, 0.47), (0, 0, 0), fly)


def toast(I, liquid='lemon'):
    """A tall glass of fizzy lemonade, a slice of lemon on its rim, bubbles going up it."""
    F = I.F
    mb = MB()
    g = mat_('glass', 'ice')
    mb.add(lathe([(0.0, -0.17), (0.075, -0.17), (0.07, -0.158), (0.014, -0.145), (0.012, 0.06), (0.03, 0.085), (0.0, 0.09)], 16), mat_('glass', 'white'))
    mb.add(lathe([(0.0, 0.085), (0.032, 0.088), (0.058, 0.15), (0.068, 0.28), (0.064, 0.43), (0.06, 0.43), (0.0, 0.43)], 18, caps=False), g)
    mb.add(lathe([(0.0, 0.095), (0.028, 0.098), (0.05, 0.152), (0.06, 0.28), (0.058, 0.375), (0.0, 0.378)], 16), mat_('jelly', liquid))
    mb.add(torus(0.062, 0.006, 18, 4), mat_('gold', 'gold'), loc=(0, 0, 0.43))
    # the slice: rind, pith and flesh, sat on the rim
    at = Matrix.Translation((0.075, 0, 0.44)) @ Matrix.Rotation(R(20), 4, 'Y')
    mb.add(slab(circle_pts(0.07, 18), 0.018, bevel=0.004), F.main('yellow', 'gloss'), M=at)
    mb.add(slab(circle_pts(0.059, 18), 0.021), F.main('cream', 'gloss'), M=at)
    for k in range(6):
        a = 2 * math.pi * k / 6
        mb.add(slab([(0.008 * math.cos(a), 0.008 * math.sin(a)), (0.05 * math.cos(a - 0.42), 0.05 * math.sin(a - 0.42)), (0.05 * math.cos(a + 0.42), 0.05 * math.sin(a + 0.42))], 0.024), F.main('lemon', 'gloss'), M=at)
    I.node(mb)
    for j in range(2):
        bb = MB()
        for k in range(5):
            a = 2.4 * k + j
            bb.add(sphere(0.008 + 0.003 * (k % 2), 6, 3), F.glow('white', 0.9), loc=(0.028 * math.cos(a), 0.028 * math.sin(a), 0.045 * k))

        def rise(u, j=j):
            t = (u * 2 + j * 0.5) % 1.0
            s = math.sin(math.pi * min(1.0, t * 1.02))
            return ((0, 0, 0.09 * t), Quaternion(), (s, s, s))
        I.mover(bb, f'Fizz{j}', (0, 0, 0.12), (0, 0, 0), rise)


def popper(I, main='ink', cols=('gold', 'lime', 'cyan', 'pink', 'white')):
    """A party popper going off: a striped cone, its string, and paper, ribbons and stars bursting from it."""
    F = I.F
    mb = MB()
    prof = [(0.0, -0.13), (0.03, -0.13), (0.036, -0.08), (0.05, 0.0), (0.1, 0.2), (0.106, 0.215), (0.09, 0.215), (0.0, 0.17)]
    bm = lathe(prof, seg(20))
    mats = [F.main(main, 'satin'), mat_('satin', 'gold')]
    for f in bm.faces:
        c = f.calc_center_median()
        f.material_index = int((math.atan2(c.y, c.x) / (2 * math.pi) + 1) * 10) % 2
    multi_add(mb, bm, mats)
    mb.add(torus(0.103, 0.012, 20, 5), mat_('satin', 'lime'), loc=(0, 0, 0.213))
    mb.add(tube([Vector((0, 0, -0.13)), Vector((0.02, 0, -0.18)), Vector((0.0, 0, -0.23))], 0.005, 4), F.main('white', 'cloth'))
    mb.add(torus(0.02, 0.005, 10, 3), F.main('white', 'cloth'), loc=(0, 0, -0.25), rot=(R(90), 0, 0))
    I.node(mb, rot=(0, R(10), 0))
    # ribbons that spring out of it
    rb = MB()
    for k in range(5):
        a = 2 * math.pi * k / 5 + 0.4
        pts = [Vector(((0.03 + 0.17 * t) * math.cos(a) + 0.022 * math.cos(9 * t + k), (0.03 + 0.17 * t) * math.sin(a) + 0.022 * math.sin(9 * t + k), 0.34 * t - 0.24 * t * t)) for t in [i / 9 for i in range(10)]]
        rb.add(tube(pts, [0.011] * 9 + [0.004], 4), F.main(cols[k % 5], 'satin'))

    def spring(u):
        t = (u * 2 + 0.45) % 1.0
        s = 0.72 + 0.3 * back_out(min(1.0, t * 2.4)) - 0.3 * smoothstep(0.75, 1.0, t)
        return ((0, 0, 0), Quaternion(), (s, s, s))
    I.mover(rb, 'Ribbons', (0.035, 0, 0.2), (0, R(10), 0), spring)
    cf = MB()
    for k in range(26):
        a, t = 2.39996 * k, (k + 0.5) / 26
        rr = 0.05 + 0.17 * math.sqrt(t)
        p = Vector((rr * math.cos(a), rr * math.sin(a), 0.14 + 0.24 * (1 - t) + 0.05 * math.sin(3.1 * k)))
        m = F.main(cols[k % 5], 'gloss')
        if k % 4 == 0:
            cf.add(slab(star_pts(5, 0.03, 0.014), 0.008), F.glow('lemon', 1.6), loc=p, rot=(0, 0, a))
        else:
            cf.add(box(0.032, 0.006, 0.022), m, loc=p, rot=(0.9 * k, 0.5 * k, a))

    def pop(u):
        t = (u * 2 + 0.45) % 1.0
        k = back_out(min(1.0, t * 2.2))
        s = max(0.02, k * (1 - smoothstep(0.8, 1.0, t)))
        return ((0, 0, 0.05 * t), Quaternion((0, 0, 1), 1.2 * t), (s, s, s))
    I.mover(cf, 'Confetti', (0.035, 0, 0.2), (0, 0, 0), pop)


# ---------------------------------------------------------------- feet
def dance_shoes(I, main='gold', cap='ink', sole='lime'):
    """Two-tone dancing shoes: gold uppers, midnight toes and heels, a ribbon bow, a star on the side, a lit sole."""
    F = I.F
    gold = mat_('gold', main)

    def build(mb, sx):
        cx, cy = T.BOOT[0] * sx, T.BOOT[1]
        mb.add(T.upper(sx, top=1.08, square=0.2), gold)
        bm, at = T.sole_ring(sx, h=0.024)
        mb.add(bm, F.glow(sole, 1.2), **at)
        mb.add(sphere(1.0, 14, 7), F.dark(cap, 'gloss'), loc=(cx, cy - 0.125, T.GROUND + 0.066), scale=(0.136, 0.112, 0.078))
        mb.add(sphere(1.0, 12, 6), F.dark(cap, 'gloss'), loc=(cx, cy + 0.115, T.GROUND + 0.08), scale=(0.134, 0.108, 0.085))
        mb.add(box(0.15, 0.09, 0.04, bevel=0.012, segs=1), F.dark(cap, 'gloss'), loc=(cx, cy + 0.14, T.GROUND + 0.02))
        T.collar(mb, sx, F.dark(cap, 'satin'), r=0.014)
        p = T.on_top(sx, -0.085, 0.01, top=1.08)
        for s in (-1, 1):
            mb.add(sphere(1.0, 8, 4), F.main('ink', 'satin'), loc=p + Vector((s * 0.038, 0, 0.012)), scale=(0.036, 0.016, 0.022), rot=(0, R(s * 16), 0))
        mb.add(sphere(0.016, 8, 4), F.gem('lime'), loc=p + Vector((0, -0.012, 0.012)))
        T.side_mark(mb, sx, 'star', F.glow('lemon', 1.4), size=0.07, y=-0.02, z=T.BOOT[2] + 0.01)
    T.pair(I, build)


# ---------------------------------------------------------------- body
def tuxedo(I, main='ink', satin='gold'):
    """A midnight tuxedo: gold satin lapels, a white shirt front with gold studs, a big gold bow tie, sequins on the back."""
    F = I.F
    B.garment(I, main=main, stuff='satin', kind='jacket', trim=satin, neck='open', collar='lapel', second=satin,
              dots=('gold', 'lemon', 'white', 'gold', 'lime'), belt='black', buckle=satin)
    mb = MB()
    # the shirt between the jacket's fronts, from the belt up to the bow
    for k in range(3):
        B.patch(mb, 0.2 - 0.02 * k, 0.03, 0, 0.545 - 0.028 * k, 0.022, F.main('white', 'satin'), depth=0.014, r=0.008)
    p = B.at_hull(0, 0.565, 0.062)
    for sx in (-1, 1):
        mb.add(slab([(0.012, 0.022), (0.105, 0.058), (0.118, 0.0), (0.105, -0.058), (0.012, -0.022)], 0.034, bevel=0.01), mat_('satin', satin), loc=p, scale=(sx, 1, 1))
    mb.add(sphere(0.026, 10, 5), F.gem('lime'), loc=p + Vector((0, -0.014, 0)))
    I.node(mb, name='Front')


# ---------------------------------------------------------------- pet
def disco_pal(I, cols=('white', 'ice', 'lime', 'gold', 'pink')):
    """A mirror ball that came to the party: its tiles turn and flash round a happy face, a tiny party hat on top."""
    F = I.F
    r = 0.19
    ball = MB()
    bm = sphere(r, 20, 12)
    mats = [mat_('chrome', cols[0]), mat_('chrome', cols[1]), F.glow(cols[2], 1.0), F.glow(cols[3], 1.0), F.glow(cols[4], 0.9)]
    faces = sorted(bm.faces, key=lambda f: (round(f.calc_center_median().z, 4), round(math.atan2(f.calc_center_median().y, f.calc_center_median().x), 4)))
    for i, f in enumerate(faces):
        f.smooth = False
        k = (i * 13 + i // 20 * 7) % 11
        f.material_index = 0 if k < 4 else 1 if k < 7 else 2 if k < 8 else 3 if k < 10 else 4
    multi_add(ball, bm, mats)

    def turn(u):
        return ((0, 0, 0.045 * wave(u, 2)), Quaternion((0, 0, 1), 2 * math.pi * u), (1, 1, 1))
    I.mover(ball, 'Ball', (0, 0, 0.62), (0, 0, 0), turn)
    mb = MB()
    mb.add(sphere(1.0, 16, 8), F.dark('ink', 'gloss'), loc=(0, -r + 0.03, -0.005), scale=(0.115, 0.045, 0.095))      # the face's plate
    eyes_pair(mb, 0, -r - 0.006, 0.025, 0.036, 0.046)
    smile(mb, 0, -r - 0.022, -0.028, 0.06, F.glow('lime', 1.4), 0.7, 0.008)
    mb.add(cyl(0.05, 0.035, 12, z0=r - 0.012, bevel=0.006), mat_('gold', 'gold'))
    hat, _ = B_cone(0.07, 0.15, 14, 5)
    hm = [F.main('ink', 'card'), mat_('satin', 'gold')]
    for f in hat.faces:
        f.material_index = int((f.calc_center_median().z + 0.02) / 0.15 * 5) % 2
    multi_add(mb, hat, hm, Matrix.Translation((0, 0, r + 0.035)))
    mb.add(sphere(0.024, 8, 4), F.glow('lime', 1.6), loc=(0, 0, r + 0.17))
    for sx in (-1, 1):
        mb.add(tube([Vector((sx * (r - 0.01), 0, -0.03)), Vector((sx * (r + 0.06), -0.02, 0.0)), Vector((sx * (r + 0.09), -0.03, 0.07))], [0.016, 0.014, 0.012], 6), F.dark('ink', 'gloss'))
        mb.add(sphere(0.03, 8, 4), F.main('white', 'gloss'), loc=(sx * (r + 0.09), -0.03, 0.085))
    I.mover(mb, 'Pet', (0, 0, 0.62), (0, 0, 0), bob(0.045, 2, roll=5))


# ---------------------------------------------------------------- back
def rocket_pack(I, cols=('gold', 'lime', 'cyan')):
    """Three firework rockets in a rack on the back, the middle one tallest, their fuses fizzing."""
    F = I.F
    mb = MB()
    mb.add(slab(rrect_pts(0.5, 0.36, 0.07), 0.07, bevel=0.02), F.dark('ink', 'gloss'), loc=(0, 0.03, -0.02))
    for z in (-0.13, 0.08):
        mb.add(tube([Vector((-0.27, 0.03, z)), Vector((-0.25, 0.15, z)), Vector((0.0, 0.215, z)), Vector((0.25, 0.15, z)), Vector((0.27, 0.03, z))], 0.02, 6), mat_('gold', 'gold'))
    for k, sx in enumerate((-1, 0, 1)):
        c = cols[(k + 2) % 3]
        x, y, up = sx * 0.165, 0.135 - 0.03 * abs(sx), 0.12 if sx == 0 else 0.0
        r = 0.072
        mb.add(cyl(r, 0.42 + up, seg(14), z0=-0.2), F.main('white' if sx == 0 else 'ink', 'gloss'), loc=(x, y, 0))
        for z in (-0.17, 0.02 + up * 0.5, 0.19 + up):
            mb.add(cyl(r + 0.004, 0.045, seg(14), z0=z), mat_('gold', 'gold') if c == 'gold' else F.main(c, 'gloss'), loc=(x, y, 0))
        mb.add(cone(r + 0.022, 0.17, seg(14)), mat_('gold', 'gold') if c == 'gold' else F.main(c, 'gloss'), loc=(x, y, 0.22 + up))
        mb.add(sphere(0.018, 8, 4), F.glow('white', 1.6), loc=(x, y, 0.395 + up))
        mb.add(slab(star_pts(5, 0.05, 0.022), 0.012), F.glow('lemon', 1.5), loc=(x, y + r + 0.003, 0.11 + up * 0.4), rot=(0, 0, R(180)))
        mb.add(cyl(0.01, 0.24, 6, z0=-0.42), F.main('wood', 'wood'), loc=(x + 0.045, y, 0))
        for j in range(3):
            a = R(90 + 120 * j)
            mb.add(slab([(0.0, 0.0), (0.055, -0.05), (0.055, -0.1), (0.0, -0.07)], 0.012), F.main(c, 'gloss'), M=Matrix.Translation((x, y, -0.12)) @ Matrix.Rotation(a, 4, 'Z') @ Matrix.Translation((r - 0.006, 0, 0)))
        mb.add(tube([Vector((x, y, -0.2)), Vector((x - 0.02, y + 0.02, -0.25)), Vector((x + 0.005, y + 0.01, -0.3))], 0.006, 4), F.main('white', 'cloth'))
    I.node(mb)
    for k, sx in enumerate((-1, 0, 1)):
        sp = MB()
        burst(sp, F, (0, 0, 0), 0.075, n=10, cols=('lemon', 'orange', 'white'), glow=2.2, core=0.26, thick=0.008)

        def fizz(u, k=k):
            s = 1 + 0.22 * wave(u, 7 + k, 0.3 * k)
            return ((0, 0, 0), Quaternion((0, 1, 0.3), 2 * math.pi * u * (1 if k % 2 else -1)), (s, s, s))
        I.mover(sp, f'Fuse{k}', (sx * 0.165 + 0.005, 0.145 - 0.03 * abs(sx), -0.31), (0, 0, 0), fizz)


def firework_wings(I):
    """The hunt's rare prize: two wings of firework trails, gold at the back turning lime, cyan and violet, a star
    burst at every tip, a glowing gem between them. They beat slowly, and the bursts flare one after another."""
    F = I.F
    # where each trail ends (out, up) and its two colors, from the top feather down
    TIPS = [(0.62, 0.92, 'gold', 'lemon'), (0.86, 0.68, 'lemon', 'lime'), (0.98, 0.38, 'lime', 'mint'), (0.95, 0.06, 'aqua', 'cyan'),
            (0.8, -0.2, 'cyan', 'violet'), (0.56, -0.38, 'violet', 'pink')]

    def path(sx, x1, z1):
        # a rocket's path: out of the shoulder, up, then bowing over to its burst
        c0, c1 = (0.22, 0.05 + z1 * 0.5), (x1 * 0.72, z1 + 0.16)
        pts = []
        for i in range(9):
            t = i / 8
            a, b, c, d = (1 - t) ** 3, 3 * t * (1 - t) ** 2, 3 * t * t * (1 - t), t ** 3
            pts.append(Vector((sx * (0.04 * a + c0[0] * b + c1[0] * c + x1 * d), 0.02 + 0.1 * math.sin(math.pi * t) + 0.12 * t, 0.0 * a + c0[1] * b + c1[1] * c + z1 * d)))
        return pts

    def build(mb, sx):
        for k, (x1, z1, c0, c1) in enumerate(TIPS):
            pts = path(sx, x1, z1)
            rad = [0.034 - 0.0026 * i for i in range(9)]
            mb.add(tube(pts[:5], rad[:5], 5), F.glow(c0, 1.3))
            mb.add(tube(pts[4:], rad[4:], 5), F.glow(c1, 1.5))
            # sparks shed along it
            for i in (4, 6):
                p = pts[i] + Vector((0, 0.012, -0.05 - 0.012 * i))
                mb.add(slab(star_pts(4, 0.026, 0.008), 0.008), F.glow('white', 2.0), loc=p, rot=(0, R(20 * i), 0))
        # the lit skin between the trails
        skin = M('Glass_Midnight', hexof('indigo'), rough=0.2, emit=hexof('violet'), emit_str=0.35, alpha=0.42)
        bm_ = bmesh.new()
        rows = [[bm_.verts.new(p + Vector((0, 0.004, 0))) for p in path(sx, x1, z1)[:8]] for x1, z1, _, _ in TIPS]
        for a_, b_ in zip(rows, rows[1:]):
            for i in range(7):
                bm_.faces.new((a_[i], a_[i + 1], b_[i + 1], b_[i]))
        bmesh.ops.recalc_face_normals(bm_, faces=bm_.faces[:])
        mb.add(bm_, skin, smooth=True)
    flap_pair(I, build, (0.07, 0.05, 0.02), flap=13, k=2)
    # the bursts at the tips: they beat with the wing, flaring in turn
    for side, sx in (('L', -1), ('R', 1)):
        for j in (0, 1):
            bb = MB()
            for k, (x1, z1, c0, c1) in enumerate(TIPS):
                if k % 2 != j:
                    continue
                burst(bb, F, path(sx, x1, z1)[-1], 0.12, n=9, cols=(c1, c0, 'white'), glow=2.2, core=0.26, thick=0.014, light=True)

            def flare(u, sx=sx, j=j):
                a = 13 * (0.5 + 0.5 * wave(u, 2))
                return ((0, 0, 0), Quaternion((0, 0, 1), R(sx * a)) @ Quaternion((0, 1, 0), R(-sx * a * 0.35)), (1, 1, 1))
            I.mover(bb, f'Tips{j}_{side}', (sx * 0.07, 0.05, 0.02), (0, 0, 0), flare)
    mb = MB()
    mb.add(slab(diamond_pts(0.7, 1.0), 0.06, bevel=0.016), F.gold(), loc=(0, 0.05, 0.0), scale=(0.24, 1, 0.24), rot=(0, 0, R(180)))
    mb.add(slab(diamond_pts(0.7, 1.0), 0.07, bevel=0.014), F.gem('lime'), loc=(0, 0.056, 0.0), scale=(0.17, 1, 0.17), rot=(0, 0, R(180)))
    I.node(mb)
