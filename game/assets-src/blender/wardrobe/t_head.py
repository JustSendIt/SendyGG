# Head slot templates (Attach_Head: the brim line, where the head is 0.30 wide; z counts up from it, the tip of
# the head is at +0.218, the brows at -0.245 on the front, the head 0.43 wide at -0.18 and 0.50 at -0.38).
# A hat's rim must be at least as wide as the head where it sits: hr(z) gives that. Each template takes the
# Item (its finish F) and the recipe's parameters; colours are palette keys.
from wkit import *

HZ = HEAD_Z
TIP = 0.218


def hr(dz):
    return hull_r(HZ + dz)


def hpt(phi, dz, off):
    """A point off the head's surface (along its normal) at angle phi, height dz (head coordinates)."""
    p = on_hull(phi, HZ + dz) + hull_normal(phi, HZ + dz) * off
    return Vector((p.x, p.y, p.z - HZ))


def hnorm(phi, dz):
    return hull_normal(phi, HZ + dz)


def cap_shell(lo, off=0.03, rows=7, cols=28, mat_fn=None, bulge=None, top=None):
    """A cap over the head from a hairline lo(phi) (head z) up to the tip: hair, hoods, beanies, helmets.
    bulge(phi, t) adds to the offset (t = 0 at the hairline, 1 at the top); mat_fn(phi, t) picks a material."""
    bm = bmesh.new()
    bulge = bulge or (lambda p, t: 0.0)
    grid = []
    for i in range(rows):
        t = i / rows
        row = []
        for j in range(cols):
            phi = 360.0 * j / cols
            z0 = lo(phi)
            dz = z0 + (0.2 - z0) * (1 - (1 - t) ** 1.3)
            row.append(bm.verts.new(hpt(phi, dz, off + bulge(phi, t))))
        grid.append(row)
    pole = bm.verts.new((0, 0, TIP + (top if top is not None else off) + bulge(0, 1.0)))
    for i in range(rows - 1):
        for j in range(cols):
            k = (j + 1) % cols
            f = bm.faces.new((grid[i][j], grid[i][k], grid[i + 1][k], grid[i + 1][j]))
            f.smooth = True
            if mat_fn:
                f.material_index = mat_fn(360.0 * (j + 0.5) / cols, (i + 0.5) / rows)
    for j in range(cols):
        k = (j + 1) % cols
        f = bm.faces.new((grid[-1][j], grid[-1][k], pole))
        f.smooth = True
        if mat_fn:
            f.material_index = mat_fn(360.0 * (j + 0.5) / cols, 1.0)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    f = bm.faces[len(bm.faces) // 2]
    if f.normal.dot(f.calc_center_median() - Vector((0, 0, -0.3))) < 0:
        bmesh.ops.reverse_faces(bm, faces=bm.faces[:])
    hem = [grid[0][j].co.copy() for j in range(cols)] + [grid[0][0].co.copy()]
    return bm, hem


def hairline(front=-0.16, side=-0.26, back=-0.42, sharp=2.0):
    """A hairline: front at the front (phi 0), side at the sides, back at the back (head z)."""
    def f(phi):
        c = math.cos(R(phi))
        if c >= 0:
            return side + (front - side) * c ** sharp
        return side + (back - side) * (-c) ** sharp
    return f


def level(z):
    return lambda phi: z


def place(mb, bm, mtl, phi, dz, off=0.0, tilt=0.0, spin_=0.0, scale=1.0):
    """Put a part built facing -Y (round its origin) on the head at (phi, dz), facing out along the normal;
    tilt leans it back (degrees), spin_ turns it in its own plane."""
    p = hpt(phi, dz, off)
    n = hnorm(phi, dz)
    q = Vector((0, -1, 0)).rotation_difference(n)
    # keep the part's up as close to world up as the normal allows
    up = q @ Vector((0, 0, 1))
    want = (Vector((0, 0, 1)) - n * n.z).normalized() if abs(n.z) < 0.99 else Vector((0, 1, 0))
    twist = up.rotation_difference(want) if up.length > 0 else Quaternion()
    Mx = Matrix.Translation(p) @ (twist @ q).to_matrix().to_4x4() @ Matrix.Rotation(R(tilt), 4, 'X') @ Matrix.Rotation(R(spin_), 4, 'Y') @ Matrix.Scale(scale, 4)
    mb.add(bm, mtl, M=Mx)


def emblem(mb, kind, mtl, dz, size=0.1, phi=0.0, off=0.035, depth=0.022):
    place(mb, slab(scale_pts(glyph(kind), size), depth, bevel=depth * 0.3), mtl, phi, dz, off + depth / 2)


def pom(mb, at, r, mtl, lumps=8):
    """A pom-pom: a ball of little balls."""
    mb.add(sphere(r * 0.78, seg(10), seg(5)), mtl, loc=at)
    for k in range(lumps):
        a = 2.39996 * k
        zz = 1 - 2 * (k + 0.5) / lumps
        rr = math.sqrt(max(0.0, 1 - zz * zz))
        d = Vector((rr * math.cos(a), rr * math.sin(a), zz)) * r * 0.6
        mb.add(sphere(r * 0.42, seg(6), seg(4)), mtl, loc=Vector(at) + d)


def brim(mb, r_in, r_out, z, mtl, thick=0.028, droop=0.0, segs=32, curl=0.0, sx=1.0, sy=1.0):
    """A brim: a ring from r_in to r_out at height z; droop lowers its edge, curl turns the rim up."""
    prof = [(r_in, z - thick / 2), (r_out * 0.7 + r_in * 0.3, z - thick / 2 - droop * 0.5), (r_out, z - thick / 2 - droop + curl),
            (r_out + thick * 0.45, z - droop + curl + thick * 0.2), (r_out, z + thick / 2 - droop + curl),
            (r_out * 0.7 + r_in * 0.3, z + thick / 2 - droop * 0.5), (r_in, z + thick / 2)]
    bm = lathe(prof, seg(segs), caps=False)
    for v in bm.verts:
        v.co.x *= sx
        v.co.y *= sy
    mb.add(bm, mtl)


def side_curl(bm, k):
    """Curl a brim's sides up (a cowboy's): z rises with |x|^2 beyond the crown."""
    for v in bm.verts:
        v.co.z += k * max(0.0, abs(v.co.x) - 0.25) ** 2 * 6
    return bm


def crown_cyl(mb, mtl, r0, r1, z0, h, segs=28, top_dent=0.0, bevel=0.02):
    prof = [(0.0, z0), (r0, z0)]
    prof += [(r0 + (r1 - r0) * k / 4, z0 + h * k / 4) for k in range(1, 5)]
    prof += [(r1 - bevel, z0 + h + bevel * 0.4), (r1 * 0.55, z0 + h - top_dent), (0.0, z0 + h - top_dent * 1.2)]
    mb.add(lathe(prof, seg(segs)), mtl)


def cone_part(r0=0.33, h=0.62, z0=-0.03, bend_k=0.0, segs=24, rings=7, flop=0.0, flop_dir=1.0):
    """A cone (wizard, witch, nightcap): its tip bends back by bend_k and flops sideways by flop."""
    prof = [(r0 * (1 - k / rings), z0 + h * k / rings) for k in range(rings)] + [(0.0, z0 + h)]
    bm = lathe(prof, seg(segs))
    for v in bm.verts:
        t = max(0.0, (v.co.z - z0) / h)
        v.co.y += bend_k * t * t
        v.co.x += flop_dir * flop * t ** 2.4
        v.co.z -= abs(flop) * 0.55 * t ** 2.4
    tip = Vector((flop_dir * flop, bend_k, z0 + h - abs(flop) * 0.55))
    return bm, tip


def bill(mb, mtl, w=0.28, length=0.24, z=0.0, r_back=0.3, droop=0.25):
    """A cap's bill: a half-disc out front at height z, curving down a little."""
    bp = [(w * math.cos(t), length * math.sin(t)) for t in [R(180 * j / 14) for j in range(15)]]
    bm = slab(bp, 0.022, bevel=0.007)
    for v in bm.verts:
        x, fwd, up = v.co.x, v.co.z, v.co.y
        v.co = Vector((x, -fwd - (r_back - 0.06), z + up - droop * fwd * fwd))
    mb.add(bm, mtl)


def fringe(mb, mtl, n=7, span=80.0, dz=-0.13, length=0.11, r=0.045, off=0.03, wave_=0.0, mtl2=None, sides=True):
    """Bangs: rounded tufts hanging from the hairline over the forehead (and sideburns), so a cap reads as hair."""
    for k in range(n):
        phi = -span / 2 + span * k / max(1, n - 1)
        p = hpt(phi, dz + 0.04, off + 0.01)
        nrm = hnorm(phi, dz)
        down = Vector((0, 0, -1)) * length + nrm * 0.03
        side = Vector((math.cos(R(phi)), math.sin(R(phi)), 0)) * (wave_ * (1 if k % 2 else -1))
        pts = [p, p + down * 0.5 + nrm * 0.015 + side, p + down + side * 0.5]
        mb.add(tube(pts, [r, r * 0.9, r * 0.25], 6), (mtl2 if (mtl2 and k % 2) else mtl))
    if sides:
        for sx in (-1, 1):
            p = hpt(80 * sx, -0.2, off + 0.01)
            nrm = hnorm(80 * sx, -0.2)
            mb.add(tube([p, p + Vector((0, 0, -length * 0.8)) + nrm * 0.02, p + Vector((0, 0, -length * 1.3))], [r * 1.1, r, r * 0.3], 6), mtl)


# ================================================================ hats
def shako(I, body='navy', band_='red', badge='gold', plume='red', visor='black'):
    F = I.F
    mb = MB()
    crown_cyl(mb, F.main(body), 0.315, 0.29, -0.02, 0.36, segs=24)
    mb.add(cyl(0.322, 0.07, seg(28), z0=-0.03, bevel=0.012), F.main(band_))
    mb.add(cyl(0.298, 0.035, seg(28), z0=0.31, bevel=0.01), F.trim(badge))
    place(mb, slab(star_pts(5, 0.085, 0.04), 0.025, bevel=0.006), F.trim(badge), 0, 0.17, off=0.0)
    bill(mb, F.main(visor, 'plastic' if F.tier < 3 else 'gloss'), 0.3, 0.13, -0.0, 0.3)
    pom(mb, (0, -0.2, 0.42), 0.055, F.main(plume), 6)
    mb.add(cyl(0.012, 0.07, 6), F.trim(badge), loc=(0, -0.22, 0.34))
    I.node(mb)
    I.center = Vector((0, 0, 0.2))


def beanie(I, main='white', stripe=None, cuff=None, pom_=None, flaps=False, emblem_=None, emblem_col='gold', z0=-0.13, stripes=3):
    F = I.F
    mats = [F.main(main)] + ([F.main(stripe)] if stripe else [])
    def mf(phi, t):
        if not stripe:
            return 0
        return 1 if int(t * stripes * 2) % 2 else 0
    bm, hem = cap_shell(level(z0 + 0.04), off=0.035, rows=8, cols=24, mat_fn=mf, bulge=lambda p, t: 0.03 * math.sin(math.pi * t))
    mb = MB()
    multi_add(mb, bm, mats)
    cz = z0 + 0.04
    rr = hr(cz) + 0.045
    cm = F.main(cuff or main)
    mb.add(cyl(rr + 0.01, 0.11, seg(28), z0=cz - 0.055, bevel=0.03), cm)
    for k in range(18):
        a = 2 * math.pi * k / 18
        mb.add(tube([Vector(((rr + 0.035) * math.cos(a), (rr + 0.035) * math.sin(a), cz - 0.045)), Vector(((rr + 0.035) * math.cos(a), (rr + 0.035) * math.sin(a), cz + 0.045))], 0.012, 4, caps=None), cm)
    if pom_:
        pom(mb, (0, 0, TIP + 0.1), 0.085, F.main(pom_))
    if flaps:
        for sx in (-1, 1):
            fl = slab(rrect_pts(0.15, 0.2, 0.07), 0.025, bevel=0.01, smooth=True)
            place(mb, fl, F.main(cuff or main), 90 * sx, z0 - 0.08, off=0.05)
            p = hpt(90 * sx, z0 - 0.18, 0.06)
            mb.add(tube([p, p + Vector((0, -0.02, -0.12)), p + Vector((0, -0.01, -0.2))], 0.012, 6), F.main(stripe or main))
            mb.add(sphere(0.022, 8, 4), F.main(pom_ or main), loc=p + Vector((0, -0.01, -0.21)))
    if emblem_:
        emblem(mb, emblem_, F.trim(emblem_col), cz, 0.09, off=0.075)
    I.node(mb)


def dixie(I, main='white', band_='navy', star='gold'):
    F = I.F
    mb = MB()
    prof = [(0.0, 0.31), (0.16, 0.305), (0.26, 0.27), (0.31, 0.17), (0.322, 0.06), (0.322, -0.02)]
    mb.add(lathe(prof[::-1], seg(28), caps=False), F.main(main))   # (bottom → top: outward normals)
    mb.add(lathe([(0.322, -0.03), (0.38, -0.02), (0.405, 0.06), (0.39, 0.11), (0.36, 0.1), (0.35, 0.02)], seg(28), caps=False), F.main(main))
    mb.add(cyl(0.327, 0.04, seg(28), z0=0.12, r2=0.32), F.main(band_))
    mb.add(slab(star_pts(5, 0.05, 0.022), 0.018, bevel=0.005), F.trim(star), loc=(0, -0.335, 0.14))
    I.node(mb, rot=(R(-6), R(10), 0))


def bicorne(I, main='navy', trim='gold', cockade='red'):
    F = I.F
    mb = MB()
    half = [(0.6 * math.cos(t), 0.34 * math.sin(t) ** 0.8) for t in [R(180 * j / 18) for j in range(19)]]
    for sy in (-1, 1):
        Mx = Matrix.Translation((0, sy * 0.16, -0.03)) @ Matrix.Rotation(R(sy * 16), 4, 'X')
        mb.add(slab(half, 0.03, bevel=0.01), F.main(main, 'paper'), M=Mx)
        arc = [Mx @ Vector((x, -sy * 0.016, z)) for x, z in half]
        mb.add(tube(arc, 0.016, 6), F.trim(trim))
    mb.add(lathe([(0.0, -0.03), (0.32, -0.03), (0.3, 0.12), (0.18, 0.26), (0.0, 0.28)], seg(24)), F.main(main, 'paper'))
    mb.add(cyl(0.075, 0.02, seg(16), bevel=0.006), F.main(cockade), loc=(0.2, -0.185, 0.12), rot=(R(74), 0, 0))
    mb.add(cyl(0.04, 0.03, seg(12), bevel=0.006), F.trim(trim), loc=(0.2, -0.19, 0.12), rot=(R(74), 0, 0))
    I.node(mb)


def cowl(I, main='royal', trim='red', mark='S', mark_col='lime', fins='red'):
    F = I.F
    lo = lambda phi: -0.2 + 0.05 * math.cos(R(phi)) ** 6 - 0.2 * max(0.0, -math.cos(R(phi)))
    def peak(phi, t):
        return 0.0
    bm, hem = cap_shell(lo, off=0.022, rows=7, cols=32)
    mb = MB().add(bm, F.main(main))
    pipe(mb, hem, 0.018, F.trim(trim), 6)
    # a widow's peak over the brows
    place(mb, slab([(-0.12, 0.05), (0.12, 0.05), (0.0, -0.08)], 0.02, bevel=0.006, smooth=True), F.main(main), 0, -0.17, off=0.022)
    emblem(mb, mark, F.trim(mark_col, 'plastic' if F.tier < 3 else 'neon'), -0.05, 0.12, off=0.03)
    for sx in (-1, 1):
        fin = slab([(0, 0), (0.16, 0.05), (0.2, 0.2), (0.05, 0.1)], 0.025, bevel=0.008, smooth=True)
        place(mb, fin, F.main(fins), 90 * sx, -0.08, off=0.02, spin_=0)
    I.node(mb)


def helmet(I, main='silver', trim='gold', stuff=None, low=-0.12, wings=None, bolt=None, rivets=False, window=None,
           antenna=None, lamp=None, visor=None, stripe=None, horns=None, plume=None, crenel=False, crest=None, fins=None,
           neck=False, port=None):
    """A dome helmet over the head with the extras that make it a particular one."""
    F = I.F
    m = F.main(main, stuff)
    lo = lambda phi: low - (0.12 if neck else 0.04) * max(0.0, -math.cos(R(phi)))
    bm, hem = cap_shell(lo, off=0.04, rows=7, cols=26, bulge=lambda p, t: 0.03 * math.sin(math.pi * t))
    mb = MB().add(bm, m)
    pipe(mb, hem, 0.026, F.trim(trim), 6)
    if stripe:
        strip = [hpt(0, low + (TIP - low) * k / 8, 0.075) for k in range(8)] + [Vector((0, 0, TIP + 0.075))]
        strip += [hpt(180, TIP - (TIP - low) * k / 8, 0.075) for k in range(1, 9)]
        mb.add(tube(strip, 0.03, 6), F.main(stripe))
    if rivets:
        for k in range(10):
            phi = 360 * k / 10
            mb.add(sphere(0.018, 6, 4), F.metal('steel'), loc=hpt(phi, low + 0.05, 0.075))
    if bolt:
        place(mb, slab(bolt_pts(0.24), 0.022, bevel=0.006), F.main(bolt, 'plastic' if F.tier < 3 else 'gloss'), 0, -0.02, off=0.08)
    if wings:
        for sx in (-1, 1):
            for k in range(3):
                fe = slab([(0, 0), (0.1, 0.02 + 0.02 * k), (0.2 - 0.03 * k, 0.12 + 0.04 * k), (0.04, 0.05)], 0.018, bevel=0.006, smooth=True)
                place(mb, fe, F.main(wings), 90 * sx, -0.02 + 0.03 * k, off=0.06, spin_=-sx * (10 + 18 * k))
    if window:
        # an open front ring (the face shows through)
        rim_pts = [hpt(-55 + 110 * k / 12, low + 0.02 + 0.0, 0.06) for k in range(13)]
        mb.add(tube(rim_pts, 0.03, 6), F.trim(window))
    if antenna:
        mb.add(cyl(0.012, 0.22, 6), F.metal('steel'), loc=(0.08, 0.05, TIP - 0.02), rot=(0, R(12), 0))
        mb.add(sphere(0.04, 10, 5), F.glow(antenna) if F.tier >= 1 else F.main(antenna), loc=(0.08 + 0.22 * math.sin(R(12)), 0.05, TIP + 0.2))
    if lamp:
        p = hpt(0, -0.02, 0.06)
        mb.add(cyl(0.07, 0.08, seg(16), bevel=0.015), F.dark('charcoal'), loc=p, rot=(R(90), 0, 0))
        mb.add(cyl(0.055, 0.02, seg(16)), mat_('neon', lamp, 2.2), loc=p + Vector((0, -0.045, 0)), rot=(R(90), 0, 0))
    if visor:
        vb = lathe([(hr(-0.02) + 0.06, -0.12), (hr(-0.02) + 0.07, 0.0), (hr(0.05) + 0.06, 0.06)], seg(24), caps=False)
        bmesh.ops.delete(vb, geom=[f for f in vb.faces if f.calc_center_median().y > -0.12], context='FACES')
        mb.add(vb, F.glass(visor, 'tinted'))
    if horns:
        for sx in (-1, 1):
            base = hpt(90 * sx, 0.0, 0.03)
            pts = [base, base + Vector((sx * 0.1, -0.02, 0.06)), base + Vector((sx * 0.17, -0.04, 0.17)), base + Vector((sx * 0.16, -0.06, 0.28))]
            mb.add(tube(pts, [0.07, 0.055, 0.035, 0.008], 10), F.main(horns, 'plastic' if F.tier < 2 else 'gloss'))
    if plume:
        pts = [Vector((0, 0.0, TIP + 0.03)), Vector((0, 0.08, TIP + 0.16)), Vector((0, 0.2, TIP + 0.2)), Vector((0, 0.32, TIP + 0.12))]
        mb.add(tube(pts, [0.05, 0.07, 0.06, 0.02], 10), F.main(plume, 'felt'))
    if crenel:
        z = 0.05
        rr = hr(z) + 0.05
        mb.add(cyl(rr, 0.08, seg(24), z0=z - 0.04, bevel=0.01), F.main(main, stuff))
        for k in range(8):
            a = 2 * math.pi * k / 8
            mb.add(box(0.07, 0.05, 0.06), F.trim(trim), loc=(rr * math.cos(a), rr * math.sin(a), z + 0.06), rot=(0, 0, a))
    if crest:
        moon = [(0.36 * math.cos(t), 0.36 * math.sin(t)) for t in [R(8 + 164 * j / 14) for j in range(15)]]
        moon += [(0.27 * math.cos(t), 0.24 * math.sin(t) + 0.03) for t in [R(172 - 164 * j / 14) for j in range(15)]]
        p0 = hpt(0, -0.02, 0.07)
        mb.add(slab(moon, 0.03, bevel=0.008), F.gold(), loc=p0 + Vector((0, -0.02, 0.0)), rot=(R(-12), 0, 0))
        mb.add(slab(circle_pts(0.055, 14), 0.035, bevel=0.01), F.gem('ruby') if F.tier >= 4 else F.main('red'), loc=p0 + Vector((0, -0.035, 0.02)))
        for sx in (-1, 1):
            flap = slab(rrect_pts(0.16, 0.12, 0.03), 0.025, bevel=0.008)
            place(mb, flap, F.main(main, stuff), 62 * sx, -0.12, off=0.09, spin_=sx * 20)
    if fins:
        for k, phi in enumerate((90, 270, 180)):
            fin = slab([(0, -0.12), (0.16, -0.18), (0.18, 0.02), (0.0, 0.14)], 0.025, bevel=0.008, smooth=True)
            place(mb, fin, F.main(fins), phi, -0.06, off=0.05)
    if port:
        p = hpt(0, 0.04, 0.07)
        mb.add(torus(0.07, 0.016, 20, 6), F.trim(trim), loc=p, rot=(R(80), 0, 0))
        mb.add(cyl(0.065, 0.012, 20), F.glass(port, 'tinted'), loc=p, rot=(R(80), 0, 0))
    if neck:
        for k in range(2):
            z = low - 0.05 - 0.08 * k
            mb.add(torus(hr(z) + 0.07 + 0.02 * k, 0.034, seg(18), 5, arc=R(200), a0=R(-10)), m, loc=(0, 0, z))
    I.node(mb)


def cone_hat(I, main='violet', trim='gold', stuff=None, brim_=0.5, h=0.62, bend=-0.18, flop=0.0, stars=None, star_col='yellow',
             band_=None, tip=None, tip_col='white', fur=None, buckle=None, comet=False, planets=False, stripes=None, r0=0.31, rings=7):
    F = I.F
    bm, tip_at = cone_part(r0, h, -0.02, bend, 24, rings, flop)
    mb = MB()
    if stripes:
        mats = [F.main(main, stuff), F.main(stripes, stuff)]
        for f in bm.faces:
            f.material_index = int((f.calc_center_median().z + 0.02) / h * 8) % 2
        multi_add(mb, bm, mats)
    else:
        mb.add(bm, F.main(main, stuff))
    if brim_:
        brim(mb, r0 - 0.01, brim_, -0.02, F.main(main, stuff), thick=0.03, droop=0.03)
    if band_:
        mb.add(cyl(r0 - 0.005, 0.06, seg(24), z0=-0.01, r2=r0 * (1 - 0.06 / h) - 0.005), F.trim(band_))
    if fur:
        mb.add(torus(r0 + 0.02, 0.055, seg(24), 8), F.main(fur, 'fur'), loc=(0, 0, 0.0))
    if buckle:
        place(mb, slab(rrect_pts(0.12, 0.09, 0.015), 0.02, bevel=0.005), F.trim(buckle), 0, 0.02, off=0.05)
    if stars:
        for k, (a, zz) in enumerate(((20, 0.12), (130, 0.22), (250, 0.16), (80, 0.36), (200, 0.42), (320, 0.3))[:stars]):
            t = (zz + 0.02) / h
            rr = r0 * (1 - t) + 0.005
            pos = Vector((rr * math.sin(R(a)) + flop * t ** 2.4, -rr * math.cos(R(a)) + bend * t * t, zz - abs(flop) * 0.55 * t ** 2.4))
            n = Vector((math.sin(R(a)), -math.cos(R(a)), 0.3)).normalized()
            q = Vector((0, -1, 0)).rotation_difference(n)
            st = slab(star_pts(5, 0.05, 0.022), 0.012)
            mb.add(st, F.trim(star_col) if F.tier >= 3 else F.main(star_col, stuff), M=Matrix.Translation(pos) @ q.to_matrix().to_4x4())
    if tip:
        if tip == 'pom':
            pom(mb, tip_at + Vector((0, 0, -0.02)), 0.07, F.main(tip_col, 'fur' if F.tier < 3 else None))
        elif tip == 'star':
            mb.add(slab(star_pts(5, 0.09, 0.04), 0.035, bevel=0.01), F.glow(tip_col) if F.tier >= 2 else F.main(tip_col), loc=tip_at + Vector((0, 0, 0.06)), rot=(0, 0, 0))
    I.node(mb)
    if comet:
        cm = MB()
        cm.add(slab(star_pts(5, 0.07, 0.032), 0.03, bevel=0.008), F.gold(), loc=(0.42, 0, 0.0), rot=(R(90), 0, R(90)))
        for k in range(6):
            a = R(-10 - 14 * k)
            cm.add(sphere(0.035 - 0.004 * k, 8, 4), mat_('neon', 'cyan' if k % 2 else 'aqua', 1.8), loc=(0.42 * math.cos(a), 0.42 * math.sin(a), 0.0))
        I.mover(cm, 'Comet', (0, 0, 0.18), (R(8), 0, 0), spin(turns=1))
    if planets:
        pm = MB()
        pm.add(torus(0.5, 0.012, 32, 4), mat_('neon', 'cyan', 1.6))
        for k, (c, r) in enumerate((('orange', 0.06), ('pink', 0.045), ('lime', 0.05))):
            a = 2 * math.pi * k / 3
            pm.add(sphere(r, 10, 5), mat_('glow', c), loc=(0.5 * math.cos(a), 0.5 * math.sin(a), 0))
        pm.add(torus(0.085, 0.01, 20, 4), mat_('neon', 'lemon', 1.6), loc=(0.5, 0, 0), rot=(R(70), 0, 0))
        I.mover(pm, 'Orbit', (0, 0, 0.12), (R(12), 0, 0), spin(turns=1))


def brimmed(I, kind, main='straw', band_='red', trim='gold', stuff=None, extra=None):
    """Hats with a crown and a brim: sun hat, fedora, cowboy, top hat, pillbox, beret."""
    F = I.F
    mb = MB()
    m = F.main(main, stuff)
    if kind == 'sun':
        crown_cyl(mb, m, 0.322, 0.27, -0.03, 0.29, top_dent=0.0)
        brim(mb, 0.31, 0.62, -0.02, m, thick=0.025, droop=0.06)
        mb.add(cyl(0.323, 0.06, seg(28), z0=0.0, r2=0.31), F.main(band_, 'cloth'))
        for sx in (-1, 1):
            mb.add(sphere(0.05, 10, 5), F.main(band_, 'cloth'), loc=(0.3, 0.12 + sx * 0.05, 0.03), scale=(0.5, 1.3, 0.8), rot=(0, 0, R(sx * 20)))
        if extra:
            for k in range(3):
                mb.add(slab(flower_pts(5, 0.05), 0.015), F.main(extra[k % len(extra)]), loc=(-0.28 + 0.06 * k, -0.15, 0.06 + 0.01 * k), rot=(R(80), 0, R(-30)))
        I.node(mb, rot=(R(-4), R(-6), 0))
    elif kind == 'fedora':
        prof = [(0.0, 0.3), (0.12, 0.31), (0.26, 0.29), (0.31, 0.16), (0.318, -0.01)]
        bm = lathe(prof[::-1], seg(28), caps=False)   # (bottom → top: outward normals, so its top hides the head)
        for v in bm.verts:
            if v.co.z > 0.24:
                v.co.z -= 0.05 * math.exp(-(v.co.x / 0.08) ** 2) * (1 if abs(v.co.y) < 0.2 else 0.5)
        mb.add(bm, m)
        brim(mb, 0.31, 0.5, -0.01, m, thick=0.025, droop=0.02, curl=0.0)
        mb.add(cyl(0.318, 0.07, seg(28), z0=0.0, r2=0.305), F.main(band_, 'cloth'))
        I.node(mb, rot=(0, R(8), 0))
    elif kind == 'cowboy':
        prof = [(0.0, 0.33), (0.15, 0.34), (0.28, 0.31), (0.322, 0.14), (0.326, -0.01)]
        bm = lathe(prof[::-1], seg(28), caps=False)   # (bottom → top: outward normals)
        for v in bm.verts:
            if v.co.z > 0.27:
                v.co.z -= 0.06 * math.exp(-(v.co.x / 0.07) ** 2)
        mb.add(bm, m)
        b2 = lathe([(0.32, -0.02), (0.5, -0.03), (0.66, 0.0), (0.68, 0.03), (0.65, 0.02), (0.5, 0.0), (0.32, 0.01)], seg(32), caps=False)
        for v in b2.verts:
            v.co.y *= 0.82
            v.co.z += 1.3 * max(0.0, abs(v.co.x) - 0.3) ** 2
        mb.add(b2, m)
        mb.add(cyl(0.328, 0.05, seg(28), z0=0.0), F.main(band_, 'cloth'))
        place(mb, slab(star_pts(5, 0.04, 0.018), 0.012), F.trim(trim), 0, 0.03, off=0.035)
        I.node(mb, rot=(R(-4), 0, 0))
    elif kind == 'top':
        crown_cyl(mb, m, 0.3, 0.33, -0.03, 0.5, bevel=0.015)
        brim(mb, 0.3, 0.46, -0.02, m, thick=0.03, droop=-0.0, curl=0.04, sx=1.0, sy=0.85)
        mb.add(cyl(0.31, 0.08, seg(28), z0=0.0, r2=0.312), F.trim(band_) if F.tier >= 3 else F.main(band_))
        I.node(mb, rot=(0, R(-6), 0))
    elif kind == 'pillbox':
        mb.add(cyl(0.2, 0.14, seg(24), bevel=0.03), m, loc=(0, 0, 0.0))
        mb.add(torus(0.2, 0.02, 24, 6), F.trim(trim), loc=(0, 0, 0.02))
        for sx in (-1, 1):
            mb.add(sphere(0.06, 10, 5), F.main(band_), loc=(sx * 0.06, 0.18, 0.08), scale=(1.2, 0.6, 0.8), rot=(0, R(sx * 20), 0))
        mb.add(sphere(0.03, 8, 4), F.gem('dia') if F.tier >= 3 else F.main(band_), loc=(0, 0.19, 0.08))
        veil = lathe([(0.3, -0.16), (0.26, -0.08), (0.2, 0.0)], seg(20), caps=False)
        bmesh.ops.delete(veil, geom=[f for f in veil.faces if f.calc_center_median().y > -0.05], context='FACES')
        mb.add(veil, F.glass('ink', 'glass'))
        I.node(mb, loc=(0.12, 0.0, 0.12), rot=(0, R(22), 0))
    elif kind == 'beret':
        prof = [(0.0, 0.0), (0.28, -0.01), (0.4, 0.04), (0.36, 0.11), (0.2, 0.15), (0.0, 0.155)]
        bm = lathe(prof, seg(28))
        mb.add(bm, m)
        mb.add(torus(0.28, 0.025, 28, 6), m, loc=(0, 0, 0.0))
        mb.add(cyl(0.015, 0.06, 6), m, loc=(0, 0, 0.15))
        mb.add(slab(circle_pts(0.035, 12), 0.015, bevel=0.004), F.gold() if F.tier >= 4 else F.trim(trim), loc=(0.3, -0.22, 0.06), rot=(R(80), 0, R(-35)))
        I.node(mb, loc=(0.03, 0.0, 0.02), rot=(0, R(-14), 0))


def ballcap(I, main='blue', bill='white', mark='hex', mark_col='gold', button_=None, visor_only=False):
    F = I.F
    mb = MB()
    z0 = -0.06
    r0 = hr(z0) + 0.025
    if not visor_only:
        pts = []
        for k in range(8):
            t = k / 7
            pts.append((r0 * math.cos(t * math.pi / 2) ** 0.75, z0 + (0.3 - z0) * math.sin(t * math.pi / 2)))
        pts[-1] = (0.0, 0.3)
        mb.add(lathe(pts, seg(28), caps=False), F.main(main))
        for k in range(6):
            a = 2 * math.pi * k / 6 + R(30)
            seam = [Vector((r0 * math.cos(t * math.pi / 2) ** 0.75 * math.cos(a) * 1.01, r0 * math.cos(t * math.pi / 2) ** 0.75 * math.sin(a) * 1.01,
                            z0 + (0.3 - z0) * math.sin(t * math.pi / 2) + 0.004)) for t in [i / 6 for i in range(7)]]
            mb.add(tube(seam, 0.006, 4), F.main(bill))
        mb.add(sphere(0.03, 10, 5), F.main(button_ or main), loc=(0, 0, 0.305))
    else:
        mb.add(torus(r0, 0.03, seg(28), 6), F.main(main), loc=(0, 0, z0 + 0.03), scale=(1, 1, 1.6))
    bp = [(0.28 * math.cos(t), 0.24 * math.sin(t)) for t in [R(180 * j / 14) for j in range(15)]]
    bm = slab(bp, 0.022, bevel=0.007, smooth=True)
    for v in bm.verts:
        x, y, z = v.co.x, v.co.z, v.co.y            # slab's z (outline y) → forward; its y (depth) → up
        v.co = Vector((x, -y - (r0 - 0.08), z0 + 0.02 + z - 0.25 * y * y))
    mb.add(bm, F.main(bill))
    if mark == 'burger':
        dz = 0.06 if not visor_only else z0 + 0.03
        off_ = 0.04 if not visor_only else 0.06
        place(mb, slab([(0.09 * math.cos(t), 0.075 * math.sin(t)) for t in [R(180 * j / 10) for j in range(11)]], 0.02, bevel=0.005), F.main('orange'), 0, dz + 0.012, off=off_)
        place(mb, slab(rrect_pts(0.19, 0.03, 0.012), 0.024), F.main('cocoa'), 0, dz - 0.002, off=off_ + 0.004)
        place(mb, slab(rrect_pts(0.2, 0.016, 0.006), 0.026), F.main('green'), 0, dz + 0.017, off=off_ + 0.006)
        place(mb, slab(rrect_pts(0.17, 0.03, 0.012), 0.02), F.main('orange'), 0, dz - 0.03, off=off_)
    elif mark:
        place(mb, slab(scale_pts(glyph(mark), 0.11), 0.02, bevel=0.005), F.trim(mark_col) if F.tier >= 2 else F.main(mark_col), 0, 0.06, off=0.04)
    I.node(mb)


def headband(I, kind='sweat', main='white', stripe='red', knot=True, pattern=None):
    F = I.F
    mb = MB()
    z = -0.12
    if kind == 'sweat':
        # tapered as the head is, so both edges sit on it (a straight band stood 5 cm off at its top edge)
        rr = hr(z) + 0.015
        mb.add(cyl(hr(z - 0.045) + 0.015, 0.09, seg(32), z0=z - 0.045, r2=hr(z + 0.045) + 0.015, bevel=0.02), F.main(main, 'cotton'))
        for dz in (-0.025, 0.025):
            mb.add(torus(hr(z + dz) + 0.019, 0.012, seg(32), 4), F.main(stripe, 'cotton'), loc=(0, 0, z + dz))
    elif kind == 'bandana':
        bm, hem = cap_shell(hairline(-0.1, -0.16, -0.2, 1.5), off=0.025, rows=6, cols=24, bulge=lambda p, t: 0.01 * math.sin(math.pi * t))
        mb.add(bm, F.main(main, 'cloth'))
        pipe(mb, hem, 0.025, F.main(main, 'cloth'), 6)
        for k in range(9):
            a = 360 * k / 9 + 15
            dz0 = -0.06 + 0.05 * (k % 3)
            sq = [hpt(a + 6 * math.sin(i * 1.8), dz0 + 0.025 * i, 0.033) for i in range(6)]
            mb.add(tube(sq, 0.011, 4), F.main(pattern, 'plastic'))
        knot = True
        z = -0.16
        p = hpt(180, -0.18, 0.04)
        mb.add(sphere(0.055, 10, 5), F.main(main, 'cloth'), loc=p, scale=(1.2, 0.8, 1))
        for sx in (-1, 1):
            tail = [p, p + Vector((sx * 0.06, 0.05, -0.04)), p + Vector((sx * 0.12, 0.08, -0.14)), p + Vector((sx * 0.13, 0.1, -0.22))]
            mb.add(tube(tail, [0.045, 0.04, 0.035, 0.012], 6), F.main(main, 'cloth'))
        knot = False
    else:
        rr = hr(z) + 0.025
        mb.add(cyl(rr + 0.01, 0.1, seg(32), z0=z - 0.05, bevel=0.025), F.main(main, 'cloth'))
        if knot:
            p = hpt(180, z, 0.04)
            mb.add(sphere(0.05, 10, 5), F.main(main, 'cloth'), loc=p, scale=(1.2, 0.8, 1))
            for sx in (-1, 1):
                tail = [p, p + Vector((sx * 0.1, 0.06, -0.04)), p + Vector((sx * 0.22, 0.12, -0.12)), p + Vector((sx * 0.3, 0.16, -0.28))]
                mb.add(tube(tail, [0.045, 0.045, 0.04, 0.012], 6), F.main(main, 'cloth'))
    I.node(mb)


def horns(I, kind='dragon', main='lime', band_='green', spikes='yellow'):
    F = I.F
    mb = MB()
    z = -0.06
    mb.add(torus(hr(z) + 0.012, 0.025, seg(28), 6), F.main(band_), loc=(0, 0, z), scale=(1, 1, 1.3))
    for sx in (-1, 1):
        base = hpt(48 * sx, 0.02, 0.0)
        if kind == 'dragon':
            pts = [base, base + Vector((sx * 0.05, 0.05, 0.1)), base + Vector((sx * 0.07, 0.14, 0.2)), base + Vector((sx * 0.04, 0.24, 0.24))]
            mb.add(tube(pts, [0.06, 0.05, 0.03, 0.006], 10), F.main(main, 'felt' if F.tier < 2 else None))
        elif kind == 'antler':
            # a reindeer's antlers in felt: a beam up and out, three tines off it, a jingle bell where it meets the band
            beam = [base, base + Vector((sx * 0.05, 0.0, 0.1)), base + Vector((sx * 0.12, 0.02, 0.22)), base + Vector((sx * 0.16, 0.05, 0.33))]
            mb.add(tube(beam, [0.055, 0.048, 0.038, 0.024], 10), F.main(main, 'felt'))
            for t, (dx, dy, dz) in enumerate(((0.06, -0.03, 0.1), (-0.01, -0.04, 0.12), (0.07, 0.02, 0.07))):
                p0 = beam[t + 1]
                mb.add(tube([p0, p0 + Vector((sx * dx * 0.5, dy * 0.5, dz * 0.6)), p0 + Vector((sx * dx, dy, dz))], [0.034, 0.026, 0.016], 8), F.main(main, 'felt'))
            mb.add(sphere(0.032, 10, 5), F.metal(spikes), loc=base + Vector((0, -0.03, -0.02)))
        else:
            pts = [base, base + Vector((sx * 0.06, -0.01, 0.12)), base + Vector((sx * 0.08, -0.0, 0.26)), base + Vector((sx * 0.05, 0.03, 0.36))]
            mb.add(tube(pts, [0.065, 0.05, 0.028, 0.004], 10), F.main(main, 'felt'))
            mb.add(torus(0.065, 0.012, 16, 4), F.trim(band_), loc=base + Vector((sx * 0.01, 0, 0.03)), rot=(0, R(sx * 20), 0))
    if kind == 'dragon':
        for k in range(5):
            phi = 180 + (k - 2) * 0.0
            dz = 0.16 - 0.1 * k
            p = hpt(180, dz, 0.02) if k else Vector((0, 0.05, TIP + 0.02))
            n = hnorm(180, dz) if k else Vector((0, 0.3, 1)).normalized()
            q = Vector((0, 0, 1)).rotation_difference(n)
            mb.add(cone(0.04, 0.09, 8), F.main(spikes, 'felt'), loc=p, rot=q.to_euler())
    I.node(mb)


def crown(I, kind='royal', main='gold', velvet='red', gems=('ruby', 'dia', 'emerald'), points=8):
    F = I.F
    mb = MB()
    if kind == 'tiny':
        r = 0.13
        mb.add(cyl(r, 0.08, 16, z0=0.0, bevel=0.01), F.main(main, 'gloss' if F.tier < 4 else 'gold'))
        for k in range(5):
            a = 2 * math.pi * k / 5
            mb.add(cone(0.035, 0.07, 6), F.main(main, 'gloss'), loc=(r * math.cos(a), r * math.sin(a), 0.08))
            mb.add(sphere(0.018, 8, 4), F.main(gems[k % len(gems)], 'gloss'), loc=(r * math.cos(a), r * math.sin(a), 0.155))
        I.node(mb, loc=(-0.02, 0.02, 0.135), rot=(R(-6), R(-10), 0))   # seated where the head is as wide as its ring
        return
    if kind == 'paper':
        r = hr(-0.03) + 0.025
        mb.add(cyl(r, 0.08, seg(28), z0=-0.04, bevel=0.008), F.main(main, 'paper'))
        arch = [(0.17 * math.cos(t), 0.2 * math.sin(t)) for t in [R(180 * j / 12) for j in range(13)]]
        mb.add(slab(arch, 0.02, bevel=0.005), F.main(main, 'paper'), loc=(0, -r, 0.03), rot=(R(-10), 0, 0))
        for k, (x, z, c) in enumerate(((0, 0.12, 'pink'), (-0.09, 0.07, 'sky'), (0.09, 0.07, 'sky'))):
            mb.add(gem(0.035, 0.015, 0.03, 6), F.main(c, 'gloss'), loc=(x, -r - 0.025, z + 0.03), rot=(R(-80), 0, 0))
        for k in range(10):
            a = 2 * math.pi * k / 10 + R(18)
            if math.sin(a) < -0.6:
                continue
            mb.add(cone(0.035, 0.07, 4), F.main(main, 'paper'), loc=(r * math.cos(a), r * math.sin(a), 0.04), smooth=False)
        I.node(mb)
        return
    r = hr(-0.02) + 0.03
    m = F.gold() if F.tier >= 3 else F.main(main, 'gloss')
    mb.add(cyl(r, 0.1, seg(28), z0=-0.04, bevel=0.012), m)
    mb.add(torus(r, 0.02, seg(28), 6), F.main('white', 'fur'), loc=(0, 0, -0.04))
    for k in range(points):
        a = 2 * math.pi * k / points
        x, y = r * math.cos(a), r * math.sin(a)
        mb.add(cone(0.06, 0.16, 8), m, loc=(x, y, 0.06))
        mb.add(sphere(0.03, 10, 5), F.gem(gems[k % len(gems)]) if F.tier >= 3 else F.main(gems[k % len(gems)], 'gloss'), loc=(x, y, 0.23))
        mb.add(gem(0.035, 0.015, 0.03, 6), F.gem(gems[(k + 1) % len(gems)]) if F.tier >= 3 else F.main('red', 'gloss'), loc=(x * 1.04, y * 1.04, 0.01), rot=(R(90), 0, a + R(90)))
    mb.add(dome(r - 0.02, 0.17, seg(24), 6), F.main(velvet, 'felt'), loc=(0, 0, 0.0))
    mb.add(sphere(0.035, 10, 5), m, loc=(0, 0, 0.19))
    mb.add(slab(plus_pts(0.35), 0.02), m, loc=(0, 0, 0.26), scale=(0.12, 1, 0.12))
    I.node(mb)


def hood(I, kind='lab', main='white', trim='yellow', extra=None):
    F = I.F
    mb = MB()
    lo = lambda phi: -0.2 - 0.32 * max(0.0, -math.cos(R(phi))) ** 0.7
    def bul(phi, t):
        return 0.04 + 0.04 * math.sin(math.pi * t) + (0.05 if kind == 'poncho' else 0.0) * max(0.0, -math.cos(R(phi))) * t
    bm, hem = cap_shell(lo, off=0.02, rows=8, cols=32, bulge=bul,
                        mat_fn=(lambda p, t: int(t * 6) % 2) if kind == 'poncho' else None)
    if kind == 'poncho':
        multi_add(mb, bm, [F.main(main, 'yarn'), F.main(trim, 'yarn')])
        tip = Vector((0, 0.16, TIP + 0.12))
        mb.add(cone(0.08, 0.2, 10), F.main(main, 'yarn'), loc=(0, 0.1, TIP + 0.02), rot=(R(-40), 0, 0))
        pom(mb, (0, 0.24, TIP + 0.12), 0.06, F.main(extra or trim, 'yarn'))
    else:
        mb.add(bm, F.main(main, 'cloth' if kind == 'lab' else None))
    pipe(mb, hem, 0.03, F.trim(trim) if kind != 'poncho' else F.main(trim, 'yarn'), 6)
    if kind == 'lab':
        p = hpt(0, 0.04, 0.09)
        mb.add(box(0.36, 0.05, 0.11, bevel=0.03), F.glass('aqua', 'tinted'), loc=p, rot=(R(-30), 0, 0))
        for sx in (-1, 1):
            mb.add(cyl(0.035, 0.05, 10), F.main('charcoal', 'plastic'), loc=hpt(70 * sx, -0.02, 0.07), rot=(0, R(90), 0))
        mb.add(slab(star_pts(3, 0.06, 0.025), 0.015), F.trim('yellow'), loc=hpt(0, -0.1, 0.085) + Vector((0.16, 0, 0)), rot=(R(90), 0, 0))
    if kind == 'sage':
        for k in range(7):
            phi = -100 + 200 * k / 6
            mb.add(sphere(0.055, 10, 5), F.main('white', 'cotton'), loc=hpt(phi, lo(phi) + 0.02, 0.07))
        place(mb, slab(star_pts(4, 0.08, 0.022), 0.02), F.glow('lemon'), 0, 0.05, off=0.11)
    I.node(mb)


def bubble(I, glass_='ice', collar='cyan', trim='silver'):
    F = I.F
    mb = MB()
    zc = -0.37
    R_ = 0.7
    # its rim is a saddle: low at the front and back (under the grin), high at the sides, where the arms come out
    # (lower there, a raised arm comes up through the collar)
    lo, hi_ = -28.0, -10.0
    rim = lambda phi: R(lo + (hi_ - lo) * math.sin(R(phi)) ** 2)
    bm = bmesh.new()
    rows, cols = 14, seg(32)
    grid = []
    for i in range(rows + 1):
        row = []
        for j in range(cols):
            phi = 360 * j / cols
            t0 = rim(phi)
            t = t0 + (R(90) - t0) * i / rows
            rr = R_ * math.cos(t)
            row.append(bm.verts.new((rr * math.sin(R(phi)), -rr * math.cos(R(phi)), zc + R_ * math.sin(t))))
        grid.append(row)
    for i in range(rows):
        for j in range(cols):
            k = (j + 1) % cols
            f = bm.faces.new((grid[i][j], grid[i][k], grid[i + 1][k], grid[i + 1][j])) if i < rows - 1 else None
            if f:
                f.smooth = True
    top = bm.verts.new((0, 0, zc + R_))
    for j in range(cols):
        f = bm.faces.new((grid[rows - 1][j], grid[rows - 1][(j + 1) % cols], top))
        f.smooth = True
    for v in grid[rows]:
        bm.verts.remove(v)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    ring = [grid[0][j % cols].co.copy() for j in range(cols + 1)]
    mb.add(bm, mat_('glass', glass_))
    pipe(mb, ring, 0.045, F.trim(collar), segs=8, caps=None)
    pipe(mb, [p + Vector((0, 0, 0.05)) + Vector((p.x, p.y, 0)).normalized() * 0.01 for p in ring], 0.02, F.metal(trim), segs=6, caps=None)
    mb.add(sphere(0.05, 12, 6), F.glow('white'), loc=(-0.3, -0.45, zc + 0.35), scale=(1, 0.3, 1.6))
    I.node(mb)


def jelly_brain(I, main='pink', galaxy=False):
    F = I.F
    mb = MB()
    jm = mat_('jelly', main)
    bm, hem = cap_shell(level(-0.08), off=0.06, rows=7, cols=28, bulge=lambda p, t: 0.06 * math.sin(math.pi * t))
    mb.add(bm, jm)
    fold = mat_('neon' if galaxy else 'gloss', 'violet' if galaxy else main)
    for k in range(5):
        side = -1 if k % 2 else 1
        pts = []
        for i in range(10):
            t = i / 9
            phi = 180 * t - 90 + side * 0
            dz = 0.02 + 0.09 * k / 4
            pts.append(hpt(-80 + 160 * t, -0.04 + 0.05 * k + 0.03 * math.sin(t * 12 + k), 0.06))
        mb.add(tube(pts, 0.018, 6), fold)
    mb.add(tube([hpt(0, -0.05, 0.08), Vector((0, 0, TIP + 0.13)), hpt(180, -0.05, 0.08)], 0.014, 6), fold)
    if galaxy:
        for k in range(9):
            a = 2.4 * k
            mb.add(sphere(0.014, 6, 3), mat_('neon', 'white', 2.4), loc=hpt(math.degrees(a) % 360, -0.03 + 0.025 * k, 0.04))
    I.node(mb)


# ================================================================ hair
def hair(I, style='spiky', main='yellow', accent=None, stuff=None, n=9):
    F = I.F
    m = F.main(main, stuff)
    a = F.main(accent, stuff) if accent else m
    mb = MB()
    lo = hairline(-0.14, -0.24, -0.36)
    if style in ('locks', 'curls', 'ponytail'):
        lo = hairline(-0.13, -0.3, -0.44)
    if style in ('mohawk', 'neon_mohawk'):
        bm, hem = cap_shell(hairline(-0.12, -0.2, -0.36), off=0.012, rows=6, cols=24)
        mb.add(bm, F.main(main, 'felt' if style == 'mohawk' else stuff))
        cols = [m, a] if style == 'mohawk' else [F.glow(c) for c in ('magenta', 'violet', 'cyan', 'lime')]
        for k in range(n):
            t = k / (n - 1)
            phi = 0 if t < 0.5 else 180
            dz = -0.12 + (TIP + 0.12) * (t / 0.5) if t < 0.5 else TIP - (TIP + 0.32) * ((t - 0.5) / 0.5)
            p = hpt(phi, min(dz, TIP - 0.002), 0.0) if abs(dz - TIP) > 0.01 else Vector((0, 0, TIP))
            nrm = hnorm(phi, min(dz, TIP - 0.01))
            hgt = 0.2 + 0.1 * math.sin(math.pi * t)
            fin = slab([(-0.06, 0), (0.06, 0), (0.02, hgt), (-0.035, hgt * 0.92)], 0.05, bevel=0.012, smooth=True)
            q = Vector((0, 0, 1)).rotation_difference(nrm)
            Mx = Matrix.Translation(p) @ q.to_matrix().to_4x4() @ Matrix.Rotation(R(90), 4, 'Z')
            mb.add(fin, cols[k % len(cols)], M=Mx)
        I.node(mb)
        return
    lump = lambda p, t: 0.02 * math.sin(math.pi * t) + 0.014 * math.sin(R(p) * 7) * math.sin(math.pi * min(1.0, t * 1.6))
    bm, hem = cap_shell(lo, off=0.03, rows=7, cols=28, bulge=lump)
    mb.add(bm, m)
    if style in ('slick', 'combover', 'ponytail', 'topknot', 'locks', 'wavy', 'curls'):
        fringe(mb, m, n=6 if style != 'slick' else 4, span=70 if style != 'combover' else 50, dz=lo(0) + 0.0, length=0.09 if style != 'wavy' else 0.12,
               wave_=0.03 if style in ('wavy', 'curls') else 0.0, mtl2=a if (accent and style not in ('topknot', 'ponytail', 'curls')) else None, sides=style not in ('slick', 'combover'))
    if style == 'spiky':
        for k in range(n):
            phi = (360 * k / (n - 1) * 0.85 - 150) if k else 0
            dz = 0.12 if k == 0 else (-0.02 if k % 2 else 0.07)
            if k == 0:
                p, nrm = Vector((0, 0.02, TIP + 0.02)), Vector((0, 0.15, 1)).normalized()
            else:
                p, nrm = hpt(phi, dz, 0.02), (hnorm(phi, dz) + Vector((0, 0.35, 0.8))).normalized()
            q = Vector((0, 0, 1)).rotation_difference(nrm)
            mb.add(cone(0.08, 0.26 + 0.05 * (k % 3), 10), m, loc=p, rot=q.to_euler())
            if accent:
                mb.add(cone(0.035, 0.08, 8), a, loc=p + nrm * (0.2 + 0.05 * (k % 3)), rot=q.to_euler())
    elif style == 'slick':
        pts = [hpt(-70 + 140 * k / 10, -0.11 + 0.03 * math.sin(math.pi * k / 10), 0.05) for k in range(11)]
        mb.add(tube(pts, 0.05, 10), m)
        quiff = [hpt(-50, -0.1, 0.05), Vector((-0.08, -0.38, -0.02)), Vector((0.0, -0.42, 0.1)), Vector((0.08, -0.34, 0.17)), Vector((0.1, -0.22, 0.17)), Vector((0.06, -0.08, 0.2))]
        mb.add(tube(quiff, [0.05, 0.09, 0.1, 0.09, 0.07, 0.04], 10), m)
        for k in range(5):
            line = [hpt(-30 + 15 * k, -0.06, 0.055), Vector((0.0 + 0.035 * (k - 2), 0.05, TIP + 0.055)), hpt(180 - 12 * (k - 2), -0.1, 0.055)]
            mb.add(tube(line, 0.013, 4), a)
        if F.tier >= 4:
            mb.add(slab(rrect_pts(0.16, 0.04, 0.015), 0.02), F.gold(), loc=hpt(90, 0.0, 0.06), rot=(R(90), R(20), R(90)))
            mb.add(gem(0.03, 0.012, 0.03, 6), F.gem('ruby'), loc=hpt(90, 0.0, 0.08), rot=(0, R(90), 0))
    elif style == 'floof':
        for k in range(20):
            a_ = 2.39996 * k
            t = k / 19
            phi = math.degrees(a_) % 360
            dz = -0.2 + 0.4 * (1 - t) if k else TIP
            if dz > TIP:
                dz = TIP
            p = hpt(phi, min(dz, TIP - 0.01), 0.05) if k else Vector((0, 0, TIP + 0.07))
            rr = 0.12 + 0.03 * ((k * 7) % 3)
            mb.add(sphere(rr, seg(8), seg(4)), m if k % 3 else a, loc=p)
    elif style == 'combover':
        for k in range(9):
            t = k / 8
            pts = [hpt(-95, -0.15 + 0.2 * t, 0.045), hpt(-30, -0.0 + 0.2 * t, 0.06), hpt(40, -0.04 + 0.18 * t, 0.06), hpt(100, -0.14 + 0.16 * t, 0.045)]
            mb.add(tube(pts, 0.032, 6), m if k % 2 else a)
        mb.add(tube([hpt(-95, -0.14, 0.055), hpt(-80, 0.1, 0.06)], 0.014, 4), F.main('cream'))
    elif style == 'curls':
        for k in range(10):
            phi = 55 + 250 * k / 9
            base = hpt(phi, -0.22, 0.05)
            out = Vector((math.sin(R(phi)), -math.cos(R(phi)), 0))
            pts = []
            for i in range(11):
                t = i / 10
                ang = t * 2.6 * 2 * math.pi
                pts.append(base + out * (0.04 + 0.03 * math.cos(ang)) + Vector((0, 0, -0.38 * t)) + Vector((-out.y, out.x, 0)) * 0.03 * math.sin(ang))
            mb.add(tube(pts, 0.028, 5), m if k % 2 else a)
        if accent:
            mb.add(slab(heart_pts(0.16, 14), 0.03, bevel=0.01), F.trim(accent), loc=hpt(70, 0.04, 0.07), rot=(R(90), 0, R(70 + 90)))
    elif style == 'locks':
        # (down to 1.08: lower, the arms swinging back come up through it)
        sheet, h2 = shell(HZ - 0.5, HZ - 0.2, open_fn=lambda z: 95.0, off=0.05, cols=12, rows=4, flare=lambda t, z: 0.06 * (1 - t))
        mb.add(sheet, m, M=Matrix.Translation((0, 0, -HZ)))
        for k in range(7):
            phi = 110 + 140 * k / 6
            top_ = hpt(phi, -0.18, 0.06)
            pts = [top_ + Vector((0.03 * math.sin(i * 1.4 + k), 0, -0.055 * i)) * 1.0 + Vector((math.sin(R(phi)), -math.cos(R(phi)), 0)) * (0.03 + 0.012 * i) for i in range(6)]
            mb.add(tube(pts, [0.04, 0.045, 0.045, 0.04, 0.032, 0.015], 6), a if k % 2 else m)
        for k in range(5):
            mb.add(sphere(0.07, 10, 5), m, loc=hpt(-50 + 25 * k, -0.11, 0.05))
    elif style == 'puff':
        bm2 = sphere(0.33, seg(16), seg(10))
        for v in bm2.verts:
            d = v.co.normalized()
            v.co *= 1 + 0.09 * math.sin(7 * math.atan2(d.y, d.x)) * math.sin(5 * d.z + 1)
        mb.add(bm2, m, loc=(0, 0.1, TIP + 0.08))
        if accent:
            mb.add(torus(0.17, 0.03, 20, 6), F.trim(accent), loc=(0, 0.05, TIP - 0.08), rot=(R(-15), 0, 0))
            mb.add(cone(0.05, 0.14, 8), F.main('white', 'gloss'), loc=(0.2, -0.05, TIP + 0.24), rot=(0, R(30), 0))
            flame_ = mat_('neon', 'orange', 1.8)
            mb.add(cone(0.035, 0.08, 8), flame_, loc=(0.2 - 0.0, -0.05, TIP + 0.24), rot=(0, R(30 + 180), 0))
    elif style == 'ponytail':
        base = hpt(180, 0.1, 0.04)
        pts = [base, base + Vector((0, 0.12, 0.04)), base + Vector((0, 0.24, -0.04)), base + Vector((0, 0.28, -0.2)), base + Vector((0, 0.24, -0.38)), base + Vector((0, 0.17, -0.5))]
        mb.add(tube(pts, [0.07, 0.085, 0.095, 0.085, 0.06, 0.012], 10), m)
        mb.add(torus(0.075, 0.032, 16, 6), F.main(accent or 'pink'), loc=base + Vector((0, 0.07, 0.025)), rot=(R(60), 0, 0))
    elif style == 'topknot':
        mb.add(sphere(0.13, seg(14), seg(7)), m, loc=(0, 0.02, TIP + 0.1))
        mb.add(torus(0.1, 0.025, 16, 6), F.trim(accent or 'red'), loc=(0, 0.02, TIP + 0.0))
        for sx in (-1, 1):
            mb.add(cyl(0.012, 0.36, 6), F.main('wood', 'wood') if F.tier < 4 else F.gold(), loc=(sx * 0.0, 0.02, TIP + 0.1), rot=(R(sx * 60), 0, R(30)))
    elif style == 'yarn':
        for k in range(10):
            phi = 360 * k / 10
            for j in range(2):
                dz = -0.12 + 0.13 * j
                p = hpt(phi + 11 * j, dz, 0.05)
                mb.add(torus(0.058, 0.019, 9, 4), m if (k + j) % 2 else a, loc=p, rot=(R(90), 0, R(phi + 90)))
        for k in range(6):
            phi = 120 + 120 * k / 5
            top_ = hpt(phi, -0.22, 0.05)
            pts = [top_ + Vector((0.02 * math.sin(i + k), 0.01 * i, -0.06 * i)) for i in range(5)]
            mb.add(tube(pts, 0.024, 5), m)
    elif style == 'wavy':
        for k in range(10):
            phi = -80 + 160 * k / 9
            base = hpt(phi, -0.14, 0.05)
            out = Vector((math.sin(R(phi)), -math.cos(R(phi)), 0))
            pts = [base + Vector((0, 0, -0.04 * i)) + out * (0.02 * math.sin(i * 1.6)) + Vector((-out.y, out.x, 0)) * 0.025 * math.sin(i * 1.6) for i in range(5)]
            mb.add(tube(pts, 0.03, 6), m if k % 2 else a)
        for k in range(12):
            phi = 100 + 160 * k / 11
            base = hpt(phi, -0.3, 0.05)
            pts = [base + Vector((0, 0, -0.035 * i)) + Vector((math.sin(R(phi)), -math.cos(R(phi)), 0)) * 0.025 * math.sin(i * 1.5) for i in range(7)]
            mb.add(tube(pts, 0.035, 6), m if k % 2 else a)
    elif style in ('blocks', 'blockcurls'):
        cell = 0.09
        seen = set()
        for k in range(110):
            a_ = 2.39996 * k
            t = (k + 0.5) / 110
            phi = math.degrees(a_) % 360
            lo_z = lo(phi)
            dz = lo_z + (TIP - lo_z) * (1 - t) ** 0.8
            p = hpt(phi, min(dz, TIP - 0.01), 0.04)
            key = (round(p.x / cell), round(p.y / cell), round(p.z / cell))
            if key in seen:
                continue
            seen.add(key)
            q = Vector(key) * cell
            mb.add(box(cell * 0.97, cell * 0.97, cell * 0.97), m if (sum(key) % 3) else a, loc=q)
        if style == 'blockcurls':
            for k in range(8):
                phi = 70 + 220 * k / 7
                base = hpt(phi, -0.26, 0.06)
                for i in range(3):
                    off_ = Vector((0.0, 0.0, -cell * i)) + Vector((math.sin(R(phi)), -math.cos(R(phi)), 0)) * cell * (0.5 if i == 1 else 0)
                    q = Vector((round((base + off_).x / cell), round((base + off_).y / cell), round((base + off_).z / cell))) * cell
                    mb.add(box(cell * 0.97, cell * 0.97, cell * 0.97), a if i % 2 else m, loc=q)
    I.node(mb)


# ================================================================ masks worn pushed up on the head
def mask_up(I, kind='fox', main='white', mark='red', second='orange', string='ink'):
    """A face mask pushed up onto the top of the head (it looks forward and up; the eyes stay clear)."""
    F = I.F
    mb = MB()
    m = F.main(main, 'paper' if kind in ('fox', 'eagle') else ('rubber' if kind == 'ape' else None))
    if kind == 'fox':
        face = [(-0.2, 0.08), (-0.14, -0.1), (0.0, -0.24), (0.14, -0.1), (0.2, 0.08), (0.17, 0.15), (-0.17, 0.15)]
        mb.add(slab(face, 0.03, bevel=0.006), m)
        mb.add(slab([(-0.05, -0.04), (0.05, -0.04), (0.0, -0.22)], 0.03), m, loc=(0, -0.05, 0.0))
        mb.add(cone(0.06, 0.12, 4), m, loc=(0, -0.08, -0.1), rot=(R(90), R(45), 0), smooth=False)
        for sx in (-1, 1):
            mb.add(slab([(0, 0), (0.1, 0.0), (0.06, 0.18)], 0.03, bevel=0.006), m, loc=(sx * 0.17 - (0.1 if sx > 0 else 0), 0, 0.13), scale=(1 if sx > 0 else -1, 1, 1))
            mb.add(slab([(0, 0), (0.06, 0.0), (0.04, 0.11)], 0.032), F.main(mark), loc=(sx * 0.155 - (0.06 if sx > 0 else 0), -0.004, 0.15), scale=(1 if sx > 0 else -1, 1, 1))
            mb.add(slab([(-0.06, 0.01), (0.05, 0.03), (0.04, -0.01), (-0.05, -0.02)], 0.032), F.main(mark), loc=(sx * 0.09, -0.004, 0.02), rot=(0, R(-sx * 12), 0))
            mb.add(slab([(-0.03, 0), (0.03, 0), (0, 0.05)], 0.033), F.main(mark), loc=(sx * 0.12, -0.003, -0.08))
        mb.add(sphere(0.025, 8, 4), F.dark('ink'), loc=(0, -0.1, -0.2))
    elif kind == 'eagle':
        face = circle_pts(0.2, 20)
        mb.add(slab(face, 0.03, bevel=0.008, smooth=True), m, scale=(1, 1, 1.0))
        for k in range(7):
            a = R(30 + 120 * k / 6)
            mb.add(slab([(-0.03, 0), (0.03, 0), (0.0, 0.14)], 0.02, bevel=0.005, smooth=True), F.main(second if k % 2 else main, 'paper'),
                   loc=(0.17 * math.cos(a), 0.01, 0.17 * math.sin(a)), rot=(0, -a + R(90), 0))
        beak = [Vector((0, 0, 0)), Vector((0, -0.08, -0.03)), Vector((0, -0.13, -0.1)), Vector((0, -0.1, -0.16))]
        mb.add(tube(beak, [0.07, 0.06, 0.035, 0.008], 10), F.main('yellow', 'paper' if F.tier < 3 else 'gloss'), loc=(0, -0.02, -0.02))
        for sx in (-1, 1):
            mb.add(slab([(-0.09, 0.0), (0.07, 0.03), (0.08, -0.03), (-0.07, -0.03)], 0.032), F.main(mark, 'paper'), loc=(sx * 0.08, -0.004, 0.06), rot=(0, R(-sx * 12), 0))
    elif kind == 'ape':
        face = circle_pts(0.21, 20)
        mb.add(slab(face, 0.04, bevel=0.012, smooth=True), m, scale=(1.0, 1, 1.05))
        mb.add(sphere(0.13, 14, 7), F.main(second, 'rubber'), loc=(0, -0.04, -0.08), scale=(1.1, 0.7, 0.8))
        for sx in (-1, 1):
            mb.add(sphere(0.025, 8, 4), F.dark('ink'), loc=(sx * 0.04, -0.13, -0.06))
            mb.add(sphere(0.08, 12, 6), m, loc=(sx * 0.22, 0.0, 0.03), scale=(0.6, 0.6, 1))
            mb.add(sphere(0.05, 10, 5), F.main(second, 'rubber'), loc=(sx * 0.23, -0.03, 0.03), scale=(0.5, 0.5, 0.8))
        mb.add(tube([Vector((-0.16, -0.04, 0.09)), Vector((0, -0.07, 0.11)), Vector((0.16, -0.04, 0.09))], 0.04, 8), m)
        mb.add(tube([Vector((-0.06, -0.12, -0.13)), Vector((0, -0.13, -0.15)), Vector((0.06, -0.12, -0.13))], 0.012, 6), F.dark('ink'))
    elif kind == 'smiley':
        mb.add(slab(circle_pts(0.21, 24), 0.035, bevel=0.012, smooth=True), m)
        for sx in (-1, 1):
            mb.add(sphere(0.03, 10, 5), F.dark('ink'), loc=(sx * 0.07, -0.02, 0.05), scale=(0.8, 0.5, 1.4))
        pts = [Vector((0.13 * math.cos(t), -0.025, -0.02 + 0.13 * math.sin(t))) for t in [R(200 + 140 * j / 10) for j in range(11)]]
        mb.add(tube(pts, 0.018, 6), F.dark('ink'))
    elif kind == 'hero':
        mask = [(-0.24, 0.0), (-0.2, 0.08), (-0.08, 0.05), (0, 0.07), (0.08, 0.05), (0.2, 0.08), (0.24, 0.0), (0.18, -0.07), (0.06, -0.05), (0, -0.08), (-0.06, -0.05), (-0.18, -0.07)]
        mb.add(slab(mask, 0.03, bevel=0.008, smooth=True), m)
    # pushed up: lean back so it looks forward and up, sitting on the head's front-top
    p = hpt(0, 0.0, 0.05)
    n = hnorm(0, 0.0)
    tilt = math.degrees(math.atan2(n.z, -n.y))
    ob = I.node(mb, loc=p + Vector((0, -0.01, 0.04)), rot=(R(-tilt - 8), 0, 0))



def misc_head(I, kind, **p):
    F = I.F
    mb = MB()
    if kind == 'soda':
        z = -0.06
        rr = hr(z) + 0.03
        mb.add(cyl(rr, 0.08, seg(28), z0=z - 0.04, bevel=0.015), F.main('red', 'gloss'))
        mb.add(dome(rr * 0.9, 0.16, seg(24), 6), F.main('red', 'gloss'), loc=(0, 0, z + 0.04))
        for sx, c in ((-1, 'orange'), (1, 'lime')):
            cx = sx * (rr + 0.08)
            mb.add(cyl(0.08, 0.22, seg(16), z0=-0.11, bevel=0.015), F.main(c, 'gloss'), loc=(cx, 0, z + 0.05))
            mb.add(cyl(0.083, 0.03, seg(16), z0=-0.015), F.gold(), loc=(cx, 0, z + 0.15))
            mb.add(cyl(0.083, 0.03, seg(16), z0=-0.015), F.gold(), loc=(cx, 0, z - 0.05))
            mb.add(cyl(0.07, 0.04, seg(12)), F.trim('cyan'), loc=(cx, -0.07, z + 0.05), rot=(R(90), 0, 0))
            straw = [Vector((cx, 0, z + 0.17))]
            for i in range(1, 12):
                t = i / 11
                straw.append(Vector((cx * (1 - t) + sx * 0.06 * math.cos(t * 9), -0.1 - 0.25 * t, z + 0.17 + 0.12 * math.sin(t * 3) - 0.3 * t * t + 0.03 * math.sin(t * 9))))
            mb.add(tube(straw, 0.013, 6), F.main('white' if sx < 0 else 'pink', 'gloss'))
            mb.add(tube([p_ + Vector((0, 0, 0.001)) for p_ in straw[::2]], 0.0135, 6), F.main('red', 'gloss'))
        place(mb, slab(star_pts(5, 0.07, 0.03), 0.02, bevel=0.005), F.gold(), 0, z + 0.02, off=0.06)
    elif kind == 'pirate':
        m = F.main(p.get('main', 'black'), 'paper')
        mb.add(lathe([(0.315, -0.02), (0.3, 0.1), (0.22, 0.225), (0.0, 0.255)], seg(24), caps=False), m)   # (over the tip, 0.218)
        ring = []
        bm = bmesh.new()
        n = 36
        inner, outer = [], []
        for k in range(n):
            a = 2 * math.pi * k / n
            ro = 0.43 + 0.11 * math.cos(3 * a)
            inner.append(bm.verts.new((0.31 * math.cos(a), 0.31 * math.sin(a), -0.02)))
            outer.append(bm.verts.new((ro * math.cos(a), ro * math.sin(a), 0.0)))
        tops = [bm.verts.new((v.co.x * 0.92, v.co.y * 0.92, 0.17 - 0.05 * math.cos(3 * 2 * math.pi * k / n))) for k, v in enumerate(outer)]
        for k in range(n):
            j = (k + 1) % n
            bm.faces.new((inner[k], inner[j], outer[j], outer[k]))
            bm.faces.new((outer[k], outer[j], tops[j], tops[k]))
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
        geom = bmesh.ops.solidify(bm, geom=bm.faces[:], thickness=0.02)
        for f in bm.faces:
            f.smooth = True
        rim = [Vector((tops[k].co.x, tops[k].co.y, tops[k].co.z)) for k in range(n)] + [tops[0].co.copy()]
        mb.add(bm, m, rot=(0, 0, R(-90)))
        mb.add(tube([Matrix.Rotation(R(-90), 4, 'Z') @ v for v in rim], 0.014, 6), F.trim(p.get('trim', 'gold')))
        w = F.main('white', 'paper')
        sk = MB()
        fz = 0.1
        mb.add(sphere(0.06, 12, 6), w, loc=(0, -0.33, fz + 0.02), scale=(1, 0.4, 0.95))
        mb.add(box(0.06, 0.03, 0.035, bevel=0.01), w, loc=(0, -0.33, fz - 0.035))
        for sx in (-1, 1):
            mb.add(sphere(0.016, 8, 4), F.dark('ink'), loc=(sx * 0.022, -0.355, fz + 0.025))
            mb.add(tube([Vector((sx * -0.1, -0.31, fz - 0.1)), Vector((sx * 0.1, -0.31, fz + 0.1 - 0.0))], 0.013, 6), w)
            for e in ((-0.1, -0.1), (0.1, 0.1)):
                mb.add(sphere(0.02, 8, 4), w, loc=(sx * e[0] * -1 if False else sx * -e[0], -0.31, fz + e[1] * (1 if sx > 0 else -1) * -1))
    elif kind == 'lizard':
        g = F.main(p.get('main', 'green'))
        spine = [Vector((0, -0.3, -0.08)), Vector((0, -0.22, 0.12)), Vector((0, -0.05, 0.26)), Vector((0, 0.15, 0.24)), Vector((0, 0.3, 0.08)), Vector((0, 0.36, -0.12)), Vector((0.06, 0.34, -0.3))]
        mb.add(tube(spine, [0.11, 0.17, 0.19, 0.17, 0.13, 0.08, 0.02], 12), g)
        mb.add(sphere(0.13, 14, 7), g, loc=(0, -0.33, -0.04), scale=(1.1, 1.0, 0.8))
        eyes_pair(mb, 0, -0.42, 0.04, 0.05, 0.075, look=(0, 0.1))
        smile(mb, 0, -0.45, -0.07, 0.12, F.dark('ink'), k=0.4, t=0.01)
        for k in range(6):
            t = k / 5
            p_ = spine[1].lerp(spine[4], t)
            mb.add(cone(0.035, 0.08, 6), F.main(p.get('spikes', 'yellow')), loc=p_ + Vector((0, 0, 0.17 - 0.03 * abs(t - 0.5))))
        for sx in (-1, 1):
            for fz in (-0.12, 0.2):
                mb.add(sphere(0.05, 10, 5), g, loc=(sx * 0.27, fz, 0.0), scale=(1.4, 1, 0.6))
        for k in range(6):
            mb.add(sphere(0.025, 6, 3), F.main(p.get('spots', 'lime')), loc=(0.1 * math.cos(k * 1.7), -0.1 + 0.07 * k, 0.24 + 0.02 * math.sin(k)))
    elif kind == 'feathered':
        prof = [(0.0, 0.26), (0.3, 0.02), (0.33, -0.04)]
        bm = lathe([(0.33, -0.04), (0.34, 0.04), (0.2, 0.16), (0.0, 0.3)], seg(24), caps=False)
        for v in bm.verts:
            v.co.y += 0.25 * max(0.0, v.co.z) ** 1.5
        mb.add(bm, F.main(p.get('main', 'green'), 'felt'))
        brim(mb, 0.33, 0.4, -0.03, F.main(p.get('main', 'green'), 'felt'), thick=0.03, droop=-0.02)
        mb.add(torus(0.335, 0.018, 24, 6), F.main(p.get('band', 'brown')), loc=(0, 0, 0.0))
        feather = [Vector((0.3, 0.05, 0.0)), Vector((0.36, 0.12, 0.15)), Vector((0.36, 0.25, 0.32)), Vector((0.32, 0.38, 0.42))]
        mb.add(tube(feather, [0.02, 0.06, 0.05, 0.005], 8), F.main(p.get('feather', 'red'), 'felt'))
        mb.add(tube(feather, 0.006, 4), F.main('cream'))
    elif kind == 'flowers':
        cols = p.get('cols', ('pink', 'yellow', 'white'))
        for k, (phi, dz) in enumerate(((70, -0.08), (95, 0.02), (120, -0.12))):
            fl = MB()
            pp = hpt(phi, dz, 0.03)
            n = hnorm(phi, dz)
            q = Vector((0, -1, 0)).rotation_difference(n)
            Mx = Matrix.Translation(pp) @ q.to_matrix().to_4x4()
            for j in range(5):
                a = 2 * math.pi * j / 5
                mb.add(sphere(0.045, 10, 5), F.main(cols[k % len(cols)]), M=Mx @ Matrix.Translation((0.05 * math.cos(a), -0.01, 0.05 * math.sin(a))) @ Matrix.Diagonal((1, 0.45, 1, 1)))
            mb.add(sphere(0.03, 8, 4), F.main('yellow' if cols[k % len(cols)] != 'yellow' else 'orange'), M=Mx @ Matrix.Translation((0, -0.025, 0)))
            mb.add(box(0.1, 0.02, 0.02, bevel=0.005), F.metal('silver'), M=Mx @ Matrix.Translation((0, 0.02, -0.07)))
    elif kind == 'holly':
        # a crown of holly: a twisted green band round the head, glossy spiked leaves in pairs, clusters of red berries
        lc, bc = p.get('main', 'leaf'), p.get('second', 'scarlet')
        dz = -0.03
        r = hr(dz) + 0.022
        mb.add(torus(r, 0.016, seg(32), 6), F.main('forest', 'felt'), loc=(0, 0, dz))
        leaf = [(0.0, 0.0), (0.035, 0.03), (0.06, 0.055), (0.04, 0.09), (0.06, 0.12), (0.0, 0.19),
                (-0.06, 0.12), (-0.04, 0.09), (-0.06, 0.055), (-0.035, 0.03)]
        lm = F.main(lc, 'gloss' if F.tier >= 1 else None)
        for k in range(8):
            phi = 360.0 * k / 8 + 22.5
            a = R(phi)
            c = Vector((r * math.sin(a), -r * math.cos(a), dz))
            out = Vector((math.sin(a), -math.cos(a), 0.0))
            for s_ in (-1, 1):
                q = Vector((0, 0, 1)).rotation_difference((out * 0.55 + Vector((0, 0, 0.25)) + Vector((math.cos(a), math.sin(a), 0)) * s_ * 0.8).normalized())
                M_ = Matrix.Translation(c + out * 0.01) @ q.to_matrix().to_4x4() @ Matrix.Rotation(R(90), 4, 'X')
                mb.add(slab(leaf, 0.012), lm, M=M_)
            for j in range(3):
                b = c + out * 0.03 + Vector((0.022 * math.cos(2.1 * j) * math.cos(a), 0.022 * math.cos(2.1 * j) * math.sin(a), 0.02 + 0.018 * math.sin(2.1 * j)))
                mb.add(sphere(0.022, 6, 4), F.main(bc, 'gloss'), loc=b)
    elif kind == 'bloop':
        body = F.main(p.get('main', 'aqua'), 'holo')
        mb.add(sphere(0.2, 16, 8), body, loc=(0, 0, TIP + 0.12), scale=(1.15, 1, 0.85))
        for k in range(3):
            mb.add(cone(0.05, 0.1, 8), body, loc=(-0.08 + 0.08 * k, 0, TIP + 0.27 - 0.02 * abs(k - 1)))
        eyes_pair(mb, 0, -0.17, TIP + 0.14, 0.055, 0.07)
        smile(mb, 0, -0.205, TIP + 0.06, 0.08, F.dark('ink'), 0.5, 0.01)
        blush(mb, 0, -0.18, TIP + 0.09, 0.13, 0.03)
        for sx in (-1, 1):
            mb.add(sphere(0.06, 10, 5), body, loc=(sx * 0.22, -0.02, TIP + 0.02), scale=(1, 0.8, 0.6))
    I.node(mb)
