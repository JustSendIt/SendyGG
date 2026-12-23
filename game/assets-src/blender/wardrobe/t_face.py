# Eyes and face slot templates (both on Attach_Face, the front of the eyes: the eye centres are at x ±0.245,
# 0.164 behind it, radius 0.228 wide and 0.255 tall; the hull bulges 0.034 in front of it between the eyes).
# Below the eyes is the grin: its top edge at z -0.296, 0.27 wide each side, its bottom at -0.54; the blush at
# x ±0.37, z -0.21; the sides of the head at x ±0.52. Every item here keeps the eyes and the grin readable.
from wkit import *

FZ, FY = EYE_Z, FACE_Y
MZ = MOUTH_Z - EYE_Z                 # the grin's top edge (-0.296)
MB_Z = MZ - 0.243                    # its bottom (-0.539)
EYE_C = 0.72 * ER                    # the eye centres sit this far behind the attach point


def fy(x, dz, off=0.0):
    """The y of the hull's front surface at (x, dz) in face coordinates, off in front of it."""
    return SL.FRONT(x, FZ + dz) - FY - off


def surf(phi, dz, off=0.0):
    """A point off the hull at angle phi and height dz (face coordinates)."""
    p = on_hull(phi, FZ + dz) + hull_normal(phi, FZ + dz) * off
    return Vector((p.x, p.y - FY, p.z - FZ))


def put(mb, bm, mtl, at, normal=(0, -1, 0), spin_=0.0, scale=1.0):
    """A part built facing -Y, turned to face along normal (keeping up up) and placed at at."""
    n = Vector(normal).normalized()
    q = Vector((0, -1, 0)).rotation_difference(n)
    up = q @ Vector((0, 0, 1))
    want = (Vector((0, 0, 1)) - n * n.z).normalized() if abs(n.z) < 0.99 else Vector((0, 1, 0))
    tw = up.rotation_difference(want)
    Mx = Matrix.Translation(Vector(at)) @ (tw @ q).to_matrix().to_4x4() @ Matrix.Rotation(R(spin_), 4, 'Y') @ Matrix.Scale(scale, 4)
    mb.add(bm, mtl, M=Mx)


def ring2(r_in, r_out, depth, segs=28, sx=1.0, sz=1.0):
    """A flat ring facing -Y (a lens rim, a mask's eye hole)."""
    prof = [(r_in, -depth / 2), (r_out, -depth / 2), (r_out, depth / 2), (r_in, depth / 2), (r_in, -depth / 2)]
    bm = lathe(prof, seg(segs), caps=False)
    for v in bm.verts:
        x, y, z = v.co
        v.co = Vector((x * sx, -z, y * sz))
    bmesh.ops.remove_doubles(bm, verts=bm.verts[:], dist=1e-6)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    return bm


def outline_ring(pts, w, depth):
    """A rim round a closed outline (x, z), w wide, depth thick, facing -Y."""
    n = len(pts)
    cx = sum(p[0] for p in pts) / n
    cz = sum(p[1] for p in pts) / n
    bm = bmesh.new()
    inner, outer = [], []
    for x, z in pts:
        d = Vector((x - cx, z - cz))
        l = d.length or 1
        o = Vector((x, z)) + d / l * w / 2
        i = Vector((x, z)) - d / l * w / 2
        outer.append((o.x, o.y)); inner.append((i.x, i.y))
    rows = []
    for (ring, y) in ((outer, -depth / 2), (outer, depth / 2), (inner, depth / 2), (inner, -depth / 2)):
        rows.append([bm.verts.new((x, y, z)) for x, z in ring])
    for a in range(4):
        A, B = rows[a], rows[(a + 1) % 4]
        for i in range(n):
            j = (i + 1) % n
            f = bm.faces.new((A[i], A[j], B[j], B[i]))
            f.smooth = True
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    return bm


def lens_shape(kind, r):
    if kind == 'round':
        return circle_pts(r, 24)
    if kind == 'oval':
        return circle_pts(r, 24, 1.15, 0.85)
    if kind == 'square':
        return rrect_pts(r * 2.0, r * 1.7, r * 0.3, 3)
    if kind == 'rect':
        return rrect_pts(r * 2.1, r * 1.3, r * 0.25, 3)
    if kind == 'aviator':
        return [(r * 1.05 * math.cos(t), r * (0.75 if math.sin(t) > 0 else 1.05) * math.sin(t) - 0.02) for t in [2 * math.pi * k / 24 for k in range(24)]]
    if kind == 'cat':
        pts = circle_pts(r, 24, 1.1, 0.8)
        return [(x, z + (0.06 * max(0.0, x / r) ** 3 if z > 0 else 0)) for x, z in pts]
    if kind == 'star':
        return star_pts(5, r * 1.25, r * 0.62)
    if kind == 'diamond':
        return [(0, r * 1.1), (r * 1.0, r * 0.15), (0, -r * 1.05), (-r * 1.0, r * 0.15)]
    if kind == 'heart':
        return heart_pts(r * 2.5, 16)
    if kind == 'rocket':
        return [(0, r * 1.25), (r * 0.6, r * 0.6), (r * 0.75, -r * 0.4), (r * 1.0, -r * 0.95), (0, -r * 0.7), (-r * 1.0, -r * 0.95), (-r * 0.75, -r * 0.4), (-r * 0.6, r * 0.6)]
    if kind == 'snowflake':
        # six points with a notch between each (softened, so the lens stays one piece behind its frame)
        return [((0.5 if k % 4 == 0 else 0.4 if k % 2 == 0 else 0.3) * r * 2.4 * math.cos(2 * math.pi * k / 24 + math.pi / 2),
                 (0.5 if k % 4 == 0 else 0.4 if k % 2 == 0 else 0.3) * r * 2.4 * math.sin(2 * math.pi * k / 24 + math.pi / 2)) for k in range(24)]
    if kind == 'half':
        return [(r * math.cos(t), -0.3 * r + r * 0.7 * min(0.0, math.sin(t))) if math.sin(t) < 0 else (r * math.cos(t), -0.3 * r) for t in [2 * math.pi * k / 20 for k in range(20)]]
    raise KeyError(kind)


def temples(mb, mtl, x0, y, z=0.0, r=0.016):
    """Arms from the rims back along the sides of the head, rising a little toward the back (dropping, they would
    meet a raised arm's sleeve, which comes up to 0.06 under the eyes' middle there)."""
    for sx in (-1, 1):
        mb.add(tube([Vector((sx * x0, y + 0.01, z + 0.02)), Vector((sx * 0.5, y + 0.16, z + 0.04)), Vector((sx * 0.56, y + 0.42, z + 0.06)),
                     Vector((sx * 0.5, y + 0.6, z + 0.07))], r, 6), mtl)


# ================================================================ eyes
def glasses(I, shape='round', frame='black', lens='ice', lens_stuff='glass', r=0.2, w=0.035, y=-0.05, fstuff=None,
            bridge=True, extra=None, extra_col=None, lens2=None, tstuff=None):
    """A pair of glasses: shaped rims round each eye, lenses, a bridge, temples to the sides."""
    F = I.F
    fm = F.main(frame, fstuff)
    mb = MB()
    for sx in (-1, 1):
        pts = lens_shape(shape, r)
        if sx < 0:
            pts = [(-x, z) for x, z in pts][::-1]
        mb.add(outline_ring(pts, w, w * 0.9), fm, loc=(sx * EX, y, 0))
        if lens:
            lm = F.glass(lens2 if (lens2 and sx > 0) else lens, lens_stuff) if lens_stuff in ('glass', 'tinted') else F.main(lens2 if (lens2 and sx > 0) else lens, lens_stuff)
            mb.add(slab(pts, 0.012, smooth=False), lm, loc=(sx * EX, y + 0.002, 0))
    ext = max(x for x, z in lens_shape(shape, r))
    if bridge:
        mb.add(tube([Vector((-EX + ext * 0.8, y, 0.04)), Vector((0, y - 0.035, 0.07)), Vector((EX - ext * 0.8, y, 0.04))], w * 0.45, 6), fm)
    temples(mb, F.main(frame, tstuff or fstuff), EX + ext, y)
    if extra == 'tape':
        mb.add(box(0.08, 0.07, 0.08, bevel=0.015), F.main(extra_col or 'white', 'cloth'), loc=(0, y - 0.03, 0.06))
    elif extra == 'chain':
        pts = [Vector((-EX - ext, y, -0.02)), Vector((-0.55, y + 0.05, -0.25)), Vector((-0.5, y + 0.15, -0.42))]
        pts2 = [Vector((EX + ext, y, -0.02)), Vector((0.55, y + 0.05, -0.25)), Vector((0.5, y + 0.15, -0.42))]
        for P in (pts, pts2):
            for k in range(10):
                t = k / 9
                p = P[0].lerp(P[1], min(1, t * 2)) if t < 0.5 else P[1].lerp(P[2], (t - 0.5) * 2)
                mb.add(torus(0.012, 0.004, 6, 3), F.main(extra_col or 'gold', 'gloss'), loc=p, rot=(R(90 * (k % 2)), 0, 0))
    elif extra == 'stripes':
        for sx in (-1, 1):
            for k in range(6):
                a = 2 * math.pi * k / 6 + 0.3
                mb.add(box(w * 1.3, w * 1.05, w * 0.6), F.main(extra_col or 'white'), loc=(sx * EX + r * math.cos(a), y - 0.002, r * math.sin(a)), rot=(0, -a, 0))
    elif extra == 'chart':
        for sx in (-1, 1):
            pts = [Vector((sx * EX - r * 0.6 + r * 1.2 * t, y - 0.012, -r * 0.4 + r * 0.8 * (t + 0.25 * math.sin(t * 9)) * 0.9)) for t in [k / 6 for k in range(7)]]
            mb.add(tube(pts, 0.012, 5), F.glow(extra_col or 'lime'))
            mb.add(slab(arrow_pts(0.12, 0.04, 0.07), 0.012), F.glow(extra_col or 'lime'), loc=pts[-1] + Vector((0.02, 0, 0.03)), rot=(0, R(-40), 0))
    elif extra == 'line':
        for sx in (-1, 1):
            mb.add(box(r * 1.6, 0.01, 0.018), F.glow(extra_col or 'lime'), loc=(sx * EX, y - 0.012, -0.02))
    elif extra == 'sparkle':
        for sx in (-1, 1):
            mb.add(slab(star_pts(4, 0.05, 0.012), 0.012), F.glow('white'), loc=(sx * EX - 0.07, y - 0.012, 0.07))
    I.node(mb)


def goggles(I, cup='brass', lens='aqua', strap='brown', r=0.19, y=-0.07, rivets=True, stars=None, wrap=False, lens_stuff='tinted', cstuff=None):
    F = I.F
    cm = F.main(cup, cstuff)
    mb = MB()
    if wrap:
        band = torus(0.6, 0.15, 40, 6, arc=R(140), a0=R(200))
        mb.add(band, F.glass(lens, lens_stuff), loc=(0, 0.5, 0.0), scale=(1, 0.9, 0.85))
        mb.add(torus(0.61, 0.02, 40, 4, arc=R(140), a0=R(200)), cm, loc=(0, 0.5, 0.125), scale=(1, 0.9, 1))
        mb.add(torus(0.61, 0.02, 40, 4, arc=R(140), a0=R(200)), cm, loc=(0, 0.5, -0.125), scale=(1, 0.9, 1))
    else:
        for sx in (-1, 1):
            mb.add(cyl(r + 0.03, 0.09, seg(24), z0=-0.045, bevel=0.02), cm, loc=(sx * EX, y + 0.02, 0), rot=(R(90), 0, 0))
            mb.add(torus(r + 0.01, 0.022, seg(24), 6), F.trim(cup) if F.tier >= 3 else cm, loc=(sx * EX, y - 0.03, 0), rot=(R(90), 0, 0))
            mb.add(cyl(r, 0.012, seg(24), z0=-0.006), F.glass(lens, lens_stuff), loc=(sx * EX, y - 0.028, 0), rot=(R(90), 0, 0))
            if rivets:
                for k in range(6):
                    a = 2 * math.pi * k / 6
                    mb.add(sphere(0.012, 6, 3), F.metal('steel'), loc=(sx * EX + (r + 0.03) * math.cos(a), y - 0.03, (r + 0.03) * math.sin(a)))
        mb.add(tube([Vector((-0.08, y, 0.03)), Vector((0, y - 0.03, 0.05)), Vector((0.08, y, 0.03))], 0.025, 6), cm)
    rr = hull_r(FZ) + 0.035
    mb.add(torus(rr, 0.03, seg(32), 4, arc=R(220), a0=R(-20)), F.main(strap, 'rubber' if F.tier < 3 else 'cloth'), loc=(0, -FY - 0.0, 0.05), scale=(1, 1, 1.6))
    if stars:
        for k, (x, z) in enumerate(((-0.42, 0.18), (0.4, 0.2), (0.0, 0.2))):
            mb.add(slab(star_pts(5, 0.05, 0.022), 0.015), F.glow(stars) if F.tier >= 2 else F.main(stars), loc=(x, fy(x, z, 0.02), z))
    I.node(mb)


def monocle(I, rim='brass', lens='ice', chain='brass'):
    F = I.F
    g = F.main(rim, 'tin' if F.tier < 4 else 'gold')
    mb = MB()
    mb.add(torus(0.22, 0.028, seg(28), 8), g, loc=(EX, -0.05, 0), rot=(R(90), 0, 0))
    mb.add(cyl(0.21, 0.01, seg(28), z0=-0.005), F.glass(lens), loc=(EX, -0.05, 0), rot=(R(90), 0, 0))
    pts = [Vector((EX + 0.17, -0.05, -0.14)), Vector((EX + 0.27, -0.02, -0.3)), Vector((EX + 0.29, 0.08, -0.46)), Vector((EX + 0.24, 0.2, -0.52))]
    for j in range(12):
        t = j / 11
        p = pts[0].lerp(pts[1], min(1, t * 3)) if t < 0.34 else (pts[1].lerp(pts[2], (t - 0.34) * 3) if t < 0.67 else pts[2].lerp(pts[3], min(1, (t - 0.67) * 3)))
        mb.add(torus(0.016, 0.005, 8, 3), F.main(chain, 'tin' if F.tier < 4 else 'gold'), loc=tuple(p), rot=(R(90 * (j % 2)), 0, R(30)))
    if F.tier >= 4:
        mb.add(gem(0.03, 0.012, 0.03, 6), F.gem('ruby'), loc=(EX + 0.22, -0.08, 0.0), rot=(R(-90), 0, 0))
    I.node(mb)


def vr_box(I, main='kraft', strap='black', lens='aqua'):
    F = I.F
    mb = MB()
    mb.add(box(0.86, 0.26, 0.48, bevel=0.03, segs=1), F.main(main, 'card'), loc=(0, -0.13, 0.0))
    for sx in (-1, 1):
        mb.add(box(0.16, 0.04, 0.14), F.main('charcoal', 'card'), loc=(sx * 0.42, -0.07, 0.0))
    mb.add(slab(rrect_pts(0.26, 0.14, 0.03), 0.01), F.glass(lens, 'tinted'), loc=(0.2, -0.265, 0.1))
    mb.add(box(0.5, 0.01, 0.03), F.main('red', 'card'), loc=(0, -0.265, -0.14))
    mb.add(slab(star_pts(5, 0.05, 0.02), 0.01), F.main('yellow', 'card'), loc=(-0.25, -0.265, 0.12))
    rr = hull_r(FZ) + 0.03
    mb.add(torus(rr, 0.03, seg(32), 4, arc=R(200), a0=R(-10)), F.main(strap, 'rubber'), loc=(0, -FY, 0.06), scale=(1, 1, 1.8))
    I.node(mb)


def eyecaps(I, kind, main='white', second='ink', glow_=None):
    """Things worn over each eye that change how the eyes look: buttons, marbles, screens, scopes."""
    F = I.F
    mb = MB()
    cap_y = -0.035
    for sx in (-1, 1):
        x = sx * EX
        if kind == 'buttons':
            mb.add(cyl(0.2, 0.04, seg(24), z0=-0.02, bevel=0.016), F.main(main, 'plastic' if F.tier < 4 else 'gloss'), loc=(x, cap_y, -0.01), rot=(R(90), 0, 0))
            mb.add(torus(0.15, 0.018, 24, 6), F.main(main, 'plastic' if F.tier < 4 else 'gloss'), loc=(x, cap_y - 0.025, -0.01), rot=(R(90), 0, 0))
            for dx, dz in ((-0.05, 0.04), (0.05, 0.04), (-0.05, -0.06), (0.05, -0.06)):
                mb.add(cyl(0.025, 0.02, 10), F.dark('ink'), loc=(x + dx, cap_y - 0.03, dz), rot=(R(90), 0, 0))
            for a in (45, -45):
                mb.add(box(0.12, 0.015, 0.016), F.main(second, 'cloth'), loc=(x, cap_y - 0.045, -0.01), rot=(0, R(a), 0))
            mb.add(box(0.26, 0.03, 0.03, bevel=0.01), F.main(main), loc=(x, cap_y - 0.02, 0.18), rot=(0, R(sx * 8), 0))
        elif kind == 'marble':
            mb.add(sphere(0.21, 20, 10), mat_('glass', main), loc=(x, -0.02, 0), scale=(1, 0.7, 1.05))
            for k in range(3):
                a = 2.1 * k
                tw = [Vector((x + 0.12 * math.cos(a + t * 2.5), -0.04 + 0.04 * t, 0.12 * math.sin(a + t * 2.5) * 1.1)) for t in [i / 6 for i in range(7)]]
                mb.add(tube(tw, 0.02, 5), F.glow(['magenta', 'cyan', 'lemon'][k], 1.4))
            mb.add(sphere(0.07, 12, 6), F.glow('white', 1.2), loc=(x, -0.09, 0))
        elif kind == 'code':
            mb.add(box(0.42, 0.04, 0.4, bevel=0.03, segs=1), F.dark('ink'), loc=(x, cap_y, 0))
            for k in range(5):
                mb.add(box(0.04 + 0.08 * ((k * 3) % 4) / 3, 0.01, 0.03), F.glow(glow_ or 'green', 2.0), loc=(x - 0.1 + 0.03 * ((k * 7) % 3), cap_y - 0.025, 0.13 - 0.065 * k))
        elif kind == 'robo':
            if sx > 0:
                mb.add(cyl(0.22, 0.1, seg(24), z0=-0.05, bevel=0.02), F.metal('steel'), loc=(x, -0.03, 0), rot=(R(90), 0, 0))
                mb.add(cyl(0.16, 0.06, seg(20), z0=-0.03, bevel=0.01), F.dark('charcoal'), loc=(x, -0.09, 0), rot=(R(90), 0, 0))
                mb.add(sphere(0.09, 14, 7), F.glow(glow_ or 'red', 2.0), loc=(x, -0.11, 0), scale=(1, 0.6, 1))
                for k in range(4):
                    a = R(45 + 90 * k)
                    mb.add(box(0.05, 0.03, 0.03), F.trim('cyan'), loc=(x + 0.22 * math.cos(a), -0.07, 0.22 * math.sin(a)), rot=(0, -a, 0))
                mb.add(tube([Vector((x + 0.2, 0.0, 0.05)), Vector((0.5, 0.15, 0.05)), Vector((0.52, 0.35, 0.0))], 0.02, 6), F.metal('steel'))
        elif kind == 'patch':
            if sx < 0:
                mb.add(slab(circle_pts(0.2, 20, 1.05, 1.0), 0.03, bevel=0.012), F.dark('black', 'cloth'), loc=(x, -0.03, 0))
                rr = hull_r(FZ) + 0.02
                mb.add(tube([Vector((x - 0.15, -0.02, 0.14)), Vector((-0.5, 0.15, 0.22)), Vector((-0.4, 0.4, 0.26))], 0.012, 4), F.dark('black', 'cloth'))
                mb.add(tube([Vector((x + 0.15, -0.02, 0.14)), Vector((0.1, -0.02, 0.22)), Vector((0.5, 0.15, 0.25))], 0.012, 4), F.dark('black', 'cloth'))
                mb.add(slab(star_pts(5, 0.05, 0.02), 0.01), F.trim('gold') if F.tier >= 2 else F.main('white'), loc=(x, -0.05, 0))
        elif kind == 'lizard':
            mb.add(sphere(0.22, 20, 10), F.main(main, 'gloss'), loc=(x, -0.01, 0), scale=(1, 0.66, 1.08))
            mb.add(slab(circle_pts(0.05, 14, 0.5, 3.0), 0.03), F.dark('ink', 'gloss'), loc=(x, -0.15, 0))
            mb.add(torus(0.205, 0.02, 24, 6), F.main(second, 'gloss'), loc=(x, -0.05, 0), rot=(R(90), 0, 0))
        elif kind == 'sparkle':
            mb.add(torus(0.21, 0.018, 24, 6), F.trim('pink'), loc=(x, -0.04, 0), rot=(R(90), 0, 0))
            mb.add(slab(star_pts(4, 0.17, 0.045), 0.03, bevel=0.008), F.glow(main, 1.4), loc=(x, -0.06, 0.0))
            mb.add(slab(star_pts(4, 0.06, 0.016), 0.025), F.glow('white', 1.6), loc=(x + 0.1 * sx, -0.06, 0.12))
        elif kind == 'stars':
            mb.add(slab(star_pts(5, 0.22, 0.1), 0.035, bevel=0.01), F.glow(main, 1.4), loc=(x, -0.05, 0))
            mb.add(slab(star_pts(5, 0.1, 0.045), 0.04), F.glow('white', 1.8), loc=(x, -0.06, 0.01))
        elif kind == 'radar':
            mb.add(torus(0.21, 0.025, 24, 6), F.metal('steel'), loc=(x, -0.04, 0), rot=(R(90), 0, 0))
            mb.add(cyl(0.2, 0.012, 24, z0=-0.006), mat_('glass', 'green'), loc=(x, -0.04, 0), rot=(R(90), 0, 0))
            for rr in (0.07, 0.14):
                mb.add(torus(rr, 0.006, 20, 3), F.glow('lime', 1.4), loc=(x, -0.05, 0), rot=(R(90), 0, 0))
            mb.add(slab([(0, 0), (0.18, 0.04), (0.17, 0.09)], 0.01), F.glow('lime', 2.0), loc=(x, -0.055, 0), rot=(0, R(-30 * sx), 0))
            mb.add(sphere(0.022, 8, 4), F.glow('red', 2.0), loc=(x + 0.08, -0.06, 0.08))
        elif kind == 'laser':
            mb.add(box(0.44, 0.06, 0.12, bevel=0.03, segs=1), F.dark('charcoal', 'gloss'), loc=(x, -0.04, 0.02))
            mb.add(box(0.4, 0.02, 0.03), F.glow(glow_ or 'red', 2.4), loc=(x, -0.075, 0.02))
            for k in range(3):
                mb.add(box(0.012, 0.24, 0.012), F.glow(glow_ or 'red', 2.0), loc=(x - 0.12 + 0.12 * k, -0.2, 0.02), rot=(0, 0, R(sx * (6 - 6 * k))))
        elif kind == 'blocks':
            for i in range(3):
                for j in range(3):
                    c = main if (i + j) % 2 else second
                    if i == 1 and j == 1:
                        c = 'ink'
                    mb.add(box(0.12, 0.08, 0.12), F.main(c, 'plastic'), loc=(x + (i - 1) * 0.125, -0.04, (j - 1) * 0.125))
        elif kind == 'jelly':
            mb.add(sphere(0.22, 20, 10), mat_('jelly', main), loc=(x, -0.02, 0), scale=(1, 0.75, 1.05))
            mb.add(sphere(0.07, 12, 6), mat_('jelly', second), loc=(x, -0.11, -0.02))
            mb.add(sphere(0.04, 8, 4), F.glow('white', 1.0), loc=(x - 0.08 * sx, -0.14, 0.09))
        elif kind == 'brows':
            pts = [Vector((x - sx * 0.2, fy(x - sx * 0.2, 0.3, 0.03), 0.28)), Vector((x, fy(x, 0.36, 0.05), 0.36)), Vector((x + sx * 0.2, fy(x + sx * 0.2, 0.3, 0.02), 0.31))]
            mb.add(tube(pts, [0.06, 0.08, 0.05], 8), F.main(main, 'fur'))
            for k in range(5):
                t = k / 4
                p = pts[0].lerp(pts[2], t) + Vector((0, -0.03, 0.05 * math.sin(math.pi * t)))
                mb.add(cone(0.035, 0.08, 6), F.main(main, 'fur'), loc=p, rot=(R(-20 * sx), R(sx * (30 - 60 * t)), 0))
    if kind in ('code', 'laser', 'radar', 'blocks'):
        mb.add(tube([Vector((-EX + 0.1, -0.05, 0.05)), Vector((0, -0.08, 0.07)), Vector((EX - 0.1, -0.05, 0.05))], 0.025, 6), F.dark('charcoal'))
        temples(mb, F.dark('charcoal'), EX + 0.22, -0.04)
    if kind == 'sparkle':
        mb.add(tube([Vector((-EX + 0.19, -0.04, 0.04)), Vector((0, -0.07, 0.07)), Vector((EX - 0.19, -0.04, 0.04))], 0.018, 6), F.trim('pink'))
    I.node(mb)


# ================================================================ face
def beard(I, kind='wizard', main='white', second=None, stuff=None, glow_=None):
    """A beard round the bottom of the grin, hanging down the front: it frames the mouth, never covers it."""
    F = I.F
    m = F.main(main, stuff)
    m2 = F.main(second, stuff) if second else m
    mb = MB()
    top = MZ - 0.02
    if kind == 'goatee':
        p = Vector((0, fy(0, MB_Z - 0.04, 0.03), MB_Z - 0.04))
        mb.add(tube([p + Vector((0, 0, 0.03)), p + Vector((0, -0.04, -0.06)), p + Vector((0, -0.02, -0.15))], [0.06, 0.05, 0.01], 8), m)
        if second:
            for sx in (-1, 1):
                q = Vector((sx * 0.2, fy(sx * 0.2, MZ + 0.02, 0.03), MZ + 0.02))
                mb.add(tube([q + Vector((-sx * 0.14, -0.005, 0)), q, q + Vector((sx * 0.06, 0.02, -0.04))], [0.02, 0.035, 0.01], 6), m2)
        I.node(mb)
        return
    if kind == 'rocket_goatee':
        p = Vector((0, fy(0, MB_Z - 0.02, 0.03), MB_Z - 0.02))
        mb.add(tube([p + Vector((0, 0, 0.03)), p + Vector((0, -0.04, -0.06)), p + Vector((0, -0.03, -0.17))], [0.07, 0.065, 0.02], 10), m)
        for sx in (-1, 1):
            mb.add(slab([(0, 0.0), (0.07, -0.05), (0.06, -0.1), (0.0, -0.06)], 0.02, bevel=0.006), m2, loc=p + Vector((sx * 0.05, -0.03, -0.04)), scale=(sx, 1, 1))
        mb.add(cone(0.03, 0.08, 8), F.glow('orange', 1.6) if F.tier >= 1 else F.main('orange'), loc=p + Vector((0, -0.03, -0.19)), rot=(R(180), 0, 0))
        I.node(mb)
        return
    length = {'wizard': 0.33, 'wisdom': 0.38, 'cloud': 0.32, 'forked': 0.34}.get(kind, 0.3)   # the floor is 0.48 below the grin
    # a U of tufts from cheek to cheek under the grin, then the beard's body hanging below it
    n = 15
    roll, rr_ = [], []
    for k in range(n):
        t = k / (n - 1)
        a = math.pi * t
        x = -0.4 * math.cos(a)
        z = MB_Z - 0.05 + (top + 0.02 - MB_Z) * (abs(math.cos(a)) ** 1.5)
        roll.append(Vector((x, fy(x, z, 0.05), z)))
        rr_.append(0.07 + 0.03 * math.sin(a) + 0.012 * math.sin(k * 2.3))
    if kind == 'cloud':
        for k, p in enumerate(roll[::2]):
            mb.add(sphere(rr_[k * 2] * 1.3, seg(9), seg(5)), m if k % 3 else m2, loc=p)
    else:
        mb.add(tube(roll, rr_, 10), m)
    body_top = MB_Z - 0.02
    if kind == 'forked':
        for sx in (-1, 1):
            pts = [Vector((sx * 0.08, fy(sx * 0.08, body_top, 0.04), body_top)), Vector((sx * 0.1, -0.02, body_top - length * 0.45)), Vector((sx * 0.13, -0.0, body_top - length))]
            mb.add(tube(pts, [0.11, 0.08, 0.012], 10), m)
            mb.add(torus(0.05, 0.016, 12, 4), F.trim(second or 'red'), loc=pts[1] + Vector((sx * 0.0, 0, -0.05)), scale=(1.6, 1, 1))
    elif kind == 'cloud':
        for k in range(9):
            t = k / 8
            x = 0.2 * math.sin(k * 2.1)
            z = body_top - length * t
            mb.add(sphere(0.12 - 0.05 * t, seg(9), seg(5)), m if k % 2 else m2, loc=(x, fy(0, max(z, -0.85), 0.06) if z > -0.85 else 0.05, z))
    else:
        # the beard's body: three locks of cotton balls, wide under the chin, tapering to a point
        for c in range(3):
            xc = (c - 1) * 0.1
            pts, rs = [], []
            for i in range(6):
                t = i / 5
                z = body_top - length * t
                x = xc * (1 - t) ** 1.2 + 0.03 * math.sin(i * 1.7 + c)
                y = (fy(x, z, 0.05) if z > -0.86 else 0.0) - 0.03 - 0.02 * (1 - abs(c - 1))
                pts.append(Vector((x, y, z)))
                rs.append((0.155 - 0.12 * t) * (1.0 if c == 1 else 0.88))
            mb.add(tube(pts, rs, 10), m if c != 1 else m2)
        if kind == 'wisdom':
            mb.add(torus(0.07, 0.022, 16, 6), F.gold() if F.tier >= 4 else F.trim('gold'), loc=(0, 0.0, body_top - length * 0.7), scale=(1.2, 1, 0.8))
            mb.add(gem(0.04, 0.015, 0.04, 6), F.gem('dia'), loc=(0, -0.05, body_top - length * 0.7), rot=(R(-90), 0, 0))
    if glow_:
        for k in range(5):
            mb.add(slab(star_pts(4, 0.035, 0.01), 0.01), F.glow(glow_, 1.8), loc=(-0.2 + 0.1 * k, -0.15, MB_Z - 0.15 - 0.08 * (k % 2)))
    between_legs(I.node(mb))


LEG_TOP = 0.48        # the Sendling's legs come out of its hull up to here; between them there is 0.24 of room
LEG_GAP = 0.11


def between_legs(ob):
    """Narrows what hangs below the legs' tops to the room between them (a beard's body: a running leg would come
    through anything wider), easing in over the 0.06 above."""
    vs = [v for v in ob.data.vertices if v.co.z + FZ < LEG_TOP]
    wide = max((abs(v.co.x) for v in vs), default=0.0)
    if wide <= LEG_GAP:
        return
    f = LEG_GAP / wide
    for v in ob.data.vertices:
        t = min(1.0, max(0.0, (LEG_TOP + 0.06 - (v.co.z + FZ)) / 0.06))
        v.co.x *= 1 - (1 - f) * t * t * (3 - 2 * t)


SEAT_TOP = 0.56       # a body piece's seat covers the hull below about here (t_body.py seat(), the owner 2026-12-04)
SEAT_CLEAR = 0.03     # how far out from the hull what hangs over it lies: over the seat and its hem


def over_seat(item):
    """What a face piece hangs below the hem (a beard, a goatee, a tongue) lies over a body piece's seat, never
    through it: every point of its front below SEAT_TOP at least SEAT_CLEAR off the hull, moved forward only (so it
    keeps its width between the legs: between_legs), easing in over the 0.04 above. Under the hull's bottom curve the
    hull is taken as it is a little above."""
    for ob in item.rig.root.children:
        if ob.type != 'MESH' or ob.location.length > 1e-6:
            continue
        moved = False
        for v in ob.data.vertices:
            z = v.co.z + FZ
            x, y = v.co.x, v.co.y + FY
            if z >= SEAT_TOP + 0.04 or y >= 0:
                continue
            want = hull_r(max(z, Z0 + 0.04)) + SEAT_CLEAR * min(1.0, (SEAT_TOP + 0.04 - z) / 0.04)
            if abs(x) < want and math.hypot(x, y) < want:
                v.co.y = -math.sqrt(want * want - x * x) - FY
                moved = True
        if moved:
            ob.data.update()


def moustache(I, kind='curly', main='cocoa', stuff=None):
    F = I.F
    m = F.main(main, stuff)
    mb = MB()
    z = MZ + 0.02
    for sx in (-1, 1):
        if kind == 'curly':
            pts = [Vector((0, 0, 0)), Vector((sx * 0.1, -0.01, -0.02)), Vector((sx * 0.2, 0.0, -0.01)), Vector((sx * 0.27, 0.02, 0.05)), Vector((sx * 0.24, 0.0, 0.1)), Vector((sx * 0.19, -0.01, 0.07))]
            r = [0.04, 0.05, 0.04, 0.03, 0.02, 0.012]
        elif kind == 'horseshoe':
            pts = [Vector((0, 0, 0)), Vector((sx * 0.14, -0.005, -0.01)), Vector((sx * 0.26, 0.0, -0.06)), Vector((sx * 0.29, 0.02, -0.2)), Vector((sx * 0.29, 0.03, -0.3))]
            r = [0.045, 0.05, 0.045, 0.04, 0.03]
        pts = [Vector((p.x, fy(p.x, z + p.z, 0.035) + p.y, z + p.z)) for p in pts]
        mb.add(tube(pts, r, 8), m)
    I.node(mb)


def chops(I, main='brown', stuff='fur'):
    F = I.F
    mb = MB()
    for sx in (-1, 1):
        bm = bmesh.new()
        pts = []
        for i in range(7):
            t = i / 6
            phi = sx * (62 - 8 * t)
            dz = -0.02 - 0.42 * t
            pts.append(surf(phi, dz, 0.03))
        mb.add(tube(pts, [0.05, 0.07, 0.085, 0.09, 0.09, 0.08, 0.04], 8), F.main(main, stuff))
    I.node(mb)


def ears(I, kind='elf', main='lime', second='pink', stuff='felt'):
    F = I.F
    mb = MB()
    for sx in (-1, 1):
        base = surf(sx * 92, EAR, -0.01)            # (at the ear point, clear of a raised arm and a collar)
        if kind == 'elf':
            ol = [(-0.04, -0.12), (0.1, -0.1), (0.42, 0.24), (0.06, 0.12), (-0.04, 0.08)]
            mb.add(slab(ol, 0.06, bevel=0.02), F.main(main, stuff), loc=base + Vector((0, 0.02, 0)), rot=(0, 0, R(-sx * 12)), scale=(sx, 1, 1))
            mb.add(slab([(0.02, -0.06), (0.1, -0.05), (0.32, 0.18), (0.06, 0.07)], 0.03), F.main(second, stuff), loc=base + Vector((0, -0.01, 0)), rot=(0, 0, R(-sx * 12)), scale=(sx, 1, 1))
    I.node(mb)


EAR = 0.12   # the ear point, above the eyes' middle: high enough that a raised arm in a sleeve (up to 1.02 at the side)
             # passes under whatever hangs there


def side_bits(I, kind, main='gold', second='pink', glow_=None):
    """Things on the sides of the head: earrings, studs, headphones, headsets."""
    F = I.F
    mb = MB()
    for sx in (-1, 1):
        ear = surf(sx * 90, EAR, 0.0)
        out = Vector((sx, 0, 0))
        if kind == 'earrings':
            p = ear + out * 0.02
            mb.add(sphere(0.025, 8, 4), F.main(main, 'gloss'), loc=p)
            mb.add(torus(0.055, 0.016, 18, 6), F.main(main, 'gloss'), loc=p + Vector((sx * 0.01, 0, -0.06)), rot=(0, R(90), 0))
            mb.add(sphere(0.035, 10, 5), F.main(second, 'gloss'), loc=p + Vector((sx * 0.01, 0, -0.1)))
        elif kind == 'studs':
            p = ear + out * 0.02
            for j in range(5):
                a = 2 * math.pi * j / 5
                mb.add(sphere(0.03, 8, 4), F.main(main, 'gloss'), loc=p + Vector((0, 0.04 * math.cos(a), 0.04 * math.sin(a))), scale=(0.5, 1, 1))
            mb.add(sphere(0.025, 8, 4), F.gem(second) if F.tier >= 3 else F.main(second), loc=p + out * 0.01)
            mb.add(tube([p, p + Vector((0, 0.0, -0.06))], 0.006, 4), F.trim('gold'))
            mb.add(slab(flower_pts(5, 0.035), 0.01), F.main(main, 'gloss'), loc=p + Vector((sx * 0.005, 0, -0.08)), rot=(0, 0, R(90)), scale=(1, 1, 1))
        elif kind == 'earmuffs':
            # a fluffy muff over each ear: a big fur puff, tufts round its rim
            fur = F.main(main, 'fur')
            p = ear + out * 0.05
            mb.add(sphere(0.115, 14, 7), fur, loc=p, scale=(0.62, 1, 1))
            for j in range(8):
                a = 2 * math.pi * j / 8
                mb.add(sphere(0.045, 8, 4), fur, loc=p + Vector((sx * 0.02, 0.1 * math.cos(a), 0.1 * math.sin(a))))
        elif kind in ('headphones', 'headset', 'signal'):
            cup = F.main(main, 'gloss' if F.tier >= 2 else 'plastic')
            if kind == 'headphones' or sx > 0:
                mb.add(cyl(0.12, 0.08, seg(20), z0=-0.04, bevel=0.02), cup, loc=ear + out * 0.04, rot=(0, R(90), 0))
                mb.add(cyl(0.1, 0.05, seg(20), z0=-0.025, bevel=0.015), F.main(second, 'cloth'), loc=ear + out * 0.0, rot=(0, R(90), 0))
            if kind == 'headphones':
                mb.add(torus(0.07, 0.015, 16, 4), F.trim(second) if F.tier >= 1 else cup, loc=ear + out * 0.082, rot=(0, R(90), 0))
            if kind in ('headset', 'signal') and sx > 0:
                p = ear + out * 0.05
                # (forward along the head first, then down the cheek: clear of an arm swinging forward)
                boom = [p, Vector((0.44, fy(0.44, EAR - 0.1, 0.06), EAR - 0.1)), Vector((0.32, fy(0.32, MZ - 0.04, 0.06), MZ - 0.04))]
                mb.add(tube(boom, 0.014, 6), cup)
                mb.add(sphere(0.035, 10, 5), F.main('charcoal', 'plastic'), loc=boom[-1])
                if kind == 'signal':
                    mb.add(cyl(0.012, 0.3, 6), F.metal('silver'), loc=p + Vector((0.02, 0.02, 0.05)), rot=(0, R(-12), 0))
                    tip = p + Vector((0.02 + 0.3 * math.sin(R(-12)) * -1, 0.02, 0.35))
                    mb.add(sphere(0.035, 10, 5), F.glow(glow_ or 'lime', 2.0), loc=tip)
                    for k, rr in enumerate((0.07, 0.11)):
                        mb.add(torus(rr, 0.008, 16, 3, arc=R(120), a0=R(30)), F.glow(glow_ or 'lime', 1.6), loc=tip, rot=(R(90), 0, 0))
    if kind in ('headphones', 'headset', 'signal', 'earmuffs'):
        # the band: from one ear cup up the side of the head, over its tip and down to the other, a little off the
        # surface all the way (a fixed arc out in front of the face floated clear of the head)
        thick = 0.035 if kind == 'headphones' else 0.024 if kind == 'earmuffs' else 0.018
        off = thick + 0.012
        z0, z1 = EAR + 0.1, TOP_Z - FZ - 0.006
        side = [surf(90, z0 + (z1 - z0) * (1 - (1 - k / 9) ** 1.6), off) for k in range(10)]
        tip = Vector((0.0, -FY, TOP_Z - FZ + off))
        top = [Vector((-p.x, p.y, p.z)) for p in side] + [tip] + side[::-1]
        mtl = F.main(main, 'gloss' if F.tier >= 2 else 'plastic') if kind == 'headphones' else F.main(second, 'plastic') if kind == 'earmuffs' else F.dark('charcoal')
        mb.add(tube(top, thick, 8 if kind == 'headphones' else 6), mtl)
    I.node(mb)


def face_mask(I, kind='hero', main='red', trim='gold', feather=None):
    """A mask round the eyes: a ring round each (the eyes look out through it), joined at the nose."""
    F = I.F
    m = F.main(main)
    mb = MB()
    y = -0.045
    for sx in (-1, 1):
        mb.add(ring2(0.215, 0.29, 0.04, 28, sz=1.12), m, loc=(sx * EX, y, 0))
        tip = [(0.0, 0.08), (0.18, 0.12 if kind == 'party' else 0.04), (0.1, -0.06)]
        mb.add(slab([(sx * x, z) for x, z in tip][:: 1 if sx > 0 else -1], 0.04, bevel=0.01), m, loc=(sx * (EX + 0.27), y + 0.03, 0.04))
    mb.add(box(0.12, 0.05, 0.14, bevel=0.03), m, loc=(0, y - 0.03, 0.05))
    if kind == 'party':
        for sx in (-1, 1):
            mb.add(torus(0.29, 0.014, 28, 4), F.trim(trim), loc=(sx * EX, y - 0.022, 0), rot=(R(90), 0, 0), scale=(1, 1.12, 1))
        if feather:
            pts = [Vector((0.48, y + 0.02, 0.1)), Vector((0.56, y + 0.0, 0.3)), Vector((0.5, y + 0.02, 0.48)), Vector((0.42, y + 0.06, 0.56))]
            mb.add(tube(pts, [0.03, 0.06, 0.05, 0.006], 8), F.main(feather, 'felt'))
            mb.add(tube(pts, 0.006, 4), F.trim(trim))
        for k in range(6):
            a = R(100 + 30 * k)
            mb.add(gem(0.02, 0.008, 0.02, 6), F.gem(['ruby', 'dia', 'emerald'][k % 3]), loc=(-EX + 0.29 * math.cos(a), y - 0.03, 0.29 * 1.12 * math.sin(a)), rot=(R(-90), 0, 0))
    else:
        mb.add(slab(S_pts(), 0.015), F.main('lime') if F.tier < 3 else F.glow('lime'), loc=(0, y - 0.06, 0.08), scale=(0.12, 1, 0.12))
    for sx in (-1, 1):
        pts = [Vector((sx * (EX + 0.38), y + 0.04, 0.04)), Vector((sx * 0.56, 0.1, 0.06)), Vector((sx * 0.5, 0.35, 0.06))]
        mb.add(tube(pts, 0.012, 4), F.main(main, 'cloth'))
    I.node(mb)


def mouth_bits(I, kind, main='white', second='pink', glow_=None):
    """Things at the grin: fangs, braces, a tongue, gum, a burp, a cute mouth. They sit on it, never fill it."""
    F = I.F
    mb = MB()
    top_y = fy(0, MZ, 0.0)
    if kind == 'fangs':
        for sx in (-1, 1):
            x = sx * 0.12
            p = Vector((x, fy(x, MZ, 0.005), MZ + 0.005))
            mb.add(cone(0.035, 0.11, 10), F.main(main, 'gloss'), loc=p, rot=(R(180), 0, 0))
        mb.add(tube([Vector((x_, fy(x_, MZ, 0.01), MZ + 0.012)) for x_ in [-0.24 + 0.06 * k for k in range(9)]], 0.014, 6), F.main(second, 'gloss'))
    elif kind == 'braces':
        xs = [-0.22 + 0.055 * k for k in range(9)]
        for x in xs:
            p = Vector((x, fy(x, MZ - 0.03, 0.0), MZ - 0.03))
            mb.add(box(0.05, 0.03, 0.06, bevel=0.012), F.main('white', 'gloss'), loc=p)
            mb.add(box(0.022, 0.02, 0.022), F.metal('silver'), loc=p + Vector((0, -0.018, 0)))
        mb.add(tube([Vector((x, fy(x, MZ - 0.03, 0.03), MZ - 0.03)) for x in xs], 0.006, 4), F.metal('silver'))
        for x in (xs[0], xs[-1]):
            mb.add(box(0.03, 0.025, 0.03), F.main(second, 'gloss'), loc=(x, fy(x, MZ - 0.03, 0.02), MZ - 0.03))
    elif kind == 'tongue':
        root = Vector((0, fy(0, MZ - 0.17, 0.0), MZ - 0.17))
        pts = [root, root + Vector((0, -0.1, -0.02)), root + Vector((0, -0.2, -0.1)), root + Vector((0, -0.22, -0.2))]
        mb.add(tube(pts, [0.09, 0.1, 0.09, 0.05], 12), mat_('jelly', main), scale=(1.3, 1, 1))
        mb.add(tube([root + Vector((0, -0.12, 0.02)), root + Vector((0, -0.21, -0.08))], 0.012, 4), mat_('jelly', second))
    elif kind == 'gum':
        p = Vector((0, fy(0, MZ - 0.12, 0.0), MZ - 0.12))
        mb.add(sphere(0.18, 20, 10), mat_('jelly', main), loc=p + Vector((0, -0.2, 0.0)))
        mb.add(sphere(0.05, 10, 5), F.glow('white', 0.8), loc=p + Vector((-0.07, -0.33, 0.07)))
        mb.add(tube([p + Vector((0, 0.0, 0)), p + Vector((0, -0.06, 0))], 0.06, 8), F.main(main, 'gloss'))
    elif kind == 'burp':
        root = Vector((0, fy(0, MZ - 0.1, 0.0), MZ - 0.1))
        cols = ['red', 'orange', 'yellow', 'green', 'royal', 'violet']
        for k, c in enumerate(cols):
            rr = 0.36 - 0.045 * k
            pts = [root + Vector((-0.0, -0.02, 0.06 - 0.045 * k)) + Vector((0, -rr * math.sin(math.pi * t), rr * (1 - math.cos(math.pi * t)) * 0.0)) + Vector((0, 0, -0.0)) for t in [0]]
            arc = [root + Vector((0.0, -0.05 - rr * math.sin(math.pi * t * 0.9), (0.06 - 0.045 * k) + rr * 0.9 * math.sin(math.pi * t * 0.9) * 0.0 + 0.32 * math.sin(math.pi * t) - 0.4 * t)) for t in [i / 10 for i in range(11)]]
            mb.add(tube(arc, 0.024, 6), F.glow(c, 1.3) if F.tier >= 4 else F.main(c, 'gloss'))
        end = arc[-1]
        for k in range(5):
            a = 2 * math.pi * k / 5
            mb.add(sphere(0.07, 10, 5), F.main('white', 'cotton'), loc=end + Vector((0.08 * math.cos(a), -0.02, 0.06 * math.sin(a))))
    elif kind == 'cute':
        p = Vector((0, fy(0, MZ - 0.1, 0.06), MZ - 0.1))
        mb.add(slab(heart_pts(0.26, 18), 0.07, bevel=0.025), F.main(main, 'gloss'), loc=p, rot=(0, 0, 0))
        mb.add(tube([Vector((-0.06, p.y - 0.045, p.z + 0.005)), Vector((0, p.y - 0.05, p.z - 0.02)), Vector((0.06, p.y - 0.045, p.z + 0.005))], 0.012, 6), F.main(second, 'gloss'))
        mb.add(sphere(0.02, 8, 4), F.glow('white', 1.0), loc=(-0.05, p.y - 0.06, p.z + 0.05))
        for sx in (-1, 1):
            mb.add(slab(heart_pts(0.08, 12), 0.015), F.main('pink', 'gloss'), loc=(sx * 0.38, fy(sx * 0.38, -0.22, 0.01), -0.22))
    I.node(mb)


def cheek_bits(I, kind, main='brown', second='white'):
    F = I.F
    mb = MB()
    if kind == 'freckles':
        for sx in (-1, 1):
            for k, (dx, dz) in enumerate(((0.0, 0.0), (0.06, 0.04), (0.11, -0.01), (0.04, -0.05), (-0.05, -0.02), (0.08, -0.07), (-0.02, 0.06), (0.13, 0.05))):
                x = sx * (0.31 + dx)
                z = -0.12 + dz
                mb.add(sphere(0.026, 8, 4), F.main(main), loc=(x, fy(x, z, 0.004), z), scale=(1, 0.45, 1))
    elif kind == 'bandage':
        x, z = 0.3, 0.38
        p = Vector((x, fy(x, z, 0.012), z))
        n = (hull_normal(math.degrees(math.atan2(x, 0.4)), FZ + z))
        for a in (35, -35):
            bm = slab(rrect_pts(0.22, 0.07, 0.03), 0.015, bevel=0.005)
            put(mb, bm, F.main(main, 'cloth'), p, n, spin_=a)
            put(mb, slab(rrect_pts(0.07, 0.05, 0.01), 0.018), F.main(second, 'cloth'), p, n, spin_=a)
    elif kind == 'garland':
        cols = ['pink', 'yellow', 'white', 'orange', 'magenta']
        for k in range(16):
            phi = 360 * k / 16
            z = -0.56 + 0.18 * (1 - math.cos(R(phi))) / 2
            p = on_hull(phi, FZ + z, 0.04)
            p = Vector((p.x, p.y - FY, z))
            mb.add(slab(flower_pts(5, 0.08, 0.42, 2), 0.03), F.main(cols[k % len(cols)]), loc=p, rot=(R(90 - 30), 0, R(phi)))
            mb.add(sphere(0.022, 6, 3), F.main('yellow' if cols[k % len(cols)] != 'yellow' else 'orange'), loc=p + Vector((math.sin(R(phi)), -math.cos(R(phi)), 0)) * 0.02)
    I.node(mb)


def nose(I, main='red', glow_=True):
    """A round nose on the face, between the eyes and the grin (a reindeer's glows), with a little shine."""
    F = I.F
    mb = MB()
    z = -0.175
    p = Vector((0, fy(0, z, 0.055), z))
    mb.add(sphere(0.08, 20, 10), F.glow(main, 1.5) if glow_ else F.main(main, 'gloss'), loc=p)
    mb.add(sphere(0.02, 8, 4), F.glow('white', 1.0), loc=p + Vector((-0.03, -0.06, 0.035)))
    I.node(mb)
