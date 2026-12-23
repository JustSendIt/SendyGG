# Feet slot templates (slot 10, the owner 2026-12-04: "a shoe slot"). A pair of shoes is two parts, one on each leg's
# hip pivot (sendling.py: Leg_<side> at (±0.2, 0, 0.415)), named Leg_L / Leg_R: the game hangs them on the legs
# (avatar.js onLimbs), so each shoe walks, runs and kicks with its foot, as a trouser leg does. The item's root sits on
# Attach_Body like a body piece's. Each foot ends in a booted tip, an egg 0.15 wide, 0.2 long and 0.1 high under the
# fin-leg (BOOT), its sole on the ground at rest: a shoe is built round it, flush (no gap, no float), its sole flat on
# the ground, its collar round the leg where the leg comes out of it. Everything is in the leg's own space, x away from
# the body (times the side), -y forward.
from wkit import *

BZ = BODY_Z
HIP = 0.415                       # the hip pivots' height: the ground is HIP below them
GROUND = -HIP
BOOT = (0.07, -0.05, -0.315)      # the boot's centre on the leg (x times the side) and its half sizes
BOOT_R = (0.15, 0.2, 0.1)
COLLAR_Z = -0.21                  # where the leg comes out of a low shoe


def leg_span(z):
    """The fin-leg's outline at height z (sendling.py: (-0.07, 0.06), (0.13, 0.08), (0.16, -0.29), (-0.02, -0.29)):
    the middle of it (x, away from the body) and half its width. It is 0.15 deep (y)."""
    t = (z + 0.29) / 0.35
    lo = -0.02 - 0.05 * t
    hi = 0.16 - 0.03 * (z + 0.29) / 0.37
    return (lo + hi) / 2, (hi - lo) / 2


def upper(sx, grow=1.08, top=1.12, point=0.0, square=0.0, sole=0.026, rows=9, cols=18):
    """The shoe's upper: the boot's egg grown by `grow` (its top by `top`), flattened onto its sole; `point` narrows
    the toe (a cowboy boot's), `square` squares it (a loafer's)."""
    cx, cy, cz = BOOT[0] * sx, BOOT[1], BOOT[2]
    ax, ay, az = BOOT_R[0] * grow, BOOT_R[1] * grow, BOOT_R[2] * top
    bm = sphere(1.0, cols, rows)
    floor = GROUND + sole
    for v in bm.verts:
        x, y, z = v.co.x * ax, v.co.y * ay, v.co.z * az
        if y < 0:
            # a pointed toe runs out past the boot's and narrows only there; a square one fills out its corners
            f = (-y / ay) ** 2
            y *= 1.0 + point * 0.5 * f
            x *= 1.0 + square * f * (1 - f) * 2.2
            past = max(0.0, (-y - BOOT_R[1] * 0.98) / (ay * (1 + point * 0.5) - BOOT_R[1] * 0.98 + 1e-6))
            x *= 1.0 - point * past
        v.co = Vector((cx + x, cy + y, max(cz + z, floor)))
    return bm


def sole_ring(sx, grow=1.1, z=0.0, h=0.03):
    """The sole: a flat slab under the upper's footprint, a little proud of it, on the ground."""
    cx, cy = BOOT[0] * sx, BOOT[1]
    return cyl(1.0, h, 18, z0=0.0), dict(loc=(cx, cy, GROUND - 0.004 + z), scale=(BOOT_R[0] * grow, BOOT_R[1] * grow, 1.0))


def shaft(mb, sx, mtl, z_lo, z_hi, pad=0.022, flare=0.0, segs=14):
    """A boot's shaft round the leg from z_lo up to z_hi, `pad` out from it (`flare` more at the top)."""
    prof = []
    for k in range(5):
        z = z_lo + (z_hi - z_lo) * k / 4
        _, half = leg_span(z)
        prof.append((half + pad + flare * (k / 4) ** 2, z))
    xm, _ = leg_span((z_lo + z_hi) / 2)
    mb.add(lathe(prof, segs, caps=False), mtl, loc=(xm * sx, 0.0, 0.0), scale=(1.0, (0.075 + pad) / (leg_span(z_hi)[1] + pad), 1.0))
    xt, ht = leg_span(z_hi)
    return (xt * sx, ht + pad + flare, z_hi)


def collar(mb, sx, mtl, z=COLLAR_Z, r=0.016, pad=0.012):
    """A rolled edge round the leg where it comes out of the shoe."""
    xm, half = leg_span(z)
    mb.add(torus(1.0, r, 14, 4), mtl, loc=(xm * sx, -0.005, z), scale=(half + pad, 0.075 + pad, 1.0))


def on_top(sx, y, lift=0.0, grow=1.08, top=1.12):
    """The point on top of the upper at y (forward: -y), `lift` above it."""
    cx, cy, cz = BOOT[0] * sx, BOOT[1], BOOT[2]
    t = max(-1.0, min(1.0, (y - cy) / (BOOT_R[1] * grow)))
    return Vector((cx, y, cz + BOOT_R[2] * top * math.sqrt(max(0.0, 1 - t * t)) + lift))


def laces(mb, sx, mtl, n=3, y0=-0.17, y1=-0.05, w=0.1):
    for k in range(n):
        y = y0 + (y1 - y0) * k / max(1, n - 1)
        p = on_top(sx, y, 0.004)
        mb.add(box(w, 0.016, 0.014, bevel=0.005, segs=1), mtl, loc=p, rot=(R(18), 0, 0))


def side_mark(mb, sx, kind, mtl, size=0.08, y=-0.04, z=None):
    """An emblem on the shoe's outer side."""
    cx, cy, cz = BOOT[0] * sx, BOOT[1], BOOT[2]
    z = cz if z is None else z
    t = (y - cy) / (BOOT_R[1] * 1.08)
    x = cx + sx * BOOT_R[0] * 1.08 * math.sqrt(max(0.0, 1 - t * t)) * 0.98
    pts = glyph(kind) if isinstance(kind, str) else kind
    mb.add(slab(pts, 0.012, bevel=0.003), mtl, loc=(x + sx * 0.004, y, z), rot=(0, 0, R(90 * sx)), scale=(size, 1.0, size))


def pair(I, build):
    """Both shoes: build(mb, sx) in the leg's space, each its own part on its leg's pivot."""
    for side, sx in (('L', -1), ('R', 1)):
        mb = MB()
        build(mb, sx)
        I.node(mb, name=f'Leg_{side}', loc=(sx * 0.2, 0.0, HIP - BZ))


def shoes(I, kind='sneaker', main='red', second='white', sole='white', lace='white', mark=None, mark_col='white',
          glow_=None, pom=None, gem=None, trim=None):
    """A pair of shoes of `kind`: sneaker, hightop, slipper, loafer, crystal, rain, duck, hiking, ranch, moon, rocket, jet."""
    F = I.F
    rubber = lambda c: F.main(c, 'rubber')

    def build(mb, sx):
        if kind in ('sneaker', 'hightop', 'runner'):
            mb.add(upper(sx), F.main(main, 'cloth' if F.tier < 2 else None))
            bm, at = sole_ring(sx, h=0.034)
            mb.add(bm, F.glow(glow_) if glow_ else rubber(sole), **at)
            mb.add(sphere(1.0, 14, 7), F.main(second, 'rubber' if F.tier < 2 else None), loc=(BOOT[0] * sx, BOOT[1] - 0.15, GROUND + 0.045), scale=(0.115, 0.085, 0.05))  # the toe cap
            laces(mb, sx, F.main(lace, 'cloth'))
            if kind == 'hightop':
                top = shaft(mb, sx, F.main(main, 'cloth' if F.tier < 2 else None), BOOT[2], -0.14, pad=0.02)
                collar(mb, sx, F.main(second, 'cloth'), z=-0.14, r=0.018, pad=0.022)
                laces(mb, sx, F.main(lace, 'cloth'), n=2, y0=-0.1, y1=-0.07, w=0.09)
            else:
                collar(mb, sx, F.main(second, 'cloth'))
            if mark:
                side_mark(mb, sx, mark, F.glow(mark_col) if glow_ else F.main(mark_col, 'plastic'), size=0.07, y=-0.03, z=BOOT[2] + 0.005)
            if kind == 'runner':
                mb.add(torus(1.0, 0.01, 18, 3), F.glow(glow_ or mark_col), loc=(BOOT[0] * sx, BOOT[1], GROUND + 0.05), scale=(BOOT_R[0] * 1.07, BOOT_R[1] * 1.07, 1.0))
        elif kind == 'slipper':
            fluff = F.main(main, 'fur')
            mb.add(upper(sx, grow=1.1, top=1.1, sole=0.02), fluff)
            bm, at = sole_ring(sx, grow=1.08, h=0.022)
            mb.add(bm, F.main(second, 'felt'), **at)
            collar(mb, sx, F.main(second, 'fur'), r=0.026, pad=0.02)
            mb.add(sphere(0.05, 10, 6), F.main(pom or second, 'fur'), loc=on_top(sx, -0.14, 0.035))
            for k in (-1, 1):   # two felt ears on the toe: a sleepy bunny-ish slipper of our own
                mb.add(sphere(1.0, 8, 4), F.main(second, 'felt'), loc=on_top(sx, -0.09, 0.03) + Vector((k * 0.045, 0, 0.02)), scale=(0.025, 0.012, 0.05), rot=(0, R(-k * 18), 0))
        elif kind == 'loafer':
            mb.add(upper(sx, top=1.06, square=0.35), F.main(main))
            bm, at = sole_ring(sx, h=0.026)
            mb.add(bm, F.main('cocoa', 'wood'), **at)
            mb.add(box(0.07, 0.06, 0.035, bevel=0.012, segs=1), F.main('cocoa', 'wood'), loc=(BOOT[0] * sx, BOOT[1] + 0.15, GROUND + 0.02))   # the heel
            p = on_top(sx, -0.1, 0.004, top=1.06)
            mb.add(box(0.11, 0.02, 0.016, bevel=0.006, segs=1), F.gold(), loc=p, rot=(R(30), 0, 0))     # the gold bar across the vamp
            mb.add(sphere(0.018, 8, 4), F.gem(gem or 'dia'), loc=p + Vector((0, -0.012, 0.01)))
            collar(mb, sx, F.main(second, 'gloss'), r=0.012)
        elif kind == 'crystal':
            mb.add(upper(sx, grow=1.09, top=1.1), F.main(main, 'jelly'))
            bm, at = sole_ring(sx, h=0.026)
            mb.add(bm, F.main(second, 'glass'), **at)
            mb.add(slab(diamond_pts(0.7, 1.0), 0.03, bevel=0.008), F.gem(gem or 'dia'), loc=on_top(sx, -0.12, 0.012), rot=(R(70), 0, 0), scale=(0.07, 1.0, 0.07))
            collar(mb, sx, F.trim(trim or 'white'), r=0.012)
        else:
            # boots: an upper, a shaft up the leg, a sole
            puffy = kind == 'moon'
            g = 1.16 if puffy else 1.08
            pt = 0.5 if kind == 'ranch' else 0.0
            mat = {'rain': F.main(main, 'gloss'), 'duck': F.main(main, 'rubber'), 'hiking': F.main(main, 'felt' if F.tier < 1 else 'cloth'),
                   'ranch': F.main(main, 'satin'), 'moon': F.main(main, 'foam'), 'rocket': F.metal(main), 'jet': F.main(main, 'chrome')}[kind]
            mb.add(upper(sx, grow=g, top=g + 0.04, point=pt), mat)
            bm, at = sole_ring(sx, grow=g + 0.03, h=0.05 if kind == 'hiking' else 0.034)
            mb.add(bm, rubber(sole), **at)
            z_hi = {'rain': -0.08, 'duck': -0.15, 'hiking': -0.15, 'ranch': -0.06, 'moon': -0.1, 'rocket': -0.09, 'jet': -0.07}[kind]
            pad = 0.045 if puffy else 0.022
            shaft_mat = F.main(second, 'cloth') if kind == 'duck' else mat
            top = shaft(mb, sx, shaft_mat, BOOT[2] + 0.02, z_hi, pad=pad, flare=0.02 if kind in ('ranch', 'rain') else 0.0)
            collar(mb, sx, F.trim(trim) if trim else F.main(second, 'cloth'), z=z_hi, r=0.02 if puffy else 0.014, pad=pad + 0.004)
            if kind == 'ranch':
                mb.add(box(0.08, 0.07, 0.05, bevel=0.012, segs=1), F.main('cocoa', 'wood'), loc=(BOOT[0] * sx, BOOT[1] + 0.15, GROUND + 0.025))   # the heel
                xm, half = leg_span(-0.13)
                for k in (-1, 1):   # a stitched curl down the shaft's outer side
                    pts = [Vector((xm * sx + sx * (half + 0.026), y, z)) for y, z in ((0.0 + 0.02 * k, -0.08), (0.03 * k, -0.13), (0.0, -0.18))]
                    mb.add(tube(pts, 0.007, 4), F.main(second, 'cloth'))
                if mark:
                    side_mark(mb, sx, mark, F.trim(mark_col), size=0.06, y=0.0, z=-0.12)
            elif kind == 'rain':
                mb.add(box(0.05, 0.03, 0.035, bevel=0.01, segs=1), F.main(second, 'rubber'), loc=(top[0], 0.09, top[2] - 0.02))   # the pull tab
            elif kind == 'duck':
                laces(mb, sx, F.main(lace, 'cloth'), n=3, y0=-0.12, y1=-0.04)
                mb.add(torus(1.0, 0.012, 18, 3), F.main(second, 'cloth'), loc=(BOOT[0] * sx, BOOT[1], BOOT[2] + 0.02), scale=(BOOT_R[0] * 1.09, BOOT_R[1] * 1.09, 1.0))
            elif kind == 'hiking':
                laces(mb, sx, F.main(lace, 'cloth'), n=4, y0=-0.16, y1=-0.03)
                for k in range(5):   # the lugs round the sole
                    a = R(-90 + 45 * k)
                    mb.add(box(0.03, 0.03, 0.02, bevel=0.006, segs=1), rubber(sole), loc=(BOOT[0] * sx + 0.16 * math.cos(a) * sx, BOOT[1] + 0.21 * math.sin(a), GROUND + 0.012))
            elif puffy:
                for z in (BOOT[2] - 0.03, BOOT[2] + 0.04):
                    mb.add(torus(1.0, 0.016, 18, 3), F.main(second, 'foam'), loc=(BOOT[0] * sx, BOOT[1], z), scale=(BOOT_R[0] * 1.16, BOOT_R[1] * 1.14, 1.0))
                if mark:
                    side_mark(mb, sx, mark, F.main(mark_col, 'plastic'), size=0.07, y=0.0, z=-0.16)
            elif kind in ('rocket', 'jet'):
                xm, half = leg_span(-0.15)
                fin = [(0.0, 0.0), (0.0, 0.12), (0.07, -0.02), (0.05, -0.06)]
                for k in ((1,) if kind == 'rocket' else (1, -1)):
                    mb.add(slab([(x, z) for x, z in fin], 0.014, bevel=0.004), F.main(second, 'gloss'),
                           loc=(xm * sx + (sx if k > 0 else 0) * (half + 0.02), 0.09 if k < 0 else 0.0, -0.2),
                           rot=(0, 0, R(90 if k < 0 else 0)), scale=(sx if k > 0 else 1.0, 1.0, 1.0))
                # the heel's thruster, lit
                mb.add(cyl(0.035, 0.04, 12, z0=0.0, bevel=0.006), F.metal('steel'), loc=(BOOT[0] * sx, BOOT[1] + 0.2, GROUND + 0.07), rot=(R(-90), 0, 0))
                mb.add(sphere(0.026, 10, 5), F.glow(glow_ or 'cyan'), loc=(BOOT[0] * sx, BOOT[1] + 0.245, GROUND + 0.07))
                if kind == 'jet':
                    mb.add(torus(1.0, 0.01, 18, 3), F.glow(glow_ or 'cyan'), loc=(BOOT[0] * sx, BOOT[1], GROUND + 0.055), scale=(BOOT_R[0] * 1.12, BOOT_R[1] * 1.12, 1.0))
                    if mark:
                        side_mark(mb, sx, mark, F.gold(), size=0.06, y=0.0, z=-0.13)
        return mb

    pair(I, build)
