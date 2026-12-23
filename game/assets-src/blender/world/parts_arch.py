# Parts library, architecture: the Send tile under every landmark, the door, halls, towers,
# roofs, colonnades and street furniture. Every part is f(B, f, **params): it builds in frame f
# (glTF axes, base at y 0, the front toward +z) and reads its default colours from B.style.
import math
import bmesh
from mathutils import Matrix
import toy
from toy import g2b, nseg
from toy import (box, blk, cyl, sph, dome, tor, lathe, ext, tube, gem, prism, pyr, rrect, frame_ring,
                 S_glyph, star_pts, tick_pts, bolt_pts, heart_pts, arrow_pts, plus_pts, circle_pts, stroke, FAMILY, GROUND, Q, PAL)

PARTS = {}
def part(fn):
    PARTS[fn.__name__] = fn
    return fn

PH = 0.03       # the tile's top, every part's y 0: flush with the ground, so every door's floor is the ground you walk on
TILE_WAS = 0.46  # the tile's top before it went flush (2026-12-08): the token over each door keeps its height


def st(B, key, given=None):
    return given if given is not None else B.style.get(key, {"wall": "plaster", "trim": "stone", "roof": "roofT",
                                                              "accent": "gold", "neon": "neon:lime2"}.get(key, "plaster"))


def shade(c, k):
    """A colour key (a palette name or #hex) k times as bright; any other key as it is."""
    hx = c if c.startswith("#") else PAL.get(c)
    if hx is None:
        return c
    return "#%02x%02x%02x" % tuple(max(0, min(255, round(int(hx[i:i + 2], 16) * k))) for i in (1, 3, 5))


# The rich grain (Q["rich"]): what a building needs to read as real at the Crystal Palace's larger scale, all of it on
# the outside of the walls (the walk-in rooms are fitted inside, tools/room-fit.mjs). Every roof is laid in courses with
# capped ridges and gutters, every window has an architrave round a pane set back in it and glazing bars in thirds,
# and each district finishes its halls its own way:
GRAIN = {
    "forge": {"corner": "quoin", "rustic": True, "key": True},
    "kingdom": {"corner": "quoin", "rustic": True, "key": True},
    "valley": {"corner": "board", "shutters": "woodD"},
    "frontier": {"vigas": "woodD", "shutters": "#4f8f86"},
    "town": {"corner": "board"},
    "sendlings": {"corner": "quoin", "key": True},
}


def grain(B):
    return GRAIN.get(getattr(B, "region", None), {}) if Q["rich"] else {}


# ---------------------------------------------------------------- the Send tile
def tile(B, f, w, d, region, family, door):
    """The Send tile, flush with the ground (the owner, 2026-12-08: every building's floor at ground level, nothing
    raised to walk through, at the door or in its room): the district's ground as a patch PH thick, a band of the
    family colour's rim light round it, and a path from the door to its edge."""
    fam = "rim:" + family
    ext(f, (0, PH / 2, 0), rrect(w - 0.24, d - 0.24, 0.9), PH, GROUND[region], 'top')
    frame_ring(f, (0, 0, 0), w + 0.08, d + 0.08, 1.04, 0.2, PH + 0.006, fam)   # (the old side rim's size: room-fit's grid stays put)
    g = f.sub((0, PH, 0))
    path = {"forge": "slateD", "kingdom": "warm", "valley": "warmL", "frontier": "adobeD", "town": "inkG", "sendlings": "#d8cdf2"}[region]
    if door is not None:
        dx, dz = door[0], door[2]
        L = d / 2 - dz
        if L > 0.3:
            blk(g, (dx, -0.012, dz + L / 2), (2.6, 0.02, L), path, r=0.0)
            if region == "town":      # the street's lime curbs
                for sx in (-1, 1):
                    blk(g, (dx + sx * 1.36, -0.02, dz + L / 2), (0.1, 0.035, L), "glow:lime2", r=0.0)
    # district dressing on the ground
    if region == "town":
        n = int(w // 2.4)
        for i in range(1, n):
            x = -w / 2 + i * w / n
            blk(g, (x, -0.035, 0), (0.05, 0.05, d - 0.9), "glow:limeD", r=0.0)
        n = int(d // 2.4)
        for i in range(1, n):
            z = -d / 2 + i * d / n
            blk(g, (0, -0.035, z), (w - 0.9, 0.05, 0.05), "glow:limeD", r=0.0)
    elif region == "forge":
        for sx, sz, a in ((-1, -1, 30), (1, -1, -40), (-1, 1, 60)):
            pts = [(sx * (w / 2 - 1.2), sz * (d / 2 - 1.6)), (sx * (w / 2 - 2.4), sz * (d / 2 - 2.2)),
                   (sx * (w / 2 - 2.9), sz * (d / 2 - 3.6)), (sx * (w / 2 - 4.2), sz * (d / 2 - 4.0))]
            for (x0, z0), (x1, z1) in zip(pts, pts[1:]):
                L = math.hypot(x1 - x0, z1 - z0)
                box(g.sub(((x0 + x1) / 2, 0.0, (z0 + z1) / 2), yaw=-math.degrees(math.atan2(z1 - z0, x1 - x0))), (0, 0, 0),
                    (L + 0.12, 0.05, 0.14), "neon:lime2", r=0.0)
        for sx in (-1, 1):
            crystals(B, g.sub((sx * (w / 2 - 1.3), 0, -(d / 2 - 1.3))), n=4, h=2.6, c="gem:dia")
    elif region == "sendlings":     # Sendling Isle's toy plinth (as built 2026-11-03): a few tiles in the tint packs' pastels
        for sx, sz, c in ((-1, -1, "#9a86d6"), (1, -1, "#7fb8c8"), (-1, 1, "#c08ab0"), (1, 1, "#8fae7a")):
            blk(g, (sx * (w / 2 - 1.6), -0.035, sz * (d / 2 - 1.6)), (2.2, 0.05, 2.2), c, r=0.0)
    elif region == "frontier":
        for sx, sz, s in ((-1, -1, 1.0), (1, -1, 0.8), (1, 1, 0.6)):
            sph(g, (sx * (w / 2 - 0.9), 0.385 * s - 0.02, sz * (d / 2 - 0.9)), 0.55 * s, "rock", sc=(1.3, 0.7, 1.0), seg=10)


@part
def crystals(B, f, n=3, h=1.6, c="gem:dia", spread=0.45):
    """A cluster of hexagonal crystals leaning out: Forge Peak's diamond motif."""
    for i in range(n):
        a = 2 * math.pi * i / n + 0.4
        hh = h * (1.0 - 0.22 * i)
        gem(f.sub((spread * math.cos(a) * (i > 0), hh * 0.42, spread * math.sin(a) * (i > 0)),
                  pitch=18 * math.sin(a) * (i > 0), roll=18 * math.cos(a) * (i > 0)), (0, 0, 0), 0.22 * hh, hh, c, 'shard')


# ---------------------------------------------------------------- the door
@part
def door(B, f, w=2.3, h=3.3, style="arch", panel="ink", frame="neon:lime2", step=None, main=True, emblem=1.5, open=False, curve=None):
    """The way in: a dark door in a glowing lime frame (lime = something you can use), facing +z. Its
    threshold is the landmark's door point and the Emblem empty floats above it."""
    t = 0.26
    if style == "gate":          # a free-standing glowing gate for an open-air place
        for sx in (-1, 1):
            blk(f, (sx * (w / 2 + t / 2), 0, 0), (t * 1.4, h - w / 2, t * 1.4), frame, r=0.08)
        tor(f, (0, h - w / 2, 0), w / 2 + t / 2, t * 0.7, frame, axis='z', arc=180, seg=24, sseg=8)
    else:
        if style == "arch":
            pts = [(-w / 2, 0), (w / 2, 0)] + [((w / 2) * math.cos(math.pi * k / 10), h - w / 2 + (w / 2) * math.sin(math.pi * k / 10)) for k in range(11)]
            pts = pts[:1] + pts[1:]
            ext(f, (0, 0, 0.06), pts, 0.24, "night" if open else panel, 'front')
            for sx in (-1, 1):
                blk(f, (sx * (w / 2 + t / 2), 0, 0.1), (t, h - w / 2, 0.34), frame, r=0.06)
            tor(f, (0, h - w / 2, 0.1), w / 2 + t / 2, t / 2, frame, axis='z', arc=180, seg=20, sseg=6)
        else:
            blk(f, (0, 0, 0.06), (w, h, 0.24), "night" if open else panel, r=0.04, seg=1)
            for sx in (-1, 1):
                blk(f, (sx * (w / 2 + t / 2), 0, 0.1), (t, h + t, 0.34), frame, r=0.06)
            blk(f, (0, h, 0.1), (w + 2 * t, t, 0.34), frame, r=0.06)
        if not open:
            # two panels' seam and a gold knob
            blk(f, (0, 0.1, 0.19), (0.06, h - (w / 2 if style == "arch" else 0) - 0.3, 0.02), "inkG", r=0.0)
            sph(f, (0.32 * w, h * 0.42, 0.24), 0.12, "gold", seg=10)
    blk(f, (0, -0.02, 0.45), (w + 1.0, 0.1, 0.9), step or "stoneL", r=0.04, seg=1)
    if main and B.door is None or main == "force":
        B.door = f.world((0, 0, 0.9))
        B.emblem = f.world((0, h + emblem, 0.5))


# ---------------------------------------------------------------- walls, windows, roofs
def window(B, f, w=0.95, h=1.35, frame=None, pane="glow:goldL", arch=False, shutters=None):
    """A framed lit window on a wall face (the frame's z 0 is the wall), a sill under it and a head over it. A lit
    pane is its own still node (`_FxWin`), its origin the pane's centre facing out: the client draws a room behind it.
    Rich: an architrave standing proud of the pane, glazing bars in thirds, a keystone and shutters where the district
    has them."""
    fr = frame or st(B, "trim")
    g_ = grain(B)
    if Q["rich"]:
        t = 0.15
        for sx in (-1, 1):
            blk(f, (sx * (w / 2 + t / 2), -0.12, 0.09), (t, h + 0.3, 0.3), fr, r=0.0)
        for y0 in (-0.12, h + 0.03):
            blk(f, (0, y0, 0.09), (w + 2 * t, 0.15, 0.3), fr, r=0.0)
    else:
        blk(f, (0, -0.12, 0.02), (w + 0.3, h + 0.3, 0.16), fr, r=0.05, seg=1)
    if pane.startswith("glow:"):
        g = B.node(f.sub((0, 0.03 + h / 2, 0.1)), "FxWin")
        blk(g, (0, -h / 2, 0), (w, h, 0.1), "win:" + pane[5:], r=0.02, seg=1)
    else:
        blk(f, (0, 0.03, 0.1), (w, h, 0.1), pane, r=0.02, seg=1)
    if Q["rich"] and h >= 1.2:
        for k in (1 / 3, 2 / 3):
            blk(f, (0, 0.03 + h * k - 0.035, 0.17), (w, 0.07, 0.04), fr, r=0.0)
    else:
        blk(f, (0, h / 2 - 0.04, 0.17), (w, 0.08, 0.04), fr, r=0.0)
    blk(f, (0, -0.04, 0.17), (0.08, h + 0.04, 0.04), fr, r=0.0)
    if g_.get("key") and not arch:
        blk(f, (0, h - 0.02, 0.2), (0.26, 0.36, 0.16), fr, r=0.0)                 # the keystone
    sc = shutters if shutters is not None else g_.get("shutters")
    if sc and Q["rich"]:
        for sx in (-1, 1):
            x = sx * (w / 2 + 0.18 + w * 0.25)
            blk(f, (x, -0.04, 0.05), (w * 0.5, h + 0.12, 0.07), sc, r=0.0)
            blk(f, (x, h * 0.5, 0.1), (w * 0.5 - 0.1, 0.07, 0.03), shade(sc, 0.75), r=0.0)
    if Q["fine"]:
        blk(f, (0, -0.24, 0.14), (w + 0.6, 0.1, 0.36), fr, r=0.0)             # the sill
    if arch:
        tor(f, (0, h, 0.08), w / 2 + 0.08, 0.1, fr, axis='z', arc=180, seg=10, sseg=4)
    elif Q["fine"]:
        blk(f, (0, h + 0.18, 0.07), (w + 0.5, 0.14, 0.26), fr, r=0.0)         # the head


def windows_on(B, f, w, d, h, rows=None, skip=2.0, pane="glow:goldL", frame=None, back=False, front=True, wsize=(0.95, 1.35), arch=False):
    rows = rows or ([h * 0.62] if h < 6.5 else [h * 0.33, h * 0.7])
    for y in rows:
        # left and right faces
        n = max(1, int((d - 1.2) / 2.6))
        for i in range(n):
            z = -d / 2 + d * (i + 0.5) / n
            for sx in (-1, 1):
                window(B, f.sub((sx * w / 2, y - wsize[1] / 2, z), yaw=90 * sx), *wsize, frame=frame, pane=pane, arch=arch)
        n = max(1, int((w - 1.2) / 2.6))
        for i in range(n):
            x = -w / 2 + w * (i + 0.5) / n
            if front and abs(x) > skip:
                window(B, f.sub((x, y - wsize[1] / 2, d / 2)), *wsize, frame=frame, pane=pane, arch=arch)
            if back:
                window(B, f.sub((x, y - wsize[1] / 2, -d / 2), yaw=180), *wsize, frame=frame, pane=pane, arch=arch)


LIP = 0.055     # how far a roof course's lower edge stands proud of the one under it (m)
COURSE = 0.5    # a course's height up the slope


def _sawtooth(D, H):
    """One side of a coursed gable (u, v), from the eave at (-D, 0) up to the ridge at (0, H): each course thickest at
    its lower edge and tucked under the next."""
    S = math.hypot(D, H)
    n = max(3, int(round(S / COURSE)))
    a = (D / S, H / S); nv = (-H / S * LIP, D / S * LIP)
    pts = [(-D, 0.0)]
    for k in range(n):
        s0, s1 = S * k / n, S * (k + 1) / n
        pts.append((-D + a[0] * s0 + nv[0], a[1] * s0 + nv[1]))
        pts.append((-D + a[0] * s1, a[1] * s1))
    return pts


def coursed_gable(B, f, w, h, d, c, ridge, over, gutter):
    """A gable roof laid in courses (the gable ends show them), a capped ridge and a gutter along both eaves."""
    across, along = (w, d) if ridge == 'z' else (d, w)
    D, L = across / 2 + over, along + 2 * over
    left = _sawtooth(D, h)
    pts = left + [(-u, v) for u, v in reversed(left[:-1])]
    if ridge == 'z':
        ext(f, (0, 0, 0), pts, L, c, 'front', shade='flat')
        tube(f, [(0, h + 0.02, -L / 2), (0, h + 0.02, L / 2)], 0.13, shade(c, 0.82), seg=6)
        for sx in (-1, 1):
            blk(f, (sx * (D + 0.06), -0.16, 0), (0.16, 0.16, L), gutter, r=0.0)
    else:
        ext(f, (0, 0, 0), pts, L, c, 'side', shade='flat')
        tube(f, [(-L / 2, h + 0.02, 0), (L / 2, h + 0.02, 0)], 0.13, shade(c, 0.82), seg=6)
        for sz in (-1, 1):
            blk(f, (0, -0.16, sz * (D + 0.06)), (L, 0.16, 0.16), gutter, r=0.0)


def coursed_pyr(B, f, w, d, h, c, top, gutter):
    """A hip roof, pyramid or frustum (`top` the top's fraction of the base) laid in courses, its hips capped and a
    gutter round its eaves."""
    run = (min(w, d) / 2) * (1 - top)
    n = max(3, int(round(math.hypot(run, h) / COURSE)))
    rings = [(w / 2, d / 2, 0.0)]
    for k in range(n):
        u0, u1 = k / n, (k + 1) / n
        s0, s1 = 1 - u0 * (1 - top), 1 - u1 * (1 - top)
        rings.append((w / 2 * s0 + LIP, d / 2 * s0 + LIP, u0 * h + LIP * 0.4))
        if k < n - 1 or top > 0:
            rings.append((w / 2 * s1, d / 2 * s1, u1 * h))
    bm = bmesh.new()
    vs = [[bm.verts.new(g2b((sx * hx, y, sz * hz))) for sx, sz in ((-1, -1), (1, -1), (1, 1), (-1, 1))] for hx, hz, y in rings]
    for a, b_ in zip(vs, vs[1:]):
        for i in range(4):
            j = (i + 1) % 4
            bm.faces.new((a[i], a[j], b_[j], b_[i]))
    bm.faces.new(list(reversed(vs[0])))
    if top > 0:
        bm.faces.new(vs[-1])
    else:
        apex = bm.verts.new(g2b((0, h, 0)))
        last = vs[-1]
        for i in range(4):
            bm.faces.new((last[i], last[(i + 1) % 4], apex))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    toy._obj(f, bm, c, Matrix(), 'flat')
    for sx, sz in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
        tube(f, [(sx * w / 2, 0.04, sz * d / 2), (sx * w / 2 * top, h + 0.02, sz * d / 2 * top)], 0.09, shade(c, 0.82), seg=4)
    frame_ring(f, (0, -0.16, 0), w + 0.32, d + 0.32, 0.12, 0.2, 0.16, gutter, n=1)


def coursed_cone(B, f, r, h, c, seg):
    """A tower's cone laid in courses."""
    n = max(3, int(round(math.hypot(r, h) / COURSE)))
    k_ = nseg(seg)
    rings = [(r, 0.0)]
    for k in range(n):
        u0, u1 = k / n, (k + 1) / n
        rings.append((r * (1 - u0) + LIP, u0 * h + LIP * 0.4))
        if k < n - 1:
            rings.append((r * (1 - u1), u1 * h))
    bm = bmesh.new()
    vs = [[bm.verts.new(g2b((rr * math.sin(2 * math.pi * i / k_), y, rr * math.cos(2 * math.pi * i / k_)))) for i in range(k_)] for rr, y in rings]
    for a, b_ in zip(vs, vs[1:]):
        for i in range(k_):
            j = (i + 1) % k_
            bm.faces.new((a[i], a[j], b_[j], b_[i]))
    bm.faces.new(list(reversed(vs[0])))
    apex = bm.verts.new(g2b((0, h, 0)))
    for i in range(k_):
        bm.faces.new((vs[-1][i], vs[-1][(i + 1) % k_], apex))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    toy._obj(f, bm, c, Matrix(), 'hard')


def dome_ribs(f, r, h, c, n=12):
    """Ribs down a dome of radius r and height h (dome()'s shape), standing proud of it."""
    for i in range(n):
        p = 2 * math.pi * i / n
        pts = [((r + 0.03) * math.cos(a) * math.cos(p), (h + 0.03) * math.sin(a), (r + 0.03) * math.cos(a) * math.sin(p))
               for a in [math.pi / 2 * k / 6 for k in range(6)]]
        tube(f, pts, 0.07, c, seg=4, caps=False)


def roof(B, f, kind, w, d, h, c, over=0.5, trim=None):
    """A roof on top of a w×d block at frame y 0. Rich: laid in courses, its ridges capped and its eaves guttered."""
    if Q["rich"] and kind in ("gable", "gableZ", "hip", "pyramid", "mansard", "dome"):
        gut = shade(trim or st(B, "trim"), 0.85)
        if kind in ("gable", "gableZ"):
            coursed_gable(B, f, w, h, d, c, 'z' if kind == "gableZ" else 'x', over, gut)
        elif kind == "dome":
            r = min(w, d) / 2
            cyl(f, (0, 0, 0), r * 0.92, 0.5, trim or st(B, "trim"), seg=32)
            dome(f, (0, 0.5, 0), r * 0.86, c, h=h, seg=32)
            dome_ribs(f.sub((0, 0.5, 0)), r * 0.86, h, shade(c, 0.8))
        else:
            coursed_pyr(B, f, w + 2 * over, d + 2 * over, h, c, {"hip": 0.18, "pyramid": 0.0, "mansard": 0.62}[kind], gut)
            if kind == "mansard":
                pyr(f, (0, h, 0), (w + 2 * over) * 0.62, (d + 2 * over) * 0.62, h * 0.3, trim or st(B, "trim"), top=0.0)
        return
    if kind == "gable":
        prism(f, (0, 0, 0), w, h, d, c, ridge='x', over=over)
    elif kind == "gableZ":
        prism(f, (0, 0, 0), w, h, d, c, ridge='z', over=over)
    elif kind == "hip":
        pyr(f, (0, 0, 0), w + 2 * over, d + 2 * over, h, c, top=0.18)
    elif kind == "pyramid":
        pyr(f, (0, 0, 0), w + 2 * over, d + 2 * over, h, c, top=0.0)
    elif kind == "mansard":
        pyr(f, (0, 0, 0), w + 2 * over, d + 2 * over, h, c, top=0.62)
        pyr(f, (0, h, 0), (w + 2 * over) * 0.62, (d + 2 * over) * 0.62, h * 0.3, trim or st(B, "trim"), top=0.0)
    elif kind == "flat":
        blk(f, (0, 0, 0), (w + 0.1, 0.3, d + 0.1), c, r=0.08)
        frame_ring(f, (0, 0.2, 0), w + 0.4, d + 0.4, 0.3, 0.35, 0.6, trim or st(B, "trim"))
    elif kind == "dome":
        r = min(w, d) / 2
        cyl(f, (0, 0, 0), r * 0.92, 0.5, trim or st(B, "trim"), seg=32)
        dome(f, (0, 0.5, 0), r * 0.86, c, h=h, seg=32)
    elif kind == "shed":
        ext(f, (0, 0, 0), [(-d / 2 - over, 0), (d / 2 + over, 0), (d / 2 + over, h * 0.25), (-d / 2 - over, h)], w + 2 * over, c, 'side')
    elif kind == "crenel":
        blk(f, (0, 0, 0), (w + 0.6, 0.5, d + 0.6), trim or st(B, "trim"), r=0.08)
        n = max(3, int(w / 1.6))
        for i in range(n):
            x = -w / 2 + (w + 0.0) * (i + 0.5) / n
            for sz in (-1, 1):
                blk(f, (x, 0.5, sz * (d / 2 + 0.05)), (0.8, 0.7, 0.5), trim or st(B, "trim"), r=0.06, seg=1)
        n = max(2, int(d / 1.6))
        for i in range(n):
            z = -d / 2 + d * (i + 0.5) / n
            for sx in (-1, 1):
                blk(f, (sx * (w / 2 + 0.05), 0.5, z), (0.5, 0.7, 0.8), trim or st(B, "trim"), r=0.06, seg=1)


def facade(B, f, w, d, h, r, wall, trim, wtop, door_x):
    """A hall's walls finished as its district finishes them (GRAIN): quoins or corner boards from the water table to
    the cornice, a rusticated ground floor, and brackets under the cornice (clear of the windows' heads and the door)
    or the Frontier's vigas. All of it stands proud of the walls, and nothing crosses their inside (room-fit.mjs reads
    any face there as the building's)."""
    g = grain(B)
    y0, top, by = 0.67, h - 0.4, h - 0.74
    if g.get("corner") == "quoin":
        for sx in (-1, 1):
            for sz in (-1, 1):
                X, Z = w / 2 + 0.05, d / 2 + 0.05
                for i in range(int((top - y0 + 0.06) / 0.5)):
                    a, b = (0.7, 0.42) if i % 2 == 0 else (0.42, 0.7)
                    L = [(X, Z), (X - a, Z), (X - a, Z - 0.15), (X - 0.15, Z - 0.15), (X - 0.15, Z - b), (X, Z - b)]
                    ext(f, (0, y0 + 0.24 + i * 0.5, 0), [(sx * x, -sz * z) for x, z in L], 0.44, trim, 'top')   # an L: a shell
    elif g.get("corner") == "board":
        for sx in (-1, 1):
            for sz in (-1, 1):
                blk(f, (sx * (w / 2 - 0.11), y0, sz * (d / 2 - 0.11)), (0.34, top - y0, 0.34), trim, r=0.0)
    if g.get("rustic"):
        hx = wall if wall.startswith("#") else PAL.get(wall, "#808080")
        band = shade(wall, 1.35 if sum(int(hx[i:i + 2], 16) for i in (1, 3, 5)) < 210 else 0.84)
        y, y1 = y0 + 0.45, (h * 0.515 - 0.1) if h >= 6.5 else min(2.7, top - 0.6)
        while y < y1:
            frame_ring(f, (0, y, 0), w + 0.05, d + 0.05, r + 0.025, 0.12, 0.06, band, n=2)
            y += 0.5
    if wtop > by - 0.02:
        return
    for L, front in ((w, True), (d, False)):
        n = int((L - 1.6) / (1.15 if g.get("vigas") else 0.9))
        for i in range(n):
            u = -L / 2 + 0.8 + (L - 1.6) * (i + 0.5) / n
            for s in (-1, 1):
                if front and s > 0 and door_x is not None and abs(u - door_x) < 2.3:
                    continue
                if g.get("vigas"):       # the roof beams' ends through the wall
                    p = (u, by + 0.1, s * (d / 2 - 0.1)) if front else (s * (w / 2 - 0.1), by + 0.1, u)
                    cyl(f, p, 0.13, 0.62, g["vigas"], seg=6, bev=0.0, axis=('z' if front else 'x') if s > 0 else ('-z' if front else '-x'))
                elif front:
                    blk(f, (u, by, s * (d / 2 + 0.08)), (0.18, 0.34, 0.2), trim, r=0.0)
                else:
                    blk(f, (s * (w / 2 + 0.08), by, u), (0.2, 0.34, 0.18), trim, r=0.0)


@part
def hall(B, f, size=(8, 6, 7), wall=None, trim=None, roof_=None, roofC=None, roofH=None, over=0.5, win=True,
         winRows=None, pane="glow:goldL", door=None, chimney=None, band=True, back=False, archWin=False, frontWin=True, r=None, **kw):
    """A building: walls, a stone base band and cornice, lit windows round the sides, a roof, and the
    door in the middle of the front (door: true, a dict of door() params, or false)."""
    roof_ = kw.get("roof", roof_ or "gable")
    w, h, d = size
    wall = st(B, "wall", wall); trim = st(B, "trim", trim); roofC = st(B, "roof", roofC)
    if hasattr(B, "walls"):
        B.walls.setdefault(wall, trim)      # (dress_bare's pilasters on this wall: its trim)
    r = r if r is not None else max(0.2, min(0.55, 0.05 * min(w, d)))
    blk(f, (0, 0, 0), (w, h, d), wall, r=r, seg=3)
    if band:
        # (the base band and the water table are shells: a solid box's top would cross the room inside at knee height)
        B.rings.append(frame_ring(f, (0, 0, 0), w + 0.3, d + 0.3, r + 0.15, 0.25, 0.55, trim))
        blk(f, (0, h - 0.15, 0), (w + 0.4, 0.42, d + 0.4), trim, r=0.1)
    if band and Q["fine"]:
        B.rings.append(frame_ring(f, (0, 0.55, 0), w + 0.16, d + 0.16, r + 0.08, 0.18, 0.12, trim))   # the water table
        blk(f, (0, h - 0.4, 0), (w + 0.18, 0.25, d + 0.18), trim, r=0.04, seg=1)  # the cornice's lower step
        if h >= 6.5 and not winRows:                                              # a string course between the floors
            blk(f, (0, h * 0.515 - 0.08, 0), (w + 0.14, 0.16, d + 0.14), trim, r=0.0)
    if band and Q["fine"] and grain(B):
        rows = winRows or ([h * 0.62] if h < 6.5 else [h * 0.33, h * 0.7])
        dx = door.get("x", 0) if isinstance(door, dict) else 0
        facade(B, f, w, d, h, r, wall, trim, (max(rows) + 0.68 + 0.34) if win else 0, None if door in (None, False) else dx)
    if win:
        windows_on(B, f, w, d, h, rows=winRows, pane=pane, frame=trim, back=back or Q["rich"], arch=archWin, front=frontWin,
                   skip=(2.75 if door not in (None, False) else -1))
    rh = roofH if roofH is not None else max(1.6, min(w, d) * 0.42)
    if roof_ != "none":
        roof(B, f.sub((0, h + 0.2, 0)), roof_, w, d, rh, roofC, over, trim)
    if chimney:
        cx = chimney if isinstance(chimney, (int, float)) and not isinstance(chimney, bool) else w * 0.28
        blk(f, (cx, h * 0.8, -d * 0.18), (0.9, rh * 0.9 + h * 0.2 + 0.8, 0.9), "warm" if wall != "warm" else "stoneD", r=0.1)
        blk(f, (cx, h + rh * 0.9 + 0.8, -d * 0.18), (1.15, 0.3, 1.15), "iron", r=0.06)
    if door not in (None, False):
        dp = door if isinstance(door, dict) else {}
        dx = dp.pop("x", 0)
        PARTS["door"](B, f.sub((dx, 0, d / 2)), **dp)


@part
def rtower(B, f, r=2.5, h=10, wall=None, trim=None, roof_=None, roofC=None, roofH=None, win=True, pane="glow:goldL",
           seg=24, door=None, bands=True, winRows=None, **kw):
    """A round tower with a cone, dome, onion, crenel or flat top."""
    roof_ = kw.get("roof", roof_ or "cone")
    wall = st(B, "wall", wall); trim = st(B, "trim", trim); roofC = st(B, "roof", roofC)
    cyl(f, (0, 0, 0), r, h, wall, seg=seg, bev=0.15)
    if bands:
        B.rings.append(frame_ring(f, (0, 0, 0), 2 * (r + 0.18), 2 * (r + 0.18), r + 0.18, 0.43, 0.5, trim, n=max(3, seg // 4)))   # (a shell, as a hall's)
        cyl(f, (0, h - 0.35, 0), r + 0.25, 0.45, trim, seg=seg, bev=0.08)
    if bands and Q["fine"]:
        cyl(f, (0, h - 0.6, 0), r + 0.1, 0.25, trim, seg=seg, bev=0.0)           # the cornice's lower step
        if h >= 8:
            cyl(f, (0, h * 0.55 - 0.08, 0), r + 0.08, 0.16, trim, seg=seg, bev=0.0)  # a string course
    if win:
        rows = winRows or ([h * 0.55] if h < 8 else [h * 0.38, h * 0.72])
        n = max(3, int(2 * math.pi * r / 3.2))
        # (the doorway is 3 m wide plus its frame: no window within its half-width + 0.9 m of the door's axis)
        clear = math.degrees(math.asin(min(1.0, 2.55 / r))) if r > 0 else 90
        for y in rows:
            for i in range(n):
                a = 360 * (i + 0.5) / n
                if door not in (None, False) and abs(((a + 180) % 360) - 180) < max(25, clear) and y < 5:
                    continue
                window(B, f.sub((r * math.sin(math.radians(a)), y - 0.65, r * math.cos(math.radians(a))), yaw=a), 0.8, 1.2, frame=trim, pane=pane, shutters=False)
    rh = roofH if roofH is not None else r * 1.3
    top = f.sub((0, h + 0.1, 0))
    if roof_ == "cone" and Q["rich"]:
        coursed_cone(B, top, r + 0.5, rh, roofC, seg)
    elif roof_ == "cone":
        cyl(top, (0, 0, 0), r + 0.5, rh, roofC, r2=0.0, seg=seg, bev=0.1)
    elif roof_ == "dome":
        dome(top, (0, 0, 0), r + 0.15, roofC, h=rh, seg=seg)
        if Q["rich"]:
            dome_ribs(top, r + 0.15, rh, shade(roofC, 0.8), n=max(8, int(2 * math.pi * r / 1.4)))
    elif roof_ == "onion":
        lathe(top, (0, 0, 0), [(r * 0.9, 0), (r * 1.15, rh * 0.25), (r * 0.95, rh * 0.55), (r * 0.35, rh * 0.82), (0.1, rh * 0.98), (0, rh)], roofC, seg=seg)
    elif roof_ == "crenel":
        cyl(top, (0, -0.1, 0), r + 0.35, 0.5, trim, seg=seg, bev=0.06)
        n = max(6, int(2 * math.pi * r / 1.5))
        for i in range(n):
            a = 2 * math.pi * i / n
            blk(top, ((r + 0.15) * math.sin(a), 0.4, (r + 0.15) * math.cos(a)), (0.7, 0.7, 0.45), trim, r=0.05, seg=1)
    elif roof_ == "flat":
        cyl(top, (0, -0.1, 0), r + 0.3, 0.4, trim, seg=seg, bev=0.08)
    if door not in (None, False):
        dp = dict(door) if isinstance(door, dict) else {}
        dp.setdefault("curve", r)          # the doorway's leaves slide round the tower's curve
        PARTS["door"](B, f.sub((0, 0, r - 0.15)), **dp)


@part
def roofpart(B, f, kind="gable", w=6, d=6, h=3, c=None, over=0.4, trim=None):
    roof(B, f, kind, w, d, h, st(B, "roof", c), over, trim)


@part
def columns(B, f, n=4, w=8, h=5, r=0.38, c="marble", base=True, cap=True):
    """A row of columns along x at z 0."""
    for i in range(n):
        x = -w / 2 + w * i / max(1, n - 1)
        cyl(f, (x, 0, 0), r, h, c, seg=14, bev=0.05)
        if base: blk(f, (x, 0, 0), (r * 2.6, 0.3, r * 2.6), c, r=0.05, seg=1)
        if cap: blk(f, (x, h - 0.28, 0), (r * 2.6, 0.32, r * 2.6), c, r=0.05, seg=1)


@part
def temple(B, f, w=9, h=5, d=1.6, n=4, c="marble", roofC=None, ped=1.6, steps=2):
    """A temple front: steps, columns, an entablature and a pediment (stands in front of a hall)."""
    for i in range(steps):
        blk(f, (0, i * 0.25, d / 2 + 0.35 - i * 0.35), (w + 1.0 - i * 0.5, 0.25, d + 1.2 - i * 0.7), c, r=0.04, seg=1)
    y0 = steps * 0.25
    columns(B, f.sub((0, y0, d * 0.25)), n=n, w=w - 1.0, h=h, r=0.36, c=c)
    blk(f, (0, y0 + h, 0), (w + 0.2, 0.7, d + 0.4), c, r=0.08)
    ext(f, (0, y0 + h + 0.7, 0), [(-w / 2 - 0.2, 0), (w / 2 + 0.2, 0), (0, ped)], d + 0.4, st(B, "roof", roofC), 'front', bev=0.06)


@part
def steps(B, f, w=4, n=3, rise=0.25, run=0.45, c="stoneL"):
    """Stairs climbing toward the back (their foot at z 0)."""
    for i in range(n):
        blk(f, (0, 0, -i * run - (n - i) * run / 2 + n * run / 2 - run / 2), (w, (i + 1) * rise, (n - i) * run), c, r=0.03, seg=1)


@part
def awning(B, f, w=6, d=1.8, h=0.7, c1="lime2", c2="white", n=7, posts=False):
    """A striped awning sloping down toward the front, its back edge on the wall at y 0."""
    sw = w / n
    for i in range(n):
        x = -w / 2 + sw * (i + 0.5)
        ext(f, (x, 0, 0), [(0, 0), (-d, -h), (-d, -h - 0.45), (-d + 0.12, -h - 0.45), (-0.05, -0.08), (0.0, 0.18)], sw * 1.001,
            c1 if i % 2 == 0 else c2, 'side')
    if posts:
        for sx in (-1, 1):
            cyl(f, (sx * (w / 2 - 0.15), -h - 3.0, d - 0.15), 0.1, 3.0, "white", seg=8, bev=0.0)


@part
def chimney(B, f, w=1.0, h=3, c="warm", smoke=False):
    blk(f, (0, 0, 0), (w, h, w), c, r=0.1)
    blk(f, (0, h, 0), (w + 0.3, 0.3, w + 0.3), "iron", r=0.06)
    if smoke:
        for i, (y, r) in enumerate(((h + 1.0, 0.5), (h + 1.9, 0.62), (h + 2.9, 0.75))):
            sph(f, (0.15 * i, y, 0), r, smoke if isinstance(smoke, str) else "stoneL", seg=10)


@part
def arch(B, f, w=4, h=4, t=0.6, c="stone", d=0.8):
    """A free-standing arch (an open gateway, not the door)."""
    for sx in (-1, 1):
        blk(f, (sx * (w / 2 + t / 2), 0, 0), (t, h - w / 2, d), c, r=0.08)
    tor(f, (0, h - w / 2, 0), w / 2 + t / 2, t / 2, c, axis='z', arc=180, seg=20, sseg=8)


@part
def fence(B, f, L=8, h=1.0, c="white", n=None, rail=None):
    n = n or max(2, int(L / 1.2) + 1)
    for i in range(n):
        x = -L / 2 + L * i / (n - 1)
        blk(f, (x, 0, 0), (0.18, h, 0.18), c, r=0.04, seg=1)
    for y in (h * 0.35, h * 0.8):
        blk(f, (0, y, 0), (L, 0.12, 0.1), rail or c, r=0.02, seg=1)


@part
def lamp(B, f, h=3.2, c="iron", light="neon:lime2", head="ball"):
    cyl(f, (0, 0, 0), 0.22, 0.3, c, seg=10, bev=0.04)
    cyl(f, (0, 0, 0), 0.09, h, c, seg=8, bev=0.0)
    if head == "ball":
        sph(f, (0, h + 0.25, 0), 0.32, light, seg=12)
    else:
        blk(f, (0, h, 0), (0.5, 0.6, 0.5), light, r=0.06, seg=1)
        pyr(f, (0, h + 0.6, 0), 0.7, 0.7, 0.35, c, r=0.0)


@part
def sign(B, f, w=2.4, h=1.2, c="wood", glyph=None, gc="lime2", post=0.0, depth=0.18, frame=None):
    """A board facing +z (on posts if post > 0) with an optional glyph shape on its face."""
    y0 = post
    if post > 0:
        for sx in (-1, 1):
            blk(f, (sx * w * 0.35, 0, -0.05), (0.18, post + h * 0.5, 0.16), frame or "woodD", r=0.03, seg=1)
    blk(f, (0, y0, 0), (w, h, depth), c, r=0.06)
    if frame:
        frame_ring(f.sub((0, y0 + h / 2, 0), pitch=90), (0, -depth / 2 - 0.01, 0), w + 0.1, h + 0.1, 0.1, 0.12, depth + 0.04, frame)
    if glyph:
        PARTS["glyph"](B, f.sub((0, y0 + h / 2, depth / 2 + 0.03)), kind=glyph, s=min(w, h) * 0.75, c=gc, depth=0.08)


@part
def glyph(B, f, kind="S", s=1.0, c="lime2", depth=0.12, plane="front"):
    """A glyph as a shape (never text): S, star, star4, tick, bolt, heart, arrow, plus, ring, x, eye."""
    pts = {"S": S_glyph, "star": lambda: star_pts(5, 0.5, 0.22), "star4": lambda: star_pts(4, 0.5, 0.16, 90),
           "tick": tick_pts, "bolt": bolt_pts, "heart": heart_pts, "arrow": arrow_pts, "plus": plus_pts,
           "x": lambda: stroke([(-0.38, -0.38), (0.38, 0.38)], 0.2), "circle": circle_pts,
           "gem": lambda: [(0, 0.5), (0.3, 0.06), (0, -0.5), (-0.3, 0.06)]}.get(kind)
    if kind == "x":
        for a in (45, -45):          # a flat X turns about the up axis, a standing one about the front axis
            g = f.sub((0, 0, 0), yaw=a) if plane == "top" else f.sub((0, 0, 0), roll=a)
            ext(g, (0, 0, 0), [(u * s, v * s) for u, v in [(-0.45, -0.1), (0.45, -0.1), (0.45, 0.1), (-0.45, 0.1)]], depth, c, plane)
        return
    if kind == "ring":
        tor(f, (0, 0, 0), s * 0.36, s * 0.1, c, axis='z', seg=20, sseg=6)
        return
    if kind in ("ballot1", "ballot2"):     # the Forum's rounds: one dot, then two
        n = 1 if kind == "ballot1" else 2
        for i in range(n):
            cyl(f, ((i - (n - 1) / 2) * s * 0.42, 0, -depth / 2), s * 0.17, depth, c, axis='z', seg=16, bev=0.0)
        return
    ext(f, (0, 0, 0), [(u * s, v * s) for u, v in pts()], depth, c, plane)


@part
def bench(B, f, w=2.4, c="woodL", leg="iron"):
    for sx in (-1, 1):
        blk(f, (sx * (w / 2 - 0.25), 0, 0), (0.14, 0.5, 0.6), leg, r=0.03, seg=1)
    blk(f, (0, 0.48, 0), (w, 0.14, 0.7), c, r=0.05, seg=1)
    blk(f, (0, 0.62, -0.32), (w, 0.6, 0.12), c, r=0.05, seg=1)


@part
def tree(B, f, h=4, kind="round", c=None, trunk="woodD", fruit=None):
    """A toy tree: round, pine, palm, cactus or a coin tree (lime S coins for fruit)."""
    if kind == "cactus":
        cc = c or "greenL"
        cyl(f, (0, 0, 0), 0.42, h, cc, seg=10, bev=0.3)
        for sx, y, hh in ((-1, h * 0.35, h * 0.4), (1, h * 0.5, h * 0.35)):
            tube(f, [(0, y, 0), (sx * 0.9, y, 0), (sx * 0.9, y + hh, 0)], 0.28, cc, seg=8)
        return
    cyl(f, (0, 0, 0), 0.22 * h / 4, h * (0.5 if kind != "palm" else 0.85), trunk, seg=8, bev=0.03, r2=0.15 * h / 4)
    if kind == "pine":
        for i in range(3):
            cyl(f, (0, h * (0.28 + 0.22 * i), 0), h * (0.32 - 0.07 * i), h * 0.38, c or "green", r2=0.0, seg=12, bev=0.05)
    elif kind == "palm":
        for i in range(6):
            a = 60 * i
            tube(f.sub((0, h * 0.85, 0), yaw=a), [(0, 0, 0), (0, 0.3, 0.9), (0, 0.0, 1.8), (0, -0.6, 2.3)], 0.16, c or "green", seg=6)
    else:
        sph(f, (0, h * 0.62, 0), h * 0.3, c or "greenL", seg=14)
        sph(f, (h * 0.15, h * 0.75, h * 0.05), h * 0.2, c or "greenL", seg=12)
    if fruit:
        for i in range(5):
            a = 2 * math.pi * i / 5
            PARTS["coin"](B, f.sub((h * 0.3 * math.sin(a), h * (0.55 + 0.08 * (i % 2)), h * 0.3 * math.cos(a)), yaw=math.degrees(a)),
                          r=0.28 * h / 4, c=fruit)


@part
def rock(B, f, s=1.0, c="rock"):
    sph(f, (0, 0.35 * s, 0), 0.7 * s, c, sc=(1.25, 0.75, 1.0), seg=10)
    sph(f, (0.6 * s, 0.25 * s, 0.3 * s), 0.45 * s, c, sc=(1.0, 0.8, 1.1), seg=8)


@part
def crate(B, f, s=1.0, c="woodL"):
    blk(f, (0, 0, 0), (s, s, s), c, r=0.06, seg=1)
    for a in (45, -45):
        box(f.sub((0, s / 2, s / 2 + 0.01), roll=a), (0, 0, 0), (s * 1.25, 0.12, 0.06), "woodD", r=0.0)


@part
def barrel(B, f, h=1.2, c="wood"):
    lathe(f, (0, 0, 0), [(0.38 * h, 0), (0.45 * h, h * 0.5), (0.38 * h, h), (0, h)], c, seg=14)
    for y in (0.15, 0.85):
        tor(f, (0, h * y, 0), 0.4 * h, 0.04, "iron", seg=14, sseg=4)
