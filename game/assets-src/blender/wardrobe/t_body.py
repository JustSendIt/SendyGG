# Body slot templates (Attach_Body: the hull's axis at the waist, 0.936 above the ground, where the hull is 0.52
# wide). The Sendling's front is its face (the grin from 0.50 to 0.74, the blush, the eyes up to 1.29), so a
# garment wraps the sides and back and the band below the grin, and leaves the face open (NECK). The arms come
# out of the hull at the sides at 0.878 (a garment's sleeves ride them), the legs out of its bottom, the tail fin and
# thruster at the back. Third-person cameras see the back most: that is where a garment shows what it is (emblems, collars).
# Everything is built in the Sendling's space and shifted to the empty at the end.
from wkit import *

BZ = BODY_Z
HIP = 0.415                       # the Sendling's hip pivots' height (sendling.py: Leg_<side> at (±0.2, 0, 0.415))
SHOULDER_X = 0.4352               # its shoulder pivots (sendling.glb Shoulder_<side> at (±0.4352, 0, SHOULDER_Z)), the
ARM_DOWN = 40.0                   # arms pointing out 40° below level at rest
SLEEVE = 0.2                      # a sleeve's reach down the arm from the pivot: past the garment in every pose the game
                                  # lets a dressed arm take (avatar.js keepArms; audit/clip.py), its cuff clear of what
                                  # the hand holds
HEM = 0.52                        # a straight garment's lowest hem: the legs come out of the hull up to 0.49 (running)
TOP = 0.92                        # a garment's highest edge: the shoulders. Above them is the head's: glasses' arms,
                                  # earpieces, visors and hair come down the sides and back to 0.97
TO_BODY = Matrix.Translation((0, 0, -BODY_Z))
# Flush (the owner, 2026-12-04: a body piece sits on the body with no gap or float, and covers the area between the
# legs). The templates model a garment 0.035 off the hull; flush() pulls every body piece in by DROP to FLUSH off it,
# over the belly band (BAND_Z, a 0.032 tube) where it crosses it, and seat() closes the hull's underside.
FLUSH = 0.014
DROP = 0.035 - FLUSH
BAND_RING, BAND_TUBE = hull_r(BAND_Z) * 0.995, 0.032
BAND_ROWS = (-0.04, -0.02, 0.0, 0.02, 0.04)   # gshell's extra rows, so a garment follows the band


def body_r(z):
    """How far out the Sendling's body reaches at height z: the hull, or the belly band where it stands out."""
    d = z - BAND_Z
    return max(hull_r(z), BAND_RING + math.sqrt(BAND_TUBE * BAND_TUBE - d * d) if abs(d) < BAND_TUBE else 0.0)


def sleeves(I, mtl, cuff, r=0.1, length=SLEEVE, ct=0.02, extra=None):
    """A short sleeve round each arm's top, its own part on that arm's shoulder pivot: the game hangs it on the
    shoulder (avatar.js onLimbs), so it swings with the arm instead of the arm swinging out through the garment.
    extra(mb, sx): more on that sleeve (shoulder pads), modelled with the arm at rest, relative to the pivot."""
    for side, sx in (('L', -1), ('R', 1)):
        sm = MB()
        rot = (0, R(sx * (90 + ARM_DOWN)), 0)
        sm.add(lathe([(0.0, 0.0), (r * 0.75, 0.025), (r, 0.07), (r * 1.03, length)], 12, caps=False), mtl, rot=rot)
        end = Vector((sx * math.sin(R(90 + ARM_DOWN)), 0.0, math.cos(R(90 + ARM_DOWN)))) * length
        sm.add(torus(r * 1.03 + 0.004, ct, 12, 4), cuff, loc=end, rot=rot)
        if extra:
            extra(sm, sx)
        I.node(sm, name=f'Arm_{side}', loc=(sx * SHOULDER_X, 0.0, SHOULDER_Z - BZ))


def gshell(z_lo, z_hi, open_fn=None, off=0.035, cols=22, rows=10, mat_fn=None, wobble=None, base=None, top=None, tail=None):
    """A garment sheet round the hull (world z). open_fn(z): the face opening's half-angle; top(phi): a top edge
    that changes round the body (no opening then); base(z): the radius before off (default the hull's);
    wobble(phi, z): ripples (quilting, fur); mat_fn(phi, z): a material index per cell."""
    open_fn = open_fn or (lambda z: 0.0)
    base = base or hull_r
    wobble = wobble or (lambda p, z: 0.0)
    bm = bmesh.new()
    grid = []
    ts = [i / rows for i in range(rows + 1)]
    if top is None:
        # rows round the belly band too, so the flush garment follows it (flush())
        for d in BAND_ROWS:
            t = (BAND_Z + d - z_lo) / (z_hi - z_lo)
            if 0 < t < 1 and min(abs(t - u) for u in ts) * (z_hi - z_lo) > 0.006:
                ts.append(t)
        ts.sort()
    for t in ts:
        zn = z_lo + (z_hi - z_lo) * t
        o = open_fn(zn) if top is None else 0.0
        row = []
        for j in range(cols + 1):
            phi = o + (360 - 2 * o) * j / cols
            z = zn if top is None else z_lo + (top(phi) - z_lo) * t
            zz = min(max(z, Z0 + 0.003), TOP_Z - 0.003) if base is hull_r else z
            rr = base(zz) + off + wobble(phi, z)
            rr -= arm_hug(phi, z) * max(0.0, rr - hull_r(zz) - 0.035)   # (hugging the hull where the arms swing)
            a = R(phi)
            row.append(bm.verts.new((rr * math.sin(a), -rr * math.cos(a), z)))
        grid.append(row)
    rows = len(grid) - 1
    for i in range(rows):
        for j in range(cols):
            f = bm.faces.new((grid[i][j], grid[i][j + 1], grid[i + 1][j + 1], grid[i + 1][j]))
            f.smooth = True
            if mat_fn:
                c = f.calc_center_median()
                f.material_index = mat_fn((math.degrees(math.atan2(c.x, -c.y)) + 360) % 360, c.z)
    edges = dict(hem=[g.co.copy() for g in grid[0]], top=[g.co.copy() for g in grid[-1]],
                 left=[r[0].co.copy() for r in grid], right=[r[-1].co.copy() for r in grid])
    bmesh.ops.remove_doubles(bm, verts=bm.verts[:], dist=1e-5)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    f0 = bm.faces[len(bm.faces) // 2]
    c = f0.calc_center_median()
    if f0.normal.dot(Vector((c.x, c.y, 0))) < 0:
        bmesh.ops.reverse_faces(bm, faces=bm.faces[:])
    if base is not None:
        # a flared one is seen from inside too (from below, past its hem): its lining, a little in, facing in
        flared = [f for f in bm.faces if (lambda c: base(c.z) > hull_r(min(max(c.z, Z0 + 0.003), TOP_Z - 0.003)) + 0.002)(f.calc_center_median())]
        dup = bmesh.ops.duplicate(bm, geom=flared)
        for v in [g for g in dup['geom'] if isinstance(g, bmesh.types.BMVert)]:
            rr = math.hypot(v.co.x, v.co.y)
            if rr > 1e-6:
                v.co.x *= (rr - 0.004) / rr
                v.co.y *= (rr - 0.004) / rr
        bmesh.ops.reverse_faces(bm, faces=[g for g in dup['geom'] if isinstance(g, bmesh.types.BMFace)])
    return bm, edges


def neckline_pts(edges, open_fn):
    L = [p for p in edges['left'] if open_fn(p.z) > 0.5]
    Rr = [p for p in edges['right'] if open_fn(p.z) > 0.5]
    if not L:
        return []
    lo = min(L, key=lambda p: p.z)
    bottom = Vector((0, -max(hull_r(lo.z), 0.05) - 0.035, lo.z - 0.01))
    return list(reversed(L)) + [bottom] + Rr


def add_world(mb, bm, mtl):
    mb.add(bm, mtl, M=TO_BODY)


def addm(mb, bm, mats):
    multi_add(mb, bm, mats, TO_BODY)


def seat(I, mtl, z_top):
    """The hull's underside, from its bottom up under the garment's hem at z_top, flush: a body piece covers the area
    between the legs. Its own part (`Seat`): the legs come out of the hull through it, as out of a sleeve (clip.py)."""
    prof = [(r, Z0 + z) for r, z in PROF if Z0 + z < z_top - 0.01]
    prof = prof[::max(1, math.ceil((len(prof) - 1) / 5))] + [(hull_r(z_top), z_top)]   # (a few rings: the budget)
    off = FLUSH - 0.003
    out = []
    for i, (r, z) in enumerate(prof):
        (r0, z0), (r1, z1) = prof[max(0, i - 1)], prof[min(len(prof) - 1, i + 1)]
        n = math.hypot(r1 - r0, z1 - z0) or 1.0
        out.append((max(0.0, r + off * (z1 - z0) / n), z - off * (r1 - r0) / n))   # out along the profile's normal
    out[0] = (0.0, out[0][1])
    mb = MB()
    mb.add(lathe(out, 18, caps=False), mtl, M=TO_BODY)
    rr = hull_r(z_top) + off
    pipe_w(mb, [Vector((rr * math.sin(R(30 * k)), -rr * math.cos(R(30 * k)), z_top)) for k in range(13)], 0.012, mtl, 4)   # its hem
    I.node(mb, name='Seat')


def flush(item):
    """Every body piece on the body (the owner, 2026-12-04): what the templates built round the hull comes in by DROP,
    to FLUSH off the body at most, and only so far out (what hangs or flares well clear of it, a skirt's swing, an
    apron over the knees, stays). Its sleeves, trouser legs and moving parts ride their own pivots: left as they are."""
    for ob in item.rig.root.children:
        if ob.type != 'MESH' or ob.name.split('.')[0].endswith(('_Arm_L', '_Arm_R', '_Leg_L', '_Leg_R')) or ob.location.length > 1e-6:
            continue
        for v in ob.data.vertices:
            z = v.co.z + BZ
            rr = math.hypot(v.co.x, v.co.y)
            b = body_r(z)
            if b <= 0 or rr <= b + FLUSH:
                continue
            k = min(1.0, max(0.0, (0.12 - (rr - b)) / 0.06))     # all of DROP within 0.06 of the body, none from 0.12
            r2 = max(b + FLUSH, rr - DROP * k)
            v.co.x *= r2 / rr
            v.co.y *= r2 / rr
        ob.data.update()


def pipe_w(mb, pts, r, mtl, segs=5):
    if len(pts) > 14:
        pts = pts[::2] + ([pts[-1]] if (len(pts) - 1) % 2 else [])
    if len(pts) >= 2:
        pipe(mb, [TO_BODY @ p for p in pts], r, mtl, segs)


def at_hull(phi, z, off):
    return TO_BODY @ (on_hull(phi, z) + hull_normal(phi, z) * off)


ARM_ZONE = (0.58, 0.98, 38.0)     # the arms swing by the sides (90° and 270°, ±38°) between these heights: what stands
                                  # out of a garment there (an emblem, a stud, a stripe) would cross them


def arm_hug(phi, z):
    """1 in the arms' sweep (ARM_ZONE), easing to 0 within 12° and 0.04 of it: a garment there lies no further out
    than a plain one, so a quilted, plated or caped one doesn't bulge into the arms."""
    lo, hi, half = ARM_ZONE
    d = min(abs((phi % 360) - 90.0), abs((phi % 360) - 270.0))
    ease = lambda t: 0.0 if t <= 0 else 1.0 if t >= 1 else t * t * (3 - 2 * t)
    return ease((half + 12 - d) / 12) * ease((z - (lo - 0.04)) / 0.04) * ease(((hi + 0.04) - z) / 0.04)


def away(phi, z, size=0.0):
    """phi moved out of the arms' sweep at height z (to its front or back edge, whichever is nearer), for a thing
    `size` wide."""
    lo, hi, half = ARM_ZONE
    if not lo < z < hi:
        return phi
    half += math.degrees((max(size) if isinstance(size, (tuple, list)) else size) / 2 / max(hull_r(z), 0.3))
    p = phi % 360
    for c in (90.0, 270.0):
        if abs(p - c) < half:
            return c - half if p < c else c + half
    return phi


def decal(mb, kind, mtl, phi=180.0, z=0.95, size=0.24, off=0.04, depth=0.02, rot=0.0):
    """An emblem on the garment (a glyph outline laid onto the hull)."""
    pts = glyph(kind) if isinstance(kind, str) else kind
    mb.add(wrap_slab(pts, depth, away(phi, z, size), z, size, off, rot=rot), mtl, M=TO_BODY)


def stud_w(mb, phi, z, off, r, mtl, segs=8):
    mb.add(sphere(r, seg(segs), seg(segs) // 2), mtl, loc=at_hull(away(phi, z, 2 * r), z, off))


def button_w(mb, phi, z, off, r, mtl):
    phi = away(phi, z, 2 * r)
    p = at_hull(phi, z, off)
    n = hull_normal(phi, z)
    q = Vector((0, 0, 1)).rotation_difference(n)
    mb.add(sphere(r, 8, 4), mtl, loc=p, rot=q.to_euler(), scale=(1, 1, 0.45))


def patch(mb, w, h, phi, z, off, mtl, depth=0.012, r=0.02):
    mb.add(wrap_slab(rrect_pts(w, h, r), depth, away(phi, z, w), z, 1.0, off), mtl, M=TO_BODY)


# ---------------------------------------------------------------- glyphs for garments (unit outlines)
def gear_pts(n=8):
    pts = []
    for k in range(n * 4):
        a = 2 * math.pi * k / (n * 4)
        rr = 0.5 if (k % 4) in (0, 1) else 0.38
        pts.append((rr * math.cos(a), rr * math.sin(a)))
    return pts


def shield_pts():
    return [(-0.42, 0.45), (0.42, 0.45), (0.42, 0.05), (0.25, -0.28), (0.0, -0.5), (-0.25, -0.28), (-0.42, 0.05)]


def rocket_pts():
    return [(0, 0.5), (0.13, 0.3), (0.15, -0.15), (0.3, -0.35), (0.3, -0.5), (0.1, -0.38), (-0.1, -0.38), (-0.3, -0.5), (-0.3, -0.35), (-0.15, -0.15), (-0.13, 0.3)]


def flame_pts():
    return [(0.0, 0.5), (0.12, 0.2), (0.3, 0.3), (0.28, -0.1), (0.2, -0.4), (0.0, -0.5), (-0.2, -0.4), (-0.28, -0.1), (-0.3, 0.32), (-0.1, 0.15)]


def palm_pts():
    return [(-0.04, -0.5), (0.04, -0.5), (0.06, 0.2), (0.4, 0.15), (0.12, 0.3), (0.35, 0.45), (0.05, 0.36), (0.0, 0.5), (-0.05, 0.36), (-0.35, 0.45), (-0.12, 0.3), (-0.4, 0.15), (-0.06, 0.2)]


def llama_pts():
    return [(-0.15, -0.5), (0.12, -0.5), (0.1, 0.1), (0.3, 0.12), (0.34, 0.24), (0.2, 0.32), (0.16, 0.45), (0.1, 0.34), (0.04, 0.5), (-0.02, 0.36), (-0.12, 0.3), (-0.16, 0.0)]


def lizard_pts():
    return [(0.45, 0.05), (0.3, 0.12), (0.2, 0.08), (0.15, 0.2), (0.08, 0.06), (-0.1, 0.08), (-0.15, 0.2), (-0.2, 0.06), (-0.5, -0.05), (-0.2, -0.04), (-0.14, -0.18), (-0.08, -0.06), (0.1, -0.06), (0.16, -0.18), (0.2, -0.04), (0.32, -0.04)]


def controller_pts():
    return [(-0.5, 0.1), (-0.4, 0.22), (0.4, 0.22), (0.5, 0.1), (0.48, -0.15), (0.35, -0.22), (0.2, -0.08), (-0.2, -0.08), (-0.35, -0.22), (-0.48, -0.15)]


def bang_pts():
    return rrect_pts(0.16, 0.62, 0.07)


def tree_pts():
    return [(0.0, 0.5), (0.2, 0.22), (0.09, 0.22), (0.3, -0.06), (0.13, -0.06), (0.4, -0.34), (0.07, -0.34), (0.07, -0.5),
            (-0.07, -0.5), (-0.07, -0.34), (-0.4, -0.34), (-0.13, -0.06), (-0.3, -0.06), (-0.09, 0.22), (-0.2, 0.22)]


def snowflake_pts():
    pts = []
    for k in range(24):
        a = 2 * math.pi * k / 24
        rr = 0.5 if k % 4 == 0 else 0.3 if k % 2 == 0 else 0.16
        pts.append((rr * math.cos(a), rr * math.sin(a)))
    return pts


EXTRA_GLYPHS = {'tree': tree_pts, 'snowflake': snowflake_pts, 'gear': gear_pts, 'shield': shield_pts, 'rocket': rocket_pts, 'flame': flame_pts, 'palm': palm_pts,
                'llama': llama_pts, 'lizard': lizard_pts, 'controller': controller_pts, 'bang': bang_pts}
GLYPHS.update(EXTRA_GLYPHS)


def emblem_back(mb, I, kind, col, size=0.3, z=0.98, second=None):
    """The garment's mark on the back, with its extras (a hero's shield gets an S, a llama a horn ...)."""
    F = I.F
    m = F.trim(col) if F.tier >= 3 else F.main(col, 'plastic' if F.stuff in ('felt', 'card', 'paper') else None)
    decal(mb, kind, m, 180, z, size, off=0.045)
    s2 = F.main(second or 'white', 'plastic')
    if kind == 'shield':
        decal(mb, 'S', F.main(second or 'lime', 'plastic'), 180, z + 0.03 * size, size * 0.62, off=0.064)
    elif kind == 'bang':
        decal(mb, 'circle', m, 180, z - size * 0.6, size * 0.2, off=0.045)
    elif kind == 'llama':
        decal(mb, [(0, 0.5), (0.06, 0), (-0.06, 0)], F.trim('gold'), 180, z + size * 0.55, size * 0.35, off=0.064, rot=-15)
        decal(mb, 'circle', F.dark('ink'), 180, z + size * 0.22, size * 0.1, off=0.066)
    elif kind == 'controller':
        for dx in (-0.25, 0.25):
            decal(mb, 'plus' if dx < 0 else 'circle', s2, 180 - math.degrees(dx * size / 0.5), z + 0.05 * size, size * 0.18, off=0.066)
    elif kind == 'rocket':
        decal(mb, 'circle', F.main('sky', 'plastic'), 180, z + 0.15 * size, size * 0.14, off=0.066)
        decal(mb, flame_pts(), F.glow('orange') if F.tier >= 2 else F.main('orange'), 180, z - 0.62 * size, size * 0.3, off=0.06, rot=180)
    elif kind == 'gear':
        decal(mb, 'circle', s2, 180, z, size * 0.32, off=0.066)


# ---------------------------------------------------------------- the garment template
def garment(I, main='red', second=None, third=None, trim=None, stuff=None, kind='tee', neck='crew', pattern=None, n=6,
            emblem=None, emblem_col='white', emblem2=None, emblem_size=0.3, collar=None, buttons=0, button_col='white',
            pockets=False, pocket_col=None, z_lo=None, z_hi=None, belt=None, buckle='gold', tie=None, zip_=None, hood=None,
            flowers=None, studs=None, stripes=None, tails=None, epaulettes=None, sash=None, fur=None, flare=0.0, wobble=None,
            cape=None, dots=None, badge=None, kerchief=None, sailor=None, flames=None, quilt=0, splats=None, fringe=None, pins=None,
            bow=None, clouds=None, skirt=None, fins=None, backpack=None, lacing=None, pads=None, tools=None, chain=None):
    """A top, coat, robe or dress round the hull, its face left open; every detail optional."""
    F = I.F
    st = stuff
    m0 = F.main(main, st)
    mats = [m0, F.main(second or main, st), F.main(third or second or main, st)]
    z_lo = z_lo if z_lo is not None else {'tee': 0.44, 'shirt': 0.42, 'jacket': 0.4, 'coat': 0.3, 'robe': 0.16, 'dress': 0.2, 'vest': 0.42, 'suit': 0.36}[kind]
    if not (kind in ('robe', 'dress', 'coat') or skirt):
        z_lo = max(z_lo, HEM)     # (a flared one's legs swing inside its skirt)
    z_hi = min(TOP, z_hi if z_hi is not None else 1.2)
    open_fn = neck_fn(neck)
    mat_fn = None
    if pattern == 'hstripes':
        mat_fn = lambda phi, z: int((z - z_lo) / (z_hi - z_lo) * n * 2) % 2
    elif pattern == 'vstripes':
        mat_fn = None
    elif pattern == 'check':
        mat_fn = lambda phi, z: (int(phi / (360 / n)) % 2) + (int((z - z_lo) / ((z_hi - z_lo) / (n * 0.5))) % 2)
    elif pattern == 'halves':
        mat_fn = lambda phi, z: 0 if phi < 180 else 1
    elif pattern == 'yoke':
        mat_fn = lambda phi, z: 1 if z > z_hi - 0.16 else 0
    elif pattern == 'band':
        mat_fn = lambda phi, z: 1 if abs(z - (z_lo + z_hi) / 2 - 0.05) < 0.08 else 0
    base = None
    if kind in ('robe', 'dress', 'coat') or skirt:
        zw = skirt or 0.56
        r_w = hull_r(zw)
        fk = flare or (0.55 if kind == 'robe' else 0.85 if kind == 'dress' else 0.4)   # (a running foot clears a coat's hem)
        base = lambda z, _k=fk, _zw=zw, _rw=r_w: max(hull_r(min(max(z, Z0 + 0.003), TOP_Z - 0.003)), _rw + (_zw - z) * _k if z < _zw else 0.0)
    wob = None
    if quilt:
        wob = lambda phi, z: 0.03 * abs(math.sin(math.pi * (z - z_lo) / ((z_hi - z_lo) / quilt)))
    elif fur:
        wob = lambda phi, z: 0.012 * math.sin(phi * 0.6) * math.sin(z * 60) + 0.01
    rows = max(10, quilt * 3) if quilt else (12 if base else 10)
    bm, edges = gshell(z_lo, z_hi, open_fn, off=0.035 if not quilt else 0.03, cols=24 if (pattern or fur) else 22, rows=rows, mat_fn=mat_fn, wobble=wob, base=base)
    # its decorations sit on the hull part: on a flared one, above where the skirt leaves the hull (below, they'd be
    # inside the skirt, where the legs are)
    zd = max(z_lo, zw + 0.03) if base else z_lo
    mb = MB()
    addm(mb, bm, mats)
    tr = F.trim(trim) if trim else m0
    tr_r = 0.022
    # edges: the hem, the top and the neckline
    pipe_w(mb, edges['hem'], tr_r * (1.3 if kind in ('robe', 'dress') else 1.0), F.main(fur, 'fur') if fur else tr)
    pipe_w(mb, edges['top'], tr_r * 1.2, tr)
    pipe_w(mb, neckline_pts(edges, open_fn), tr_r, tr)
    on_arms = []   # what rides the arms with the sleeves (shoulder pads, epaulettes): sleeves(extra=)
    if pattern == 'vstripes':
        for j in range(n):
            phi = 360 * (j + 0.5) / n
            zs = [z for z in [zd + 0.03 + (z_hi - zd - 0.06) * i / 6 for i in range(7)] if abs(((phi + 180) % 360) - 180) > open_fn(z) + 4]
            if len(zs) >= 2:
                pts = [on_hull(phi, z) + hull_normal(phi, z) * 0.04 for z in zs]
                if base:
                    pts = [Vector(((base(z) + 0.04) * math.sin(R(phi)), -(base(z) + 0.04) * math.cos(R(phi)), z)) for z in zs]
                pipe_w(mb, pts, 0.006, F.main(second or 'white', st), 3)
    if collar == 'fold':
        for side in (-1, 1):
            p0 = Vector((side * 0.0, 0, 0))
        top = edges['top']
        back = [p for p in top if p.y > 0.1]
        if back:
            ring = [Vector((p.x * 1.06, p.y * 1.06, p.z + 0.03)) for p in back]
            pipe_w(mb, ring, 0.035, F.main(collar_col(second, main), st))
        for sx in (-1, 1):
            corner = edges['right'][-1] if sx > 0 else edges['left'][-1]
            p = TO_BODY @ corner
            mb.add(slab([(0, 0), (0.12, 0.0), (0.04, -0.14)], 0.02, bevel=0.006), F.main(collar_col(second, main), st),
                   loc=p + Vector((0, -0.02, 0.0)), rot=(0, 0, math.atan2(p.x, -p.y) + (0 if sx > 0 else math.pi)), scale=(1, 1, 1))
    elif collar == 'lapel':
        for side, key in ((1, 'right'), (-1, 'left')):
            pts = [p for p in edges[key] if 0.5 < p.z < ARM_ZONE[0] + 0.02]
            if len(pts) > 2:
                lap = [Vector((p.x * 1.03, p.y * 1.03, p.z)) for p in pts[::2]]
                pipe_w(mb, lap, 0.045, F.main(second or main, st))
    elif collar == 'rib':
        pipe_w(mb, edges['top'], 0.035, F.main(second or main, st))
    elif collar == 'high':
        top = edges['top']
        ring = [Vector((p.x * 1.0, p.y * 1.0, p.z + 0.02)) for p in top]
        pipe_w(mb, ring, 0.04, F.main(second or main, st))
    if sailor:
        # the sailor's square collar flap on the back, with its stripes
        bw = 0.5
        decal(mb, rrect_pts(1.0, 0.75, 0.04), F.main(sailor, st), 180, z_hi - 0.17, bw, off=0.05, depth=0.025)
        for k in range(2):
            decal(mb, rrect_pts(0.88 - 0.16 * k, 0.04, 0.015), F.main('white', 'plastic'), 180, z_hi - 0.33 + 0.04 * k, bw, off=0.075, depth=0.01)
    if kerchief:
        p = at_hull(0, 0.45, 0.05)
        mb.add(slab([(-0.1, 0.03), (0.1, 0.03), (0.0, -0.12)], 0.03, bevel=0.01), F.main(kerchief, 'cloth'), loc=p, rot=(R(-30), 0, 0))
        mb.add(sphere(0.035, 8, 4), F.main(kerchief, 'cloth'), loc=p + Vector((0, -0.01, 0.03)))
    if tie:
        p = at_hull(0, 0.455, 0.045)
        mb.add(slab([(-0.03, 0.02), (0.03, 0.02), (0.045, -0.12), (0.0, -0.16), (-0.045, -0.12)], 0.025, bevel=0.008), F.main(tie, 'satin'), loc=p, rot=(R(-35), 0, 0))
        mb.add(box(0.06, 0.035, 0.04, bevel=0.01), F.main(tie, 'satin'), loc=p + Vector((0, -0.0, 0.03)))
    if buttons:
        for k in range(buttons):
            z = 0.44 - 0.03 * k if kind not in ('jacket', 'coat', 'suit') else 0.55
            if kind in ('jacket', 'coat', 'suit'):
                if k:
                    break                       # (one row: higher, it is the arms' sweep)
                for sx in ((-1, 1) if buttons > 2 else (1,)):
                    o = open_fn(z) + 8
                    button_w(mb, sx * o, z, 0.05, 0.022, F.trim(button_col) if F.tier >= 2 else F.main(button_col, 'plastic'))
            else:
                button_w(mb, 0, z if z > 0.4 else 0.42, 0.05, 0.02, F.main(button_col, 'plastic'))
    if zip_:
        for sx in (-1, 1):
            z0 = max(0.44, zd + 0.02)
            pts = [at_hull(sx * (open_fn(z) + 2), z, 0.04) for z in [z0 + 0.06 * i for i in range(12) if z0 + 0.06 * i < min(z_hi, ARM_ZONE[0])]]
            if len(pts) > 1:
                mb.add(tube(pts, 0.01, 4), F.metal(zip_))
    if pockets:
        for sx in (-1, 1):
            patch(mb, 0.16, 0.12, 180 + sx * 40, max(0.52 if kind != 'robe' else 0.5, zd + 0.07), 0.05, F.main(pocket_col or second or main, st))
    if belt:
        top_ring = [Vector((p.x, p.y, p.z)) for p in edges['hem']]
        zb = 0.6 if kind in ('robe', 'coat', 'dress') else max(z_lo + 0.04, 0.47)
        ring = []
        for k in range(29):
            phi = 360 * k / 28
            zz = zb - 0.11 * max(0.0, math.cos(R(phi))) ** 2 if zb > 0.5 else zb
            rr = (base(zz) if base else hull_r(zz)) + 0.05
            ring.append(Vector((rr * math.sin(R(phi)), -rr * math.cos(R(phi)), zz)))
        pipe_w(mb, ring, 0.035, F.main(belt, 'plastic' if F.tier < 3 else 'gloss'))
        bp = TO_BODY @ ring[0] + Vector((0, -0.03, 0))
        mb.add(box(0.12, 0.03, 0.09, bevel=0.015), F.trim(buckle) if buckle else F.gold(), loc=bp)
    if sash:
        ring = []
        for k in range(29):
            phi = 360 * k / 28
            zz = 0.56 - 0.1 * max(0.0, math.cos(R(phi))) ** 2
            rr = (base(zz) if base else hull_r(zz)) + 0.05
            ring.append(Vector((rr * math.sin(R(phi)), -rr * math.cos(R(phi)), zz)))
        pipe_w(mb, ring, 0.05, F.main(sash, 'satin') if F.tier >= 2 else F.main(sash, st))
        p = TO_BODY @ ring[14]
        mb.add(sphere(0.07, 10, 5), F.main(sash, 'satin'), loc=p + Vector((0, 0.04, 0)), scale=(1.3, 0.8, 1))
        for sx in (-1, 1):
            mb.add(tube([p, p + Vector((sx * 0.06, 0.08, -0.15)), p + Vector((sx * 0.08, 0.1, -0.3))], [0.05, 0.045, 0.03], 6), F.main(sash, 'satin'))
    if bow:
        p = at_hull(180, 0.6, 0.05)
        for sx in (-1, 1):
            mb.add(sphere(0.09, 10, 5), F.main(bow, 'satin'), loc=p + Vector((sx * 0.09, 0.03, 0.0)), scale=(1.3, 0.5, 0.9), rot=(0, R(sx * 15), 0))
        mb.add(sphere(0.045, 8, 4), F.main(bow, 'satin'), loc=p + Vector((0, 0.04, 0)))
        for sx in (-1, 1):
            mb.add(tube([p, p + Vector((sx * 0.05, 0.05, -0.15)), p + Vector((sx * 0.07, 0.06, -0.26))], [0.035, 0.03, 0.02], 5), F.main(bow, 'satin'))
    if tails:
        for sx in (-1, 1):
            p = at_hull(180 + sx * 16, 0.5, 0.04)
            tl = [(-0.07, 0.0), (0.07, 0.0), (0.06, -0.42), (0.0, -0.5), (-0.06, -0.42)]
            mb.add(slab(tl, 0.03, bevel=0.01), m0, loc=p + Vector((0, 0.03, 0)), rot=(R(-8), 0, R(180 + sx * 16)))
    if epaulettes:
        def epaulette(sm, sx):
            p = on_hull(sx * 90, SHOULDER_Z + 0.1) + Vector((sx * 0.04, 0, 0)) - Vector((sx * SHOULDER_X, 0, SHOULDER_Z))
            sm.add(cyl(0.11, 0.035, seg(16), bevel=0.012), F.trim(epaulettes), loc=p, rot=(0, R(sx * 70), 0))
            for k in range(7):
                a = R(-60 + 20 * k)
                sm.add(cyl(0.01, 0.07, 4), F.trim(epaulettes), loc=p + Vector((sx * 0.02, 0.1 * math.sin(a), -0.04 - 0.02 * math.cos(a))), rot=(0, R(sx * 20), 0))
        on_arms.append(epaulette)
    if pads:
        def pad(sm, sx):
            p = on_hull(sx * 90, SHOULDER_Z + 0.08) + Vector((sx * 0.05, 0, 0)) - Vector((sx * SHOULDER_X, 0, SHOULDER_Z))
            sm.add(dome(0.15, 0.1, seg(16), 4), F.main(pads, st), loc=p, rot=(0, R(sx * 65), 0))
            sm.add(torus(0.15, 0.015, 16, 4), F.trim(trim or pads), loc=p, rot=(0, R(sx * 65), 0))
        on_arms.append(pad)
    if studs:
        for k in range(14):
            phi = 120 + 120 * (k % 7) / 6
            z = 0.8 + 0.07 * (k // 7)
            p = at_hull(phi, z, 0.05)
            n_ = hull_normal(phi, z)
            mb.add(cone(0.022, 0.05, 6), F.metal(studs), loc=p, rot=Vector((0, 0, 1)).rotation_difference(n_).to_euler())
    if stripes:
        for sx in (-1, 1):
            pts = [at_hull(sx * 130, z, 0.045) for z in [zd + 0.03 + (z_hi - zd - 0.06) * i / 8 for i in range(9)]]
            for d in (-0.035, 0.035):
                mb.add(tube([p + Vector((0, d, 0)) for p in pts], 0.014, 4), F.main(stripes, st))
    if flowers:
        cols = flowers
        for k in range(8):
            phi = 105 + 150 * ((k * 0.618) % 1.0)
            z = zd + 0.08 + (z_hi - zd - 0.18) * ((k * 0.381 + 0.13) % 1.0)
            decal(mb, flower_pts(5, 0.5, 0.42, 1), F.main(cols[k % len(cols)], 'plastic' if F.tier < 3 else 'gloss'), phi, z, 0.14, off=0.042, depth=0.012)
            decal(mb, poly_pts(6, 0.5), F.main('yellow' if cols[k % len(cols)] != 'yellow' else 'orange', 'plastic'), phi, z, 0.045, off=0.052, depth=0.01)
        for sx in (-1, 1):
            decal(mb, flower_pts(5, 0.5, 0.42, 1), F.main(cols[0], 'plastic'), sx * 60, max(0.5, zd + 0.06), 0.11, off=0.042, depth=0.012)
    if clouds:
        for k in range(6):
            phi = 110 + 140 * ((k * 0.618) % 1.0)
            z = zd + 0.12 + (z_hi - zd - 0.24) * ((k * 0.381 + 0.2) % 1.0)
            decal(mb, cloud_pts(1.0, 0.6, 16), F.main(clouds, 'cotton') if F.tier < 4 else F.glow(clouds, 0.5), phi, z, 0.2, off=0.045, depth=0.025)
    if dots:
        for k in range(12):
            phi = 360 * ((k * 0.618) % 1.0)
            z = zd + 0.05 + (z_hi - zd - 0.1) * ((k * 0.381 + 0.1) % 1.0)
            if phi < 70 or phi > 290:
                if z > 0.47:
                    continue
            decal(mb, poly_pts(8, 0.5) if k % 3 else 'star', F.main(dots[k % len(dots)], 'plastic'), phi, z, 0.07, off=0.04, depth=0.01)
    if splats:
        for k in range(8):
            phi = 100 + 160 * ((k * 0.618) % 1.0)
            z = zd + 0.1 + (z_hi - zd - 0.2) * ((k * 0.381 + 0.1) % 1.0)
            decal(mb, flower_pts(7, 0.5, 0.55, 1), F.main(splats[k % len(splats)], 'gloss'), phi, z, 0.1, off=0.04, depth=0.012, rot=k * 40)
    if flames:
        for k in range(6):
            phi = 110 + 140 * k / 5
            decal(mb, flame_pts(), F.glow(flames[k % len(flames)]) if F.tier >= 3 else F.main(flames[k % len(flames)]), phi, zd + 0.14, (0.12, 0.22), off=0.042, depth=0.012)
    if pins:
        for k, (phi, z) in enumerate(((150, 0.86), (200, 0.76), (230, 0.84), (130, 0.68))):
            p = at_hull(phi, z, 0.05)
            n_ = hull_normal(phi, z)
            mb.add(torus(0.035, 0.008, 10, 3), F.metal('silver'), loc=p, rot=Vector((0, 0, 1)).rotation_difference(n_).to_euler(), scale=(1.8, 1, 1))
    if badge:
        decal(mb, rrect_pts(1.0, 0.55, 0.1), F.main('white', 'plastic'), 125, 1.0, 0.16, off=0.045)
        decal(mb, rrect_pts(0.8, 0.12, 0.05), F.main(badge, 'plastic'), 125, 1.0, 0.16, off=0.056)
    if fringe:
        for k in range(30):
            phi = 360 * k / 30
            if (phi < 30 or phi > 330):
                continue
            p = TO_BODY @ edges['hem'][0] if False else None
            zz = z_lo
            rr = (base(zz) if base else hull_r(zz)) + 0.035
            q = Vector((rr * math.sin(R(phi)), -rr * math.cos(R(phi)), zz - BZ))
            mb.add(tube([q, q + Vector((0, 0, -0.08))], 0.012, 4), F.main(fringe, st))
    if hood:
        # a hood lying down on the upper back
        pts = []
        for k in range(13):
            phi = 110 + 140 * k / 12
            pts.append(at_hull(phi, z_hi - 0.02 + 0.06 * math.sin(math.pi * k / 12), 0.08))
        mb.add(tube(pts, 0.09, 10), F.main(hood, st))
        mb.add(sphere(0.16, 12, 6), F.main(hood, st), loc=at_hull(180, z_hi - 0.06, 0.12), scale=(1.4, 0.7, 1.0))
        for sx in (-1, 1):
            p = at_hull(sx * 46, max(0.5, zd + 0.18), 0.05)   # (the strings end above the hem, clear of the legs)
            mb.add(tube([p, p + Vector((0, -0.02, -0.12))], 0.01, 4), F.main('white', 'cloth'))
            mb.add(cyl(0.015, 0.03, 6), F.metal('silver'), loc=p + Vector((0, -0.02, -0.13)))
        patch(mb, 0.36, 0.08, 0, max(0.42, zd + 0.06), 0.045, F.main(second or hood, st))
    if cape:
        cm = F.main(cape, 'cloth' if F.tier < 3 else 'satin')
        bm2, e2 = gshell(0.3, TOP, open_fn=lambda z: 120.0, off=0.07, cols=12, rows=8, base=lambda z: max(hull_r(min(max(z, 0.37), 1.79)), 0.5 + (0.62 - z) * 0.5 if z < 0.62 else 0.0))
        add_world(mb, bm2, cm)
        pipe_w(mb, e2['hem'], 0.02, F.trim(trim or cape))
    if fins:
        for phi in (140, 220):
            p = at_hull(phi, 0.7, 0.04)
            fn = [(0, 0.25), (0, -0.2), (0.22, -0.35), (0.2, -0.1)]
            mb.add(slab(fn, 0.03, bevel=0.01), F.main(fins, 'gloss'), loc=p, rot=(0, 0, R(phi + 90 - 180)), scale=(1, 1, 1))
    if backpack:
        p = at_hull(180, 0.7, 0.06)
        mb.add(box(0.42, 0.18, 0.46, bevel=0.06, segs=2), F.main(backpack, st), loc=p + Vector((0, 0.08, 0)))
        for sx in (-1, 1):
            mb.add(cyl(0.06, 0.4, 12, z0=-0.2, bevel=0.02), F.metal('silver'), loc=p + Vector((sx * 0.14, 0.2, 0)))
            mb.add(sphere(0.03, 8, 4), F.glow('lime') if F.tier >= 1 else F.main('lime'), loc=p + Vector((sx * 0.1, 0.18, 0.18)))
    if lacing:
        for k in range(5):
            z = zd + 0.06 + (z_hi - zd - 0.12) * k / 4
            ring = [at_hull(phi, z, 0.045) for phi in range(130, 232, 12)]
            mb.add(tube(ring, 0.012, 4), F.main(lacing, 'cloth'))
    if tools:
        for k, phi in enumerate((32, -32)):
            p = at_hull(phi, max(0.45, zd + 0.05), 0.07)
            mb.add(cyl(0.012, 0.16, 6), F.metal('silver'), loc=p + Vector((0, 0, 0.04)), rot=(0, R(10 * (1 if k else -1)), 0))
            mb.add(box(0.05, 0.03, 0.06, bevel=0.01), F.main(tools, 'plastic'), loc=p + Vector((0, 0, -0.04)))
    if chain:
        ring = []
        for k in range(37):
            phi = 360 * k / 36
            zz = 0.47 + 0.15 * (1 - math.cos(R(phi))) / 2   # low round the sides, under the arms' swing
            p = on_hull(phi, zz) + hull_normal(phi, zz) * 0.05
            ring.append(TO_BODY @ p)
        for k, p in enumerate(ring[:-1]):
            mb.add(torus(0.028, 0.009, 8, 4), F.gold(), loc=p, rot=(R(90 * (k % 2)), 0, R(360 * k / 36)))
        p = ring[0] + Vector((0, -0.04, -0.09))
        mb.add(slab(diamond_pts(0.7, 1.0), 0.04, bevel=0.012), F.gem('dia'), loc=p, scale=(0.16, 1, 0.16))
    if emblem:
        emblem_back(mb, I, emblem, emblem_col, emblem_size, z=(z_hi + max(zd, 0.44)) / 2 + 0.06, second=emblem2)
    sleeves(I, m0, tr, r=0.1 if not quilt else 0.11, extra=lambda sm, sx: [f(sm, sx) for f in on_arms])
    seat(I, m0, (zw if base else z_lo) + 0.015)
    I.node(mb)


def collar_col(second, main):
    return second or main


def neck_fn(kind):
    if kind is None:
        return lambda z: 0.0
    return neck(kind)


def pants(I, main='denim', second=None, stuff='cloth', belt='brown', buckle='silver', stripe=None, pockets=True, cuffs=None,
          patches=None, quilt=0, short=False, bib=None, straps=None, buttons=None, top_back=0.66, top_front=0.465):
    """Pants: a bowl round the hull's bottom, its top dipping under the grin; leg holes; back pockets."""
    F = I.F
    m = F.main(main, stuff)
    top = lambda phi: top_front + (top_back - top_front) * (1 - math.cos(R(phi))) / 2
    wob = (lambda phi, z: 0.03 * abs(math.sin(math.pi * (z - Z0) / 0.1))) if quilt else None
    bm, edges = gshell(Z0 + 0.004, top_back, top=top, off=0.04, cols=24, rows=16, wobble=wob)
    mb = MB()
    add_world(mb, bm, m)
    pipe_w(mb, edges['top'], 0.03, F.main(belt, 'plastic' if F.tier < 3 else 'gloss') if belt else m)
    if belt:
        p = TO_BODY @ edges['top'][len(edges['top']) // 2] if False else at_hull(0, top_front - 0.005, 0.07)
        mb.add(box(0.1, 0.03, 0.07, bevel=0.012), F.trim(buckle) if buckle else F.gold(), loc=p)
    leg_lo = 0.22 if short else 0.18   # (a short leg still reaches well below the seat: a running leg lifts 0.1 into it)
    for side, sx in (('L', -1), ('R', 1)):
        # a short leg round each leg's top, its own part on that leg's hip pivot (sendling.py: Leg_<side> at
        # (±0.2, 0, HIP)): the game hangs it on the leg (avatar.js hang), so it swings with the leg instead of the
        # leg swinging out through it
        lm = MB()
        sl = lathe([(0.155, leg_lo - HIP), (0.16, 0.36 - HIP), (0.17, 0.43 - HIP)], 16, caps=False)
        for v in sl.verts:
            v.co.y *= 0.82
        lm.add(sl, m, loc=(sx * 0.045, 0.0, 0.0))
        lm.add(torus(0.158, 0.022, 16, 5), F.main(cuffs or main, stuff), loc=(sx * 0.045, 0.0, leg_lo - HIP), scale=(1, 0.82, 1))
        I.node(lm, name=f'Leg_{side}', loc=(sx * 0.2, 0.0, HIP - BZ))
    if pockets:
        for sx in (-1, 1):
            patch(mb, 0.15, 0.12, 180 + sx * 30, 0.53, 0.045, F.main(second or main, stuff))
            pipe_w(mb, [on_hull(180 + sx * 30 + d, 0.59, 0.055) for d in (-8, 0, 8)], 0.008, F.main('orange' if main in ('denim', 'denimL', 'black') else 'cream', 'cloth'))
    if stripe:
        for sx in (-1, 1):
            pts = [on_hull(sx * 90, z, 0.045) for z in [0.42 + 0.03 * i for i in range(int((top_back - 0.42) / 0.03) - 1)]]
            mb.add(tube([TO_BODY @ p for p in pts], 0.022, 5), F.main(stripe, stuff))
    if patches:
        for k, (phi, z) in enumerate(((150, 0.47), (220, 0.52), (60, 0.44))):
            patch(mb, 0.12, 0.1, phi, z, 0.046, F.main(patches, stuff), r=0.04)
    if buttons:
        for sx in (-1, 1):
            button_w(mb, sx * 40, top_front + 0.05, 0.055, 0.022, F.trim(buttons) if F.tier >= 2 else F.main(buttons, 'plastic'))
    if bib:
        # a panel up the back to the shoulders, its straps down it (over the shoulders they would cross the arms
        # below and what is worn on the head above)
        bm2, e2 = gshell(top_back - 0.04, TOP, open_fn=lambda z: 125.0, off=0.045, cols=8, rows=5)
        add_world(mb, bm2, F.main(bib, stuff))
        pipe_w(mb, e2['top'], 0.02, F.main(bib, stuff))
        for sx in (-1, 1):
            pts = [on_hull(180 + sx * 28, TOP - 0.02, 0.06), on_hull(180 + sx * 34, top_back + 0.02, 0.06)]
            mb.add(tube([TO_BODY @ p for p in pts], 0.03, 5), F.main(straps or bib, stuff))
            button_w(mb, sx * 50, 0.6, 0.07, 0.025, F.trim('gold') if F.tier >= 1 else F.main('yellow', 'plastic'))
        decal(mb, rrect_pts(1.0, 0.8, 0.1), F.main(second or main, stuff), 180, 0.8, 0.2, off=0.06)
    seat(I, m, Z0 + 0.04)
    I.node(mb)


def apron(I, main='brown', second='kraft', stuff='cloth', flames=None, tools=None, splats=None, strap=None):
    """An apron: a bib-less half apron below the grin, tied round the back, flaring out over the knees' swing."""
    F = I.F
    m = F.main(main, stuff)
    mb = MB()
    ring = []
    for k in range(29):
        phi = 360 * k / 28
        zz = 0.58 - 0.12 * max(0.0, math.cos(R(phi))) ** 2
        rr = hull_r(zz) + 0.04
        ring.append(Vector((rr * math.sin(R(phi)), -rr * math.cos(R(phi)), zz)))
    pipe_w(mb, ring, 0.025, F.main(strap or second, stuff))
    p = at_hull(180, 0.56, 0.05)
    for sx in (-1, 1):
        mb.add(sphere(0.05, 8, 4), F.main(strap or second, stuff), loc=p + Vector((sx * 0.06, 0.02, 0)), scale=(1.3, 0.6, 0.9))
        mb.add(tube([p, p + Vector((sx * 0.04, 0.04, -0.14)), p + Vector((sx * 0.06, 0.05, -0.22))], [0.025, 0.022, 0.012], 5), F.main(strap or second, stuff))
    # the panel: a short flared sheet in front of the lower body, standing off it at the bottom (the knees come up to
    # 0.38 in front of the hull between 0.25 and 0.45 when running)
    zt, zb_ = 0.47, 0.3
    front_y = lambda z: -0.345 - 0.12 * (zt - z) / (zt - zb_)
    bm = bmesh.new()
    grid = []
    for i in range(7):
        t = i / 6
        z = zt - (zt - zb_) * t
        row = []
        for j in range(9):
            u = -1 + 2 * j / 8
            x = (0.28 + 0.04 * t) * u
            row.append(bm.verts.new((x, front_y(z) + 0.03 * u * u * (1 - t), z)))
        grid.append(row)
    for i in range(6):
        for j in range(8):
            f = bm.faces.new((grid[i][j], grid[i][j + 1], grid[i + 1][j + 1], grid[i + 1][j]))
            f.smooth = True
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    bmesh.ops.solidify(bm, geom=bm.faces[:], thickness=0.025)
    for f in bm.faces:
        f.smooth = True
    edge = [grid[i][0].co.copy() for i in range(7)][::-1] + [grid[6][j].co.copy() for j in range(9)] + [grid[i][8].co.copy() for i in range(7)]
    add_world(mb, bm, m)
    pipe_w(mb, [Vector((p.x, p.y - 0.012, p.z)) for p in edge], 0.016, F.main(second, stuff))
    on = lambda x, z, d=0.02: Vector((x, front_y(z) - d, z - BZ))      # a point on the panel's face
    mb.add(box(0.26, 0.02, 0.07, bevel=0.01), F.main(second, stuff), loc=on(0, 0.36))
    if flames:
        for k, x in enumerate((-0.18, -0.06, 0.06, 0.18)):
            mb.add(slab(flame_pts(), 0.02), F.glow(flames[k % len(flames)]) if F.tier >= 3 else F.main(flames[k % len(flames)]), loc=on(x * 0.9, 0.42, 0.025), scale=(0.1, 1, 0.09))
    if tools:
        mb.add(cyl(0.012, 0.1, 6), F.metal('silver'), loc=on(-0.08, 0.39, 0.035))
        mb.add(box(0.05, 0.03, 0.05), F.main('red', 'plastic'), loc=on(-0.08, 0.45, 0.035))
        mb.add(box(0.03, 0.02, 0.1, bevel=0.008), F.main('yellow', 'plastic'), loc=on(0.08, 0.4, 0.035), rot=(0, R(12), 0))
        mb.add(torus(0.025, 0.008, 10, 3), F.metal('silver'), loc=on(0.08, 0.455, 0.04), rot=(R(90), 0, 0))
    if splats:
        for k, (x, z) in enumerate(((-0.18, 0.43), (0.15, 0.44), (0.02, 0.33), (-0.12, 0.32), (0.2, 0.35))):
            mb.add(slab(flower_pts(7, 0.5, 0.55, 2), 0.012), F.main(splats[k % len(splats)], 'gloss'), loc=on(x, z, 0.03), scale=(0.08, 1, 0.08), rot=(0, R(k * 40), 0))
    seat(I, m, 0.47)
    I.node(mb)


def armour(I, kind='tin', main='silver', second=None, trim='gold', glow_=None):
    """Plates round the hull: rows of curved plates with rivets, shoulder pads, and the kind's own extras."""
    F = I.F
    st = {'tin': 'tin', 'samurai': None, 'rocket': 'gloss', 'eagle': 'paper', 'astro': 'tin', 'bubble': 'gloss', 'lab': 'cloth'}[kind]
    m = F.main(main, st)
    m2 = F.main(second or main, st)
    mb = MB()
    if kind in ('tin', 'samurai', 'rocket'):
        rows = [(HEM, 0.66), (0.64, 0.79), (0.77, TOP)]
        for k, (a, b) in enumerate(rows):
            bm, e = gshell(a, b, neck_fn('crew'), off=0.04 + 0.012 * k, cols=18, rows=2, wobble=lambda p, z: 0.012 * math.sin(math.pi * (z - a) / (b - a)))
            add_world(mb, bm, m if k % 2 == 0 else m2)
            pipe_w(mb, e['hem'], 0.016, F.trim(trim) if kind != 'samurai' else F.main(trim, 'cloth'))
        if kind == 'samurai':
            for k in range(3):
                z = 0.47 + 0.18 * k
                ring = [at_hull(phi, z, 0.07) for phi in (range(130, 232, 12) if z > ARM_ZONE[0] else range(80, 282, 16))]
                mb.add(tube(ring, 0.01, 4), F.main(glow_ or 'red', 'cloth'))
            # the shoulder guards ride the arms (sleeves' extra), placed as they sit with the arm at rest
            def guards(sm, sx):
                for j in range(3):
                    p = on_hull(sx * 90, SHOULDER_Z + 0.08 - 0.08 * j) + Vector((sx * (0.06 + 0.02 * j), 0, 0)) - Vector((sx * SHOULDER_X, 0, SHOULDER_Z))
                    sm.add(box(0.05, 0.3, 0.09), m if j % 2 else m2, loc=p, rot=(0, R(sx * 18), 0))
            sleeves(I, m2, F.main(trim, 'cloth'), r=0.105, extra=guards)
            decal(mb, 'circle', F.gold(), 180, 0.8, 0.16, off=0.1)
        else:
            def pads(sm, sx):
                p = on_hull(sx * 90, SHOULDER_Z + 0.08) + Vector((sx * 0.05, 0, 0)) - Vector((sx * SHOULDER_X, 0, SHOULDER_Z))
                sm.add(dome(0.16, 0.11, seg(16), 4), m, loc=p, rot=(0, R(sx * 65), 0))
                sm.add(torus(0.16, 0.018, 16, 4), F.trim(trim), loc=p, rot=(0, R(sx * 65), 0))
            sleeves(I, m2, F.trim(trim), r=0.105, extra=pads)
            for k in range(8):
                phi = 120 + 120 * k / 7
                stud_w(mb, phi, 0.66, 0.08, 0.016, F.metal('steel'))
            if kind == 'tin':
                decal(mb, 'shield', F.main('red', 'gloss'), 180, 0.78, 0.24, off=0.1)
                decal(mb, 'plus', F.gold(), 180, 0.8, 0.12, off=0.12)
            else:
                decal(mb, rocket_pts(), F.glow(glow_ or 'cyan'), 180, 0.76, 0.3, off=0.1)
                for phi in (150, 210):
                    p = at_hull(phi, 0.62, 0.06)
                    mb.add(slab([(0, 0.2), (0, -0.2), (0.22, -0.32), (0.2, -0.05)], 0.035, bevel=0.01), F.main('red', 'gloss'), loc=p, rot=(0, 0, R(phi + 90 - 180)))
                ring = [at_hull(phi, 0.74, 0.1) for phi in range(130, 232, 10)]
                mb.add(tube(ring, 0.012, 4), F.glow(glow_ or 'cyan'))
    elif kind == 'eagle':
        sleeves(I, m2, F.trim(trim), r=0.105)
        for k in range(6):
            z = 0.53 + 0.075 * k
            for j in range(11):
                phi = 80 + 200 * (j + 0.5 * (k % 2)) / 11
                if z > 0.75 and (phi < 74 or phi > 286):
                    continue
                if away(phi, z, 0.15) != phi:
                    continue                        # (the sides, where the arms swing: the sleeves cover them)
                c = m if (j + k) % 3 else m2
                mb.add(wrap_slab([(-0.5, 0.5), (0.5, 0.5), (0.4, -0.2), (0.0, -0.5), (-0.4, -0.2)], 0.015, phi, z, (0.15, 0.17), 0.04 + 0.008 * (6 - k)), c, M=TO_BODY)
        decal(mb, [(0, 0.3), (0.5, 0.45), (0.35, 0.1), (0.15, -0.05), (0.08, -0.45), (-0.08, -0.45), (-0.15, -0.05), (-0.35, 0.1), (-0.5, 0.45)], F.trim(trim), 180, 1.0, 0.3, off=0.11)
    elif kind in ('astro', 'bubble', 'lab'):
        puff = kind == 'bubble'
        wob = (lambda phi, z: 0.035 * abs(math.sin(math.pi * (z - 0.38) / 0.16))) if puff else None
        bm, e = gshell(HEM, TOP, neck_fn('crew'), off=0.04, cols=22, rows=12 if puff else 8, wobble=wob)
        add_world(mb, bm, m)
        pipe_w(mb, e['hem'], 0.03, F.main(second or 'grey', 'rubber'))
        pipe_w(mb, e['top'], 0.04, F.main(second or 'grey', 'rubber'))
        pipe_w(mb, neckline_pts(e, neck_fn('crew')), 0.025, F.main(second or 'grey', 'rubber'))
        sleeves(I, m, F.main(second or 'grey', 'rubber'), r=0.11, ct=0.03)
        if kind != 'lab':
            p = at_hull(180, 0.92, 0.08)
            mb.add(box(0.44, 0.2, 0.5, bevel=0.07, segs=2), F.main('white' if kind == 'bubble' else 'silver', 'gloss' if puff else 'tin'), loc=p + Vector((0, 0.1, 0)))
            for sx in (-1, 1):
                mb.add(cyl(0.065, 0.42, 12, z0=-0.21, bevel=0.02), F.main(trim, 'gloss') if puff else F.metal('steel'), loc=p + Vector((sx * 0.13, 0.24, 0)))
            # the control box sits above the legs' reach (a hose up the side would cross the swinging arm)
            mb.add(box(0.2, 0.02, 0.1, bevel=0.01), F.dark('charcoal'), loc=at_hull(-40, 0.62, 0.06))
            for k, c in enumerate(('red', 'lime', 'yellow')):
                mb.add(sphere(0.018, 6, 3), F.glow(c) if F.tier >= 1 else F.main(c), loc=at_hull(-40 + 8 * (k - 1), 0.62, 0.075))
            decal(mb, 'star', F.main('red', 'plastic'), 140, 1.0, 0.1, off=0.05)
        else:
            for sx in (-1, 1):
                patch(mb, 0.15, 0.13, sx * 50, 0.5, 0.05, F.main('white', 'cloth'))
            pts = [at_hull(16, z, 0.05) for z in (0.42, 0.5, 0.58)]
            mb.add(tube(pts, 0.01, 4), F.metal('silver'))
            decal(mb, rrect_pts(1.0, 0.6, 0.1), F.main(trim, 'plastic'), 130, 1.0, 0.12, off=0.05)
            decal(mb, [(0, 0.5), (0.43, -0.25), (-0.43, -0.25)], F.main('yellow', 'plastic'), 180, 0.8, 0.22, off=0.05)
            decal(mb, 'circle', F.dark('ink'), 180, 0.78, 0.05, off=0.06)
    seat(I, m, HEM + 0.015)
    I.node(mb)


def vest(I, kind='puffer', main='orange', second=None, stuff=None, trim=None):
    F = I.F
    if kind == 'puffer':
        return garment(I, main=main, second=second, trim=trim or second, stuff=stuff, kind='vest', neck='open', quilt=6, zip_='silver', collar='high')
    return garment(I, main=main, second=second, trim=trim or main, stuff='fur', kind='vest', neck='open', fur=main, buttons=0, collar=None)


def wings_body(I, kind='dragon', main='green', second='lime', trim=None):
    """Wings on the back (body slot), flapping in Idle."""
    F = I.F
    piv = TO_BODY @ (on_hull(180, 0.98) + Vector((0, 0.04, 0)))
    if kind == 'dragon':
        mm = F.main(main, 'felt')
        mm2 = F.main(second, 'felt')

        def build(mb, sx):
            arm = [Vector((0, 0.02, 0)), Vector((sx * 0.25, 0.08, 0.2)), Vector((sx * 0.55, 0.12, 0.32))]
            mb.add(tube(arm, [0.04, 0.035, 0.02], 8), mm)
            tips = [Vector((sx * 0.72, 0.14, 0.05)), Vector((sx * 0.6, 0.12, -0.2)), Vector((sx * 0.36, 0.08, -0.32))]
            for t in tips:
                mb.add(tube([arm[2], t], [0.02, 0.008], 6), mm)
            pts = [arm[0], arm[1], arm[2], tips[0], tips[1], tips[2], Vector((sx * 0.1, 0.05, -0.16))]
            bm_ = bmesh.new()
            vs = [bm_.verts.new(p) for p in pts]
            for a_, b_, c_ in ((0, 1, 6), (1, 2, 6), (2, 3, 4), (2, 4, 5), (2, 5, 6)):
                bm_.faces.new((vs[a_], vs[b_], vs[c_]))
            bmesh.ops.recalc_face_normals(bm_, faces=bm_.faces[:])
            bmesh.ops.solidify(bm_, geom=bm_.faces[:], thickness=0.02)
            mb.add(bm_, mm2, smooth=False)
            mb.add(cone(0.03, 0.08, 6), F.main('cream', 'felt'), loc=tuple(arm[2] + Vector((0, 0, 0.02))))
        flap_pair(I, build, (0.08, piv.y, piv.z), flap=12, k=2)
    else:
        mm = M('Glass_Tissue' + cname(main), hexof(main), rough=0.3, alpha=0.6)
        edge = F.trim(trim or 'white')

        def build(mb, sx):
            for j, (sc, ang, zz) in enumerate(((1.0, 25, 0.12), (0.7, -30, -0.1))):
                pts = [(0.0, 0.0), (0.18 * sc, 0.12 * sc), (0.42 * sc, 0.26 * sc), (0.56 * sc, 0.16 * sc), (0.5 * sc, -0.04 * sc), (0.26 * sc, -0.06 * sc)]
                pts = [(sx * x, z) for x, z in pts]
                if sx < 0:
                    pts = pts[::-1]
                Mx = Matrix.Translation((0, 0.06, zz)) @ Matrix.Rotation(R(sx * ang * 0.4), 4, 'Y') @ Matrix.Rotation(R(-sx * 25), 4, 'Z')
                mb.add(slab(pts, 0.012), mm, M=Mx)
                ol = [Mx @ Vector((x, 0, z)) for x, z in pts] + [Mx @ Vector((pts[0][0], 0, pts[0][1]))]
                mb.add(tube(ol, 0.008, 4), edge)
        flap_pair(I, build, (0.06, piv.y, piv.z), flap=18, k=4)
    mb = MB()
    mb.add(sphere(0.06, 10, 5), F.main(main, 'felt' if kind == 'dragon' else None), loc=piv)
    I.node(mb)


def cape_body(I, main='purple', lining='lime', clasp='gold', stars=None):
    F = I.F
    mb = MB()
    base_fn = lambda z: max(hull_r(min(max(z, 0.37), 1.79)), 0.48 + (0.7 - z) * 0.55 if z < 0.7 else 0.0)
    bm, e = gshell(0.2, TOP, open_fn=lambda z: 128.0, off=0.07, cols=14, rows=8, base=base_fn)   # (behind the arms)
    add_world(mb, bm, F.main(main, 'cloth' if F.tier < 3 else 'satin'))
    bm2, e2 = gshell(0.22, TOP - 0.02, open_fn=lambda z: 130.0, off=0.06, cols=12, rows=7, base=base_fn)
    add_world(mb, bm2, F.main(lining, 'satin'))
    pipe_w(mb, e['hem'], 0.02, F.trim(clasp))
    collar = [at_hull(phi, TOP + 0.02, 0.09) for phi in range(130, 232, 12)]
    mb.add(tube(collar, 0.05, 8), F.main(main, 'satin'))
    for sx in (-1, 1):
        p = at_hull(sx * 132, TOP - 0.02, 0.1)
        mb.add(cyl(0.05, 0.03, 12, bevel=0.01), F.trim(clasp), loc=p, rot=(0, R(sx * 132), 0))
    if stars:
        for k in range(6):
            phi = 120 + 120 * ((k * 0.618) % 1)
            z = 0.35 + (TOP - 0.45) * ((k * 0.381 + 0.1) % 1)
            p = TO_BODY @ (on_hull(phi, z) * 0 + Vector(((base_fn(z) + 0.08) * math.sin(R(phi)), -(base_fn(z) + 0.08) * math.cos(R(phi)), z)))
            mb.add(slab(star_pts(5, 0.05, 0.022), 0.012), F.glow(stars) if F.tier >= 3 else F.main(stars), loc=p, rot=(R(90), 0, R(phi + 180)))
    seat(I, F.main(main, 'cloth' if F.tier < 3 else 'satin'), HEM + 0.015)
    I.node(mb)


def poncho(I, main='orange', stripe='teal', third='yellow', fringe='yellow'):
    F = I.F
    mb = MB()
    # from the shoulders to above the legs, the arms out of its sleeves (flared, it would hang over the arms); the
    # fringe only at the back
    base_fn = lambda z: hull_r(min(max(z, 0.37), 1.79))
    mf = lambda phi, z: (int(z / 0.06) % 3)
    lo = HEM + 0.02
    bm, e = gshell(lo, TOP, open_fn=neck_fn('crew'), off=0.06, cols=24, rows=8, base=base_fn, mat_fn=mf)
    addm(mb, bm, [F.main(main, 'yarn'), F.main(stripe, 'yarn'), F.main(third, 'yarn')])
    for k in range(26):
        phi = 360 * k / 26
        if not 125 < phi < 235:
            continue
        rr = base_fn(lo) + 0.06
        q = Vector((rr * math.sin(R(phi)), -rr * math.cos(R(phi)), lo - BZ))
        mb.add(tube([q, q + Vector((0, 0, -0.09))], 0.014, 4), F.main(fringe, 'yarn'))
    sleeves(I, F.main(main, 'yarn'), F.main(stripe, 'yarn'))
    pipe_w(mb, e['top'], 0.04, F.main(stripe, 'yarn'))
    pipe_w(mb, neckline_pts(e, neck_fn('crew')), 0.025, F.main(stripe, 'yarn'))
    seat(I, F.main(main, 'yarn'), lo + 0.015)
    I.node(mb)


def necklace(I, chain='gold', pendant='dia'):
    F = I.F
    mb = MB()
    ring = []
    for k in range(26):
        phi = 360 * k / 26
        zz = 0.47 + 0.15 * (1 - math.cos(R(phi))) / 2   # low round the sides, under the arms' swing
        p = on_hull(phi, zz) + hull_normal(phi, zz) * 0.045
        ring.append(TO_BODY @ p)
    for k, p in enumerate(ring):
        nxt = ring[(k + 1) % 26]
        d = (nxt - p)
        q = Vector((1, 0, 0)).rotation_difference(d.normalized())
        mb.add(torus(0.04, 0.012, 8, 4), F.gold(), loc=p, rot=(q @ Quaternion((1, 0, 0), R(90 * (k % 2)))).to_euler(), scale=(1.4, 1, 1))
    p = ring[0] + Vector((0, -0.04, -0.12))
    mb.add(torus(0.04, 0.012, 12, 4), F.gold(), loc=ring[0] + Vector((0, -0.02, -0.04)), rot=(R(90), 0, 0))
    if pendant == 'coin':
        # a gold doubloon: a thick coin, a raised rim and a cross of the old mint stamped in it
        mb.add(cyl(0.085, 0.022, 14, z0=-0.011, bevel=0.004), F.gold(), loc=p, rot=(R(90), 0, 0))
        mb.add(torus(0.075, 0.008, 14, 3), F.gold(), loc=p + Vector((0, -0.013, 0)), rot=(R(90), 0, 0))
        for w, h in ((0.09, 0.022), (0.022, 0.09)):
            mb.add(box(w, 0.01, h, bevel=0.003), F.gold(), loc=p + Vector((0, -0.014, 0)))
    elif pendant == 'clock':
        # a pocket-sized midnight: a white dial in a gold case with a lime ring, both hands at twelve, a winder on top
        from t_newyear import clock
        c = p + Vector((0, -0.012, -0.035))
        clock(mb, F, 0.115, Matrix.Translation(c), ticks=12, depth=0.03)
        mb.add(torus(0.137, 0.009, 24, 4), F.glow('lime', 1.3), loc=c, rot=(R(90), 0, 0))
        mb.add(cyl(0.016, 0.03, 8, z0=0.118), F.gold(), loc=c)
    else:
        mb.add(slab(diamond_pts(0.7, 1.0), 0.05, bevel=0.015), F.gold(), loc=p + Vector((0, 0.005, 0)), scale=(0.2, 1, 0.2))
        mb.add(slab(diamond_pts(0.7, 1.0), 0.052, bevel=0.01), F.gem(pendant), loc=p + Vector((0, -0.006, 0.0)), scale=(0.14, 1, 0.14))
    I.node(mb)
