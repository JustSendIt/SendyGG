# Parts library, the rest of the signature props: crowns, a totem, a ticket booth, a billboard, an arcade
# cabinet, a rocket on its pad, display cases, a crane, sacks, mugs, chevrons, wallets, pails, a tractor.
# Same rules as parts_arch: glTF axes, base at y 0, facing +z, colours from keys, no text.
import math
import os
from toy import (box, blk, cyl, sph, dome, tor, lathe, ext, tube, gem, prism, pyr, rrect, frame_ring,
                 S_glyph, star_pts, tick_pts, heart_pts, arrow_pts, circle_pts, stroke)
from parts_arch import PARTS, part, st, window, PH, TILE_WAS, shade
from parts_sig import coin, ethgem, rocket, chain, padlock


def P(name):
    return PARTS[name]


@part
def crown(B, f, r=2.0, h=1.2, points=8, c="gold", cap="plum", jewels=("red", "eth", "lime2"), pearls="white"):
    """A crown: a gold band with jewels, pointed tips with pearls, a velvet cap inside."""
    n = points
    cyl(f, (0, 0, 0), r, h, c, seg=32, bev=0.08)
    if cap:
        dome(f, (0, h * 0.5, 0), r * 0.92, cap, h=r * 0.75, seg=24)
    for i in range(n):
        a = 2 * math.pi * (i + 0.5) / n
        cyl(f, (r * 0.9 * math.sin(a), h - 0.05, r * 0.9 * math.cos(a)), r * 0.24, r * 0.7, c, r2=0.0, seg=8, bev=0.0)
        sph(f, (r * 0.9 * math.sin(a), h + r * 0.72, r * 0.9 * math.cos(a)), r * 0.09, pearls, seg=8)
        b = 2 * math.pi * i / n
        sph(f, (r * 1.0 * math.sin(b), h * 0.5, r * 1.0 * math.cos(b)), r * 0.11, jewels[i % len(jewels)], sc=(1, 1, 0.6), seg=8)


@part
def totem(B, f, h=6, faces=("pink", "cyan", "lime2"), wood="woodL", wings="gold"):
    """A neon boomtown totem: stacked chubby faces with Sendy eyes and a pair of wings on top."""
    n = len(faces)
    seg_h = h / (n + 0.4)
    for i, c in enumerate(faces):
        y = i * seg_h
        cyl(f, (0, y, 0), 0.75, seg_h * 0.96, c, seg=12, bev=0.15)
        for sx in (-1, 1):
            sph(f, (sx * 0.28, y + seg_h * 0.62, 0.62), 0.2, "eyeWhite", sc=(1, 1.2, 0.5), seg=8)
            sph(f, (sx * 0.28, y + seg_h * 0.6, 0.72), 0.1, "pupil", sc=(1, 1, 0.5), seg=6)
        blk(f, (0, y + seg_h * 0.22, 0.66), (0.6, 0.18, 0.2), "ink", r=0.06, seg=1)
    y = n * seg_h
    for sx in (-1, 1):
        ext(f.sub((sx * 0.7, y, 0)), (0, 0, 0), [(0, 0), (sx * 1.6, 0.6), (sx * 1.4, 0.2), (sx * 1.7, -0.1), (0, -0.4)], 0.2, wings, 'front')
    sph(f, (0, y + 0.3, 0), 0.4, wings, seg=10)


@part
def booth(B, f, w=2.4, h=3.0, d=2.0, c="roofR", roofC="white", window_c="glow:goldL", stripes=True):
    """A ticket booth: a small cabin with a service window and a striped roof."""
    blk(f, (0, 0, 0), (w, h, d), c, r=0.12)
    blk(f, (0, h * 0.42, d / 2), (w * 0.7, h * 0.32, 0.12), window_c, r=0.04, seg=1)
    blk(f, (0, h * 0.4, d / 2 + 0.25), (w * 0.8, 0.12, 0.5), "woodL", r=0.03, seg=1)
    pyr(f, (0, h, 0), w + 0.6, d + 0.6, 0.9, roofC, top=0.0)
    if stripes:
        for sx in (-1, 1):
            blk(f, (sx * w * 0.32, 0, d / 2 + 0.02), (0.22, h, 0.06), "white", r=0.0)


@part
def billboard(B, f, w=8, h=4.5, post=4, c="ink", edge="neon:magenta", art="pfp", artC="lime2", legs="iron"):
    """A billboard on legs with a neon edge and a framed poster (no words)."""
    for sx in (-1, 1):
        blk(f, (sx * w * 0.32, 0, -0.2), (0.35, post + 0.4, 0.35), legs, r=0.04, seg=1)
        box(f.sub((sx * w * 0.32, post * 0.5, -0.2), roll=sx * 30), (0, 0, 0), (0.15, post * 0.9, 0.15), legs, r=0.0)
    blk(f, (0, post, 0), (w, h, 0.5), c, r=0.18)
    frame_ring(f.sub((0, post + h / 2, 0.26), pitch=90), (0, -0.05, 0), w + 0.04, h + 0.04, 0.25, 0.14, 0.12, edge)
    P("frame")(B, f.sub((0, post + 0.45, 0.3)), w=min(w, h) * 0.75, h=h - 1.2, art=art, artC=artC, bg="purpleD")
    blk(f, (0, post - 0.25, 0.4), (w + 0.4, 0.2, 0.9), legs, r=0.04, seg=1)


@part
def cabinet(B, f, h=2.4, c="purple", screen="glow:cyan", marquee="neon:magenta"):
    """An arcade cabinet: a tall box, a tilted screen, a control deck with a stick and buttons."""
    blk(f, (0, 0, 0), (1.3, h, 1.1), c, r=0.1)
    blk(f.sub((0, h * 0.62, 0.45), pitch=-12), (0, 0, 0), (1.0, h * 0.25, 0.2), screen, r=0.05, seg=1)
    blk(f, (0, h - 0.4, 0.5), (1.2, 0.35, 0.2), marquee, r=0.04, seg=1)
    blk(f.sub((0, h * 0.42, 0.55), pitch=20), (0, 0, 0), (1.25, 0.18, 0.55), "ink", r=0.04, seg=1)
    cyl(f, (-0.3, h * 0.45, 0.65), 0.04, 0.25, "iron", seg=6, bev=0.0)
    sph(f, (-0.3, h * 0.45 + 0.28, 0.65), 0.09, "red", seg=8)
    for i, cc in enumerate(("neon:lime2", "neon:gold")):
        cyl(f, (0.15 + 0.25 * i, h * 0.45 + 0.05, 0.62), 0.08, 0.06, cc, seg=8, bev=0.0)


@part
def rocketpad(B, f, r=3.5, h=0.6, rocketH=7, hazard=("gold", "ink"), body="white", trim="lime2", launch=False, payload="rocket"):
    """A launch pad with a hazard-striped ring and the Send rocket (or Sendy himself) on it."""
    cyl(f, (0, 0, 0), r, h, "iron", seg=24, bev=0.1)
    n = 16
    for i in range(n):
        a = 360 * i / n
        g = f.sub((0, h - 0.02, 0), yaw=a)
        blk(g, (0, 0, r - 0.35), (2 * math.pi * r / n * 0.98, 0.08, 0.5), hazard[i % 2], r=0.0)
    g = B.pivot(f.sub((0, h, 0)), "Rocket", {"k": "bob", "amp": 0.2, "period": 2}) if launch else f.sub((0, h, 0))
    if payload == "sendy":
        P("sendy")(B, g, h=rocketH, pose="vee")
    elif payload == "rocket":
        rocket(B, g, h=rocketH, body=body, trim=trim)


@part
def case(B, f, w=1.6, h=1.6, d=1.2, base="ink", glass="glass:dia", top="gold", inner=None, innerC="lime2"):
    """A display case on a plinth: something precious behind glass."""
    blk(f, (0, 0, 0), (w + 0.3, 1.0, d + 0.3), base, r=0.08)
    blk(f, (0, 1.0, 0), (w, h, d), glass, r=0.05, seg=1, shade='smooth')
    blk(f, (0, 1.0 + h, 0), (w + 0.2, 0.15, d + 0.2), top, r=0.04, seg=1)
    g = f.sub((0, 1.0, 0))
    if inner == "ghost":
        P("ghost")(B, g.sub((0, 0.1, 0)), s=0.85, bob=False)
    elif inner == "card":
        blk(g, (0, 0.2, 0), (w * 0.55, h * 0.75, 0.1), "white", r=0.05, seg=1)
        blk(g, (0, 0.2 + h * 0.3, 0.06), (w * 0.45, h * 0.35, 0.06), innerC, r=0.02, seg=1)
    elif inner == "urn":
        P("urn")(B, g, h=h * 0.85, c=innerC)
    elif inner == "gem":
        ethgem(B, g.sub((0, h * 0.5, 0)), r=w * 0.18)
    elif inner == "coin":
        coin(B, g.sub((0, h * 0.5, 0)), r=w * 0.28)


@part
def crane(B, f, h=8, L=5, c="orange", hook="iron", load=None):
    """A crane: a mast, a jib out to +x and a cable with something hanging from it."""
    blk(f, (0, 0, 0), (0.6, h, 0.6), c, r=0.06)
    blk(f, (L / 2 - 0.6, h, 0), (L + 1.2, 0.5, 0.5), c, r=0.06)
    blk(f, (-1.2, h - 0.5, 0), (1.2, 1.0, 1.0), "iron", r=0.08, seg=1)
    tube(f, [(L - 0.4, h, 0), (L - 0.4, h * 0.45, 0)], 0.05, hook, seg=4)
    tor(f, (L - 0.4, h * 0.45 - 0.25, 0), 0.25, 0.07, hook, axis='z', seg=10, sseg=4)
    if load == "nft":
        g = B.pivot(f.sub((L - 0.4, h * 0.45 - 0.5, 0)), "Load", {"k": "swing", "axis": "z", "period": 4, "amp": 6})
        chain(B, g, pts=((0, 0, 0), (0, -0.9, 0)), r=0.2)
        P("frame")(B, g.sub((0, -3.2, 0)), w=1.8, h=2.0, art="pfp", artC="orange")
        padlock(B, g.sub((0, -3.6, 0.2)), s=0.35)


@part
def sack(B, f, s=1.0, c="warm", tie="woodD", glyph="S", gc="limeDark"):
    """A money bag tied at the neck, the S on its face."""
    g = f.sub((0, 0, 0), s=s)
    lathe(g, (0, 0, 0), [(0.35, 0), (0.62, 0.3), (0.6, 0.75), (0.3, 1.05), (0.22, 1.15), (0.35, 1.35), (0, 1.3)], c, seg=14)
    tor(g, (0, 1.12, 0), 0.24, 0.06, tie, seg=12, sseg=4)
    if glyph:
        ext(g, (0, 0.55, 0.6), [(u * 0.6, v * 0.6) for u, v in S_glyph(6)], 0.06, gc, 'front')


@part
def mug(B, f, s=1.0, c="gold", foam="cream"):
    g = f.sub((0, 0, 0), s=s)
    cyl(g, (0, 0, 0), 0.5, 1.1, c, seg=14, bev=0.06)
    cyl(g, (0, 1.05, 0), 0.52, 0.25, foam, seg=14, bev=0.1)
    tor(g, (0.55, 0.55, 0), 0.28, 0.09, c, axis='z', seg=12, sseg=6, arc=200, a0=-100)


@part
def chevron(B, f, s=1.0, c="neon:lime2", n=3, gap=0.55, depth=0.25):
    """A stack of upward chevrons (a boost)."""
    pts = [(-0.6, 0), (0, 0.45), (0.6, 0), (0.6, -0.28), (0, 0.17), (-0.6, -0.28)]
    for i in range(n):
        ext(f, (0, i * gap * s, 0), [(u * s, v * s) for u, v in pts], depth, c, 'front')


@part
def wallet(B, f, s=1.0, c="lime2", clasp="gold"):
    g = f.sub((0, 0, 0), s=s)
    blk(g, (0, 0, 0), (0.9, 0.65, 0.18), c, r=0.08, seg=1)
    blk(g, (0, 0.38, 0.06), (0.92, 0.3, 0.12), c, r=0.06, seg=1)
    sph(g, (0.3, 0.38, 0.14), 0.07, clasp, seg=6)


@part
def pail(B, f, s=1.0, c="lime2", lock=True):
    g = f.sub((0, 0, 0), s=s)
    lathe(g, (0, 0, 0), [(0.4, 0), (0.55, 0.85), (0.5, 0.85), (0.36, 0.07), (0, 0.07)], c, seg=14)
    tor(g, (0, 0.85, 0), 0.5, 0.03, "iron", axis='x', arc=180, seg=10, sseg=4)
    if lock:
        padlock(B, g.sub((0, 0.25, 0.48)), s=0.17)


@part
def tractor(B, f, c="redD", wheel="ink", reel="gold"):
    """A toy harvester: a cab, big back wheels and a turning reel in front."""
    blk(f, (0, 0.5, 0), (1.8, 1.0, 2.6), c, r=0.2)
    blk(f, (0, 1.5, -0.4), (1.5, 1.2, 1.3), "glass:dia", r=0.12, seg=1, shade='smooth')
    blk(f, (0, 2.7, -0.4), (1.7, 0.18, 1.5), c, r=0.06, seg=1)
    for sx in (-1, 1):
        cyl(f, (sx * 0.95, 0.75, -0.7), 0.75, 0.4, wheel, axis='x' if sx > 0 else '-x', seg=16, bev=0.08)
        cyl(f, (sx * 0.95, 0.45, 0.9), 0.45, 0.3, wheel, axis='x' if sx > 0 else '-x', seg=12, bev=0.06)
    g = B.pivot(f.sub((0, 0.8, 1.9)), "Reel", {"k": "spin", "axis": "x", "period": 2, "dir": -1})
    cyl(g, (-1.3, 0, 0), 0.12, 2.6, "iron", axis='x', seg=8, bev=0.0)
    for i in range(5):
        box(g.sub((0, 0, 0), pitch=72 * i), (0, 0.5, 0), (2.4, 0.1, 0.25), reel, r=0.02, seg=1)


@part
def funnel(B, f, r=1.0, h=1.6, c="tin", pipe=None):
    cyl(f, (0, 0, 0), 0.2, h * 0.4, c, seg=10, bev=0.0)
    cyl(f, (0, h * 0.4, 0), 0.22, h * 0.6, c, r2=r, seg=14, bev=0.0)
    if pipe:
        tube(f, [tuple(p) for p in pipe], 0.18, c, seg=8)


@part
def rug(B, f, L=3.2, r=0.5, c="roofR", band="gold", chained=True):
    """A rolled rug, chained down so nobody can pull it."""
    cyl(f, (-L / 2, r, 0), r, L, c, axis='x', seg=16, bev=0.08)
    for x in (-L * 0.3, L * 0.3):
        tor(f, (x, r, 0), r + 0.03, 0.06, band, axis='x', seg=16, sseg=4)
    if chained:
        chain(B, f, pts=((-L * 0.15, 0.1, r + 0.2), (-L * 0.15, 2 * r + 0.1, 0), (-L * 0.15, 0.1, -r - 0.2)), r=0.2)
        padlock(B, f.sub((-L * 0.15, 0.0, r + 0.35)), s=0.3)


@part
def mansion_ghosts(B, f, n=3, R=4, y=8, s=0.9):
    """Ghosts drifting round a roof, each on its own bob."""
    for i in range(n):
        a = 2 * math.pi * i / n + 0.6
        P("ghost")(B, f.sub((R * math.sin(a), y + 0.6 * i, R * math.cos(a)), yaw=math.degrees(a)), s=s, period=4, phase=i / n)


@part
def infoI(B, f, h=1.6, c="neon:lime2", depth=0.35):
    """The info sign 'i' as a shape: a dot over a bar."""
    sph(f, (0, h * 0.85, 0), h * 0.13, c, sc=(1, 1, depth / (h * 0.26)), seg=12)
    blk(f, (0, 0, 0), (h * 0.22, h * 0.6, depth), c, r=0.05, seg=1)


@part
def ladder(B, f, h=8, w=1.2, c="woodL", locks=4, lockC="gold"):
    """A ladder leaning back on a wall, a padlock hung on every other rung."""
    g = f.sub((0, 0, 0), pitch=-10)
    for sx in (-1, 1):
        blk(g, (sx * w / 2, 0, 0), (0.16, h, 0.16), c, r=0.03, seg=1)
    n = int(h / 0.8)
    for i in range(n):
        blk(g, (0, 0.5 + i * 0.8, 0), (w, 0.1, 0.1), c, r=0.0)
    for i in range(locks):
        padlock(B, g.sub((0, 0.9 + i * h / (locks + 0.5), 0.12)), s=0.35 + 0.08 * i)


@part
def bunting(B, f, pts=((-5, 4, 0), (5, 4, 0)), sag=0.6, n=9, cols=("pink", "cyan", "lime2", "gold")):
    """Pennant flags strung between points."""
    for (x0, y0, z0), (x1, y1, z1) in zip(pts, pts[1:]):
        Pp = []
        for i in range(n + 1):
            t = i / n
            Pp.append((x0 + (x1 - x0) * t, y0 + (y1 - y0) * t - sag * 4 * t * (1 - t), z0 + (z1 - z0) * t))
        tube(f, Pp, 0.03, "ink", seg=4)
        yaw = math.degrees(math.atan2(x1 - x0, z1 - z0)) - 90
        for i in range(n):
            x, y, z = [(Pp[i][k] + Pp[i + 1][k]) / 2 for k in range(3)]
            ext(f.sub((x, y, z), yaw=yaw), (0, 0, 0), [(-0.3, 0), (0.3, 0), (0, -0.6)], 0.05, cols[i % len(cols)], 'front')


@part
def passtrack(B, f, r0=5.6, r1=4.4, y0=4.6, y1=13.2, a0=200.0, turns=1.15,
              cols=("stoneL",) * 3 + ("greenL",) * 3 + ("eth",) * 3 + ("violet",) * 3 + ("gold",), rail="neon:lime2"):
    """The season pass as a spiral stair of 13 weekly steps climbing the tower, coloured by rarity
    (common, uncommon, rare, epic, legendary), each holding its week's prize as a little gem, on a neon rail."""
    n = len(cols)
    pts = []
    for i in range(n):
        t = i / (n - 1)
        a = math.radians(a0 + 360 * turns * t)
        r = r0 + (r1 - r0) * t
        y = y0 + (y1 - y0) * t
        g = f.sub((r * math.sin(a), y, r * math.cos(a)), yaw=math.degrees(a))
        blk(g, (0, -0.35, 0), (1.9, 0.35, 1.5), cols[i], r=0.12, seg=1)
        gem(g, (0, 0.45, 0.1), 0.24 + 0.02 * i, 0.6 + 0.04 * i, "gem:" + cols[i] if cols[i] != "stoneL" else "gem:white", 'brilliant' if i == n - 1 else 'eth')
        pts.append((r * math.sin(a) * 1.0, y - 0.3, r * math.cos(a)))
    rail_pts = []
    for k in range(4 * (n - 1) + 1):
        t = k / (4 * (n - 1))
        a = math.radians(a0 + 360 * turns * t)
        r = r0 + 1.0 + (r1 - r0) * t
        rail_pts.append((r * math.sin(a), y0 + (y1 - y0) * t + 0.35, r * math.cos(a)))
    tube(f, rail_pts, 0.07, rail, seg=6)


@part
def colonnade(B, f, R=9, arc=160, n=9, h=3.2, c="stoneL", top=True):
    """Columns standing on an arc behind the origin (round -z), with a lintel on them."""
    import parts_sig
    for i in range(n):
        a = math.radians(-arc / 2 + arc * i / (n - 1)) + math.pi
        cyl(f, (R * math.sin(a), 0, R * math.cos(a)), 0.32, h, c, seg=12, bev=0.04)
    if top:
        parts_sig._arcblock(B, f.sub((0, h, 0)), R - 0.45, R + 0.45, 0.5, arc + 6, c)


@part
def entrance(B, f, w=4.4, lz=2.6, mat=None, pot="ink2", leaf="greenL", bloom="pink", lamps=True, light="neon:goldL",
             lamp_h=3.0, string=True, plants=True, sign=None, sign_c="ink2", sign_gc=None, sign_side=1, pw=2.45, pz=0.6,
             doormat=True):
    """A building's way in, its foot at the door (z 0, the path toward +z): a doormat, a planter either side (clear of the
    3 m doorway and its pilasters: nothing to walk through on the way in), two lamp
    posts `w` m apart and `lz` m out with string lights between them, and, given a glyph, a small sign on a post beside
    the path. The lamps and bulbs are neon: the client lights them up brighter at night."""
    acc = mat or st(B, "accent")
    if doormat:
        blk(f, (0, 0, 0.75), (1.9, 0.012, 1.1), acc, r=0.0)
    if plants:
        for sx in (-1, 1):
            cyl(f, (sx * pw, 0, pz), 0.36, 0.55, pot, seg=12, bev=0.04)
            sph(f, (sx * pw, 0.82, pz), 0.44, leaf, seg=10)
            for dx, dz in ((0.18, 0.2), (-0.2, 0.12), (0.05, -0.22)):
                sph(f, (sx * pw + dx, 1.16, pz + dz), 0.1, bloom, seg=6)
    if lamps:
        for sx in (-1, 1):
            P("lamp")(B, f.sub((sx * w / 2, 0, lz)), h=lamp_h, light=light, c="ink2")
        if string:
            P("festoon")(B, f, pts=((-w / 2, lamp_h + 0.15, lz), (w / 2, lamp_h + 0.15, lz)), sag=0.45, n=7, bulbs=("neon:goldL", "neon:gold"))
    if sign:
        P("sign")(B, f.sub((sign_side * (w / 2 + 0.95), 0, lz - 0.2), yaw=-25 * sign_side), w=1.0, h=0.8, c=sign_c, glyph=sign, gc=sign_gc or acc, post=1.5)


# ---------------------------------------------------------------- the 2026-12 exterior pass
# A real doorway in every landmark's front, an idle motion for each category and baked ambient occlusion. What the
# client needs travels as node names and one vertex attribute, so a GLB grows by a few hundred bytes plus 4 per vertex:
#   Place_<id>_DoorL / _DoorR   the door leaves, moved only by the DoorOpen clip (toy.export writes it; bake.js folds
#                               the leaves into the body and slides them itself: no draw call of their own)
#   Place_<id>_Fx<Kind>         a still node whose mesh the client's shader moves (neon.js fxify): FxSpin turns about
#                               the node's up, FxBob bobs, FxWave waves like a flag (along the node's +x), FxPulse
#                               breathes and glows; FxWin is a window pane (its origin the pane's centre, facing out)
#   _AO (vertex attribute)      how open the sky is over each vertex, 1 … 0.6: bake.js darkens the vertex colour
import bpy, bmesh
from mathutils import Vector, Matrix
from mathutils.bvhtree import BVHTree
import toy
from toy import F, g2b, b2g

DOORWAY = (3.0, 3.5)   # the opening of every main door (m, the arch's top included): you walk through it
REVEAL = 0.7           # how deep it cuts into the wall: its jambs show the wall's thickness
_door0 = PARTS["door"]  # parts_arch's door: still the look of a landmark's other (painted-on) doors


def _outline(W, H, style, x0=None, x1=None, n=12):
    """The opening (or a leaf of it, x0..x1) as a 2D outline, counter-clockwise from the bottom left."""
    x0 = -W / 2 if x0 is None else x0
    x1 = W / 2 if x1 is None else x1
    if style != "arch":
        return [(x0, 0), (x1, 0), (x1, H), (x0, H)]
    R = W / 2; cy = H - R
    pts = [(x0, 0), (x1, 0)]
    arc = []
    for k in range(n + 1):
        a = math.pi * k / n
        x = R * math.cos(a)
        if x0 - 1e-6 <= x <= x1 + 1e-6:
            arc.append((x, cy + R * math.sin(a)))
    for x in (x1, x0):              # the leaf's straight edges meet the arch
        if all(abs(px - x) > 1e-4 for px, _ in arc):
            arc.append((x, cy + math.sqrt(max(0.0, R * R - x * x))))
    arc.sort(key=lambda p: -p[0])
    return pts + [p for p in arc]


@part
def door(B, f, w=2.3, h=3.3, style="arch", panel="ink", frame="neon:lime2", step=None, main=True, emblem=1.5, open=False, curve=None, depth=None):
    """The way in. A landmark's main door is a real doorway: an opening DOORWAY (or the door's own size, if larger)
    cut through the wall REVEAL deep, in the glowing lime frame (lime = something you can use), with two leaves set
    in the reveal that slide apart (round the curve, on a tower) in the DoorOpen clip. The threshold is the landmark's
    door point and the Emblem empty floats over the door, where they always were. Other doors are painted on."""
    is_main = (main and B.door is None) or main == "force"
    if not is_main:
        return _door0(B, f, w=w, h=h, style=style, panel=panel, frame=frame, step=step, main=False, emblem=emblem, open=open)
    W, H = max(w, DOORWAY[0]), max(h, DOORWAY[1])
    t = 0.26
    n0 = len(B.objs)
    if style == "gate":          # an open-air place: a free-standing gate, open already
        for sx in (-1, 1):
            blk(f, (sx * (W / 2 + t / 2), 0, 0), (t * 1.4, H - W / 2, t * 1.4), frame, r=0.08)
        tor(f, (0, H - W / 2, 0), W / 2 + t / 2, t * 0.7, frame, axis='z', arc=180, seg=24, sseg=8)
    else:
        if style == "arch":
            for sx in (-1, 1):
                blk(f, (sx * (W / 2 + t / 2), 0, 0.06), (t, H - W / 2, 0.42), frame, r=0.06)
            tor(f, (0, H - W / 2, 0.06), W / 2 + t / 2, t / 2, frame, axis='z', arc=180, seg=20, sseg=6)
        else:
            for sx in (-1, 1):
                blk(f, (sx * (W / 2 + t / 2), 0, 0.06), (t, H + t, 0.42), frame, r=0.06)
            blk(f, (0, H, 0.06), (W + 2 * t, t, 0.42), frame, r=0.06)
        if toy.Q["rich"] and not curve:
            # pilasters either side of the frame, each with a base and a capital: an entrance at the larger scale
            tr, px = st(B, "trim"), W / 2 + t + 0.2
            for sx in (-1, 1):
                blk(f, (sx * px, 0, 0.04), (0.3, H + t, 0.2), tr, r=0.0)
                blk(f, (sx * px, 0, 0.06), (0.42, 0.4, 0.28), tr, r=0.0)
                blk(f, (sx * px, H + t - 0.12, 0.06), (0.44, 0.24, 0.3), tr, r=0.0)
    up = [a - b for a, b in zip(f.world((0, 1, 0)), f.world((0, 0, 0)))]
    if abs(up[1]) > 0.9995 * math.sqrt(sum(v * v for v in up)):     # (on a crooked building's door it would tilt up)
        blk(f, (0, -0.02, 0.45), (W + 1.0, 0.035, 0.9), step or "stoneL", r=0.0)   # the threshold, flush with the floor
    B.door = f.world((0, 0, 0.9))
    B.emblem = f.world((0, h + emblem, 0.5))
    B.emblem[1] += TILE_WAS - PH                                   # (its height over the ground as before the tile went flush)
    B.doorway = (round(W, 2), round(H, 2))
    if style == "gate":
        return
    # the leaves: behind the wall's face (a tower's: on a chord deep enough that they turn inside it)
    T = REVEAL
    if curve:
        R = curve
        zc = min(R - 0.15 - 0.36, math.sqrt(max(0.0, (R - 0.12) ** 2 - (W / 2 + 0.03) ** 2)) - 0.07)
        lz = zc - (R - 0.15)
        T = max(T, -lz + 0.18)
        turn = math.degrees(math.asin(min(1.0, (W / 2 + 0.2) / max(zc, 0.1)))) + 8
    else:
        lz = -0.36
    if depth:                       # (cut deeper: through a thick front, or right through a gatehouse into what's behind)
        T = max(T, depth)
    B.cuts.append({"M": f.M.copy(), "W": W, "H": H, "style": style, "T": T, "skip": set(o.name for o in B.objs[n0:]), "curve": bool(curve)})
    col = "night" if open else panel
    for side, sx in (("L", -1), ("R", 1)):
        if curve:
            g = B.node(f.sub((0, 0, -(curve - 0.15))), "Door" + side)
            gl = g.sub((0, 0, zc))
            B.doors.append((g.pivot.name, "rotation", [0, 1, 0], -sx * turn))
        else:
            g = B.node(f, "Door" + side)
            gl = g.sub((0, 0, lz))
            d = f.world((1, 0, 0)); o = f.world((0, 0, 0))
            k = sx * (W / 2 + 0.08)
            B.doors.append((g.pivot.name, "translation", [(d[i] - o[i]) * k for i in range(3)]))
        x0, x1 = (-W / 2, 0.015) if sx < 0 else (-0.015, W / 2)
        pts = _outline(W, H - 0.02, style, x0, x1)
        ext(gl, (0, 0, 0), pts, 0.12, col, 'front')
        xs = x1 - 0.06 if sx < 0 else x0 + 0.06
        top = H - (W / 2 if style == "arch" else 0) - 0.15
        blk(gl, (xs, 0.12, 0.065), (0.07, top - 0.12, 0.03), "neon:lime2", r=0.0)          # the meeting edge glows
        if toy.Q["fine"]:
            blk(gl, ((x0 + x1) / 2, 0.45, 0.065), (W / 2 - 0.55, min(1.3, top * 0.42), 0.04), "inkG" if col != "inkG" else "ink2", r=0.0)
            blk(gl, (xs - sx * 0.22, 1.0, 0.085), (0.07, 0.55, 0.07), "gold", r=0.0)        # the handle


def cut_doorways(B):
    """Cuts each doorway through the static parts in its way (not the door's own frame), then takes away the cut's
    back faces: the opening goes through, into the building (where the Crystal Palace's rooms are)."""
    for c in B.cuts:
        Mw = c["M"]
        bm = bmesh.new()
        pts = _outline(c["W"] + 0.002, c["H"] + 0.001, c["style"])
        front, back = (0.6 if c["curve"] else 0.24), -c["T"]       # (a tower's base band stands out 0.33 m from its door)
        lo = [bm.verts.new(g2b((u, v if v > 0 else -0.06, front))) for u, v in pts]
        hi = [bm.verts.new(g2b((u, v if v > 0 else -0.06, back))) for u, v in pts]
        k = len(lo)
        bm.faces.new(lo); bm.faces.new(list(reversed(hi)))
        for i in range(k):
            j = (i + 1) % k
            bm.faces.new((lo[j], lo[i], hi[i], hi[j]))
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        me = bpy.data.meshes.new("cutter"); bm.to_mesh(me); bm.free()
        cutter = bpy.data.objects.new("cutter", me)
        bpy.context.scene.collection.objects.link(cutter)
        cutter.matrix_world = Mw
        cutter.display_type = 'WIRE'
        bpy.context.view_layer.update()
        inv = Mw.inverted()
        cut_lo = Vector((-c["W"] / 2 - 0.01, -0.1, back - 0.01)); cut_hi = Vector((c["W"] / 2 + 0.01, c["H"] + 0.01, front + 0.01))
        for ob in list(B.objs):
            if ob.parent is not None or ob.name in c["skip"] or ob.type != 'MESH':
                continue
            # its bounds in the door's frame (glTF axes) against the cutter's
            vs = [b2g(inv @ ob.matrix_world @ Vector(v)) for v in ob.bound_box]
            if any(max(v[i] for v in vs) < cut_lo[i] or min(v[i] for v in vs) > cut_hi[i] for i in range(3)):
                continue
            c["n"] = c.get("n", 0) + 1
            mods = [(m.name, m.type) for m in ob.modifiers]
            for m in list(ob.modifiers):
                ob.modifiers.remove(m)
            bo = ob.modifiers.new("Door", 'BOOLEAN')
            bo.operation = 'DIFFERENCE'; bo.solver = 'EXACT'; bo.object = cutter
            dg = bpy.context.evaluated_depsgraph_get()
            new = bpy.data.meshes.new_from_object(ob.evaluated_get(dg))
            ob.modifiers.remove(bo)
            old = ob.data
            ob.data = new
            bpy.data.meshes.remove(old)
            # the cut's back faces, flat on z = back in the door's frame and facing out of the wall: away
            bm = bmesh.new(); bm.from_mesh(ob.data)
            L = inv @ ob.matrix_world
            Ln = L.to_3x3()
            gone = []
            for fc in bm.faces:
                cc = b2g(L @ fc.calc_center_median())
                nn = Ln @ fc.normal
                ng = b2g(nn)
                if abs(cc[2] - back) < 2e-3 and ng[2] > 0.5 * nn.length:
                    gone.append(fc)
            if gone:
                bmesh.ops.delete(bm, geom=gone, context='FACES')
            bm.to_mesh(ob.data); bm.free()
            for p in ob.data.polygons: p.use_smooth = True
            for nm, ty in mods:
                if ty == 'WEIGHTED_NORMAL':
                    m = ob.modifiers.new(nm, ty); m.keep_sharp = True; m.weight = 100; m.mode = 'FACE_AREA'
        bpy.data.objects.remove(cutter)
        print("CUT %s %d parts" % (B.pid, c.get("n", 0)), flush=True)


# ---------------------------------------------------------------- an idle motion for each category
# (lend and earn have none: theirs was a windmill on the roof, taken off by the owner, 2026-12-11: "Remove random windmills
# from the tops of buildings")
IDLE = {"vote": "flag", "social": "flag", "id": "flag", "battle": "flag",
        "craft": "crystal", "mint": "crystal", "vault": "crystal", "lock": "crystal", "oracle": "orb", "time": "orb",
        "swap": "sign", "market": "sign", "launch": "sign", "games": "neon"}
IDLE_LOOK = {   # colour and glyph per category (solid toy colours and neon only: a landmark has those surfaces already, no new draw call)
    "vote": ("roofP", None), "social": ("pink", None), "id": ("lime2", None), "battle": ("red", None),
    "craft": ("neon:lime2", None), "mint": ("neon:cyan", None),
    "vault": ("neon:gold", None), "lock": ("neon:violet", None), "oracle": ("neon:cyan", None), "time": ("neon:gold", None),
    "swap": ("lime2", "arrow"), "market": ("gold", "star"), "launch": ("orange", "arrow"), "games": ("neon:magenta", "star")}


def _scene_bvh(objs):
    vs, ps = [], []
    for ob in objs:
        if ob.type != 'MESH':
            continue
        mw = ob.matrix_world
        base = len(vs)
        vs += [mw @ v.co for v in ob.data.vertices]
        ps += [[base + i for i in p.vertices] for p in ob.data.polygons]
    return BVHTree.FromPolygons(vs, ps) if ps else None


def _spot(B, w, d, need=4.2):
    """Where the idle part stands: the highest solid point (a roof, else the tile's back half) with `need` m clear over
    it and 1.25 m round it (nothing above, no animated part near), else the tile's back corner."""
    bpy.context.view_layer.update()
    solid = lambda o: o.type == 'MESH' and o.data.materials and o.data.materials[0].name.startswith("Toy_")
    still = _scene_bvh([o for o in B.objs if o.parent is None and solid(o)])
    every = _scene_bvh(B.objs)
    if still is None:
        return (0, 0, -d / 2 + 1.2)
    best = None
    up = Vector((0, 0, 1)); dn = Vector((0, 0, -1))
    xs = [-w / 2 + 1.3 + i * 0.9 for i in range(int((w - 2.6) / 0.9) + 1)]
    zs = [-d / 2 + 1.3 + i * 0.9 for i in range(int((d - 2.6) / 0.9) + 1)]
    for x in xs:
        for z in zs:
            if z > 0 and abs(x) < 2.4:
                continue                      # (not over the door: the emblem floats there)
            hit = still.ray_cast(g2b((x, 80, z)), dn)
            if hit[0] is None:
                continue
            p = hit[0]
            if hit[1].z < 0.55:
                continue                      # (too steep to stand on)
            o = p + Vector((0, 0, 0.05))
            if every.ray_cast(o, up, need)[0] is not None:
                continue
            g = b2g(p)
            if g[1] < 1.2 and g[2] > -d / 4:
                continue                      # (on the ground: the back half only, the front is the door's and its toys')
            # it stands on something solid round its foot (a pole's: a slope is fine, an edge is not)
            if any((lambda h: h[0] is None or abs(h[0].z - p.z) > 0.3)(still.ray_cast(p + Vector((dx, dy, 1.0)), dn, 2.0))
                   for dx, dy in ((0.25, 0), (-0.25, 0), (0, 0.25), (0, -0.25))):
                continue
            ok = True
            for k in range(8):
                a = math.pi * k / 4
                for hh in (0.6, 1.8, 3.2):
                    if every.ray_cast(o + Vector((0, 0, hh)), Vector((math.cos(a), math.sin(a), 0)), 1.25)[0] is not None:
                        ok = False; break
                if not ok: break
            # (and the flag's 2 m of cloth, out along +x)
            if not ok or every.ray_cast(o + Vector((0, 0, 2.6)), Vector((1, 0, 0)), 2.3)[0] is not None:
                continue
            key = (round(g[1], 1), -abs(g[0]) - abs(g[2]))
            if best is None or key > best[0]:
                best = (key, g)
    if best:
        return tuple(best[1])
    print("IDLE %s: no clear spot, the tile's back corner" % B.pid, flush=True)
    return (w / 2 - 1.2, PH, -d / 2 + 1.2)


def idle_kit(B, spec):
    """The category's idle part, on the roof's high point: a flag (vote, social, id, battle),
    a crystal (craft, mint, vault, lock), an orb in a turning ring (oracle, time), a bobbing sign (swap, market,
    launch), a neon star that pulses (games). Its moving part is an Fx node: no Idle clip, no draw call of its own."""
    cat = spec["category"]
    kind = IDLE.get(cat)
    if not kind:
        return
    w, d = spec["footprint"]
    x, y, z = _spot(B, w, d)
    print("IDLE %s %s at %.1f %.1f %.1f" % (B.pid, kind, x, y, z), flush=True)
    f = B.f.sub((x, y - 0.12, z))           # (its foot sunk a little: it may stand on a slope)
    c, gl = IDLE_LOOK[cat]
    if kind == "flag":
        cyl(f, (0, 0, 0), 0.2, 0.25, "iron", seg=10, bev=0.03)
        cyl(f, (0, 0, 0), 0.055, 3.3, "white", seg=8, bev=0.0)
        sph(f, (0, 3.36, 0), 0.12, "gold", seg=8)
        g = B.node(f.sub((0.04, 3.15, 0)), "FxWave")
        bm = bmesh.new()                    # the cloth: a strip of quads along +x so the wave can bend it
        nx, L, Hh, th = 8, 1.9, 1.15, 0.03
        rows = []
        for i in range(nx + 1):
            u = L * i / nx
            rows.append([bm.verts.new(g2b((u, -v, zz))) for v in (0, Hh) for zz in (-th, th)])
        for i in range(nx):
            a, b = rows[i], rows[i + 1]
            bm.faces.new((a[1], b[1], b[3], a[3])); bm.faces.new((a[0], a[2], b[2], b[0]))   # front, back
            bm.faces.new((a[0], b[0], b[1], a[1])); bm.faces.new((a[2], a[3], b[3], b[2]))   # top, bottom
        r = rows[-1]; bm.faces.new((r[0], r[2], r[3], r[1]))
        r = rows[0]; bm.faces.new((r[0], r[1], r[3], r[2]))
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        toy._obj(g, bm, c, Matrix(), 'flat')
        sph(g, (L * 0.45, -Hh / 2, th + 0.01), 0.2, "white", sc=(1, 1, 0.25), seg=8)
    elif kind == "crystal":
        cyl(f, (0, 0, 0), 0.24, 0.3, "iron", seg=10, bev=0.03)
        cyl(f, (0, 0, 0), 0.08, 1.4, "gold", seg=8, bev=0.0)
        cyl(f, (0, 1.4, 0), 0.34, 0.14, "gold", seg=12, bev=0.03)
        g = B.node(f.sub((0, 2.45, 0)), "FxSpin")
        gem(g, (0, 0, 0), 0.42, 1.6, c, 'eth')
        for k in range(3):
            a = 2 * math.pi * k / 3
            gem(g, (0.62 * math.cos(a), -0.25, 0.62 * math.sin(a)), 0.13, 0.5, c, 'shard')
    elif kind == "orb":
        cyl(f, (0, 0, 0), 0.24, 0.3, "iron", seg=10, bev=0.03)
        cyl(f, (0, 0.3, 0), 0.07, 1.3, "gold", seg=8, bev=0.0)
        go = B.node(f.sub((0, 2.05, 0)), "FxPulse")
        sph(go, (0, 0, 0), 0.42, c, seg=14)
        g = B.node(f.sub((0, 2.05, 0)), "FxSpin")
        tor(g.sub((0, 0, 0), roll=24), (0, 0, 0), 0.78, 0.05, "gold", axis='y', seg=24, sseg=5)
        tor(g.sub((0, 0, 0), pitch=70), (0, 0, 0), 0.68, 0.04, "goldL", axis='y', seg=24, sseg=5)
    elif kind == "sign":
        cyl(f, (0, 0, 0), 0.3, 0.25, "iron", seg=10, bev=0.03)
        blk(f, (0, 0, 0), (0.14, 1.6, 0.14), "iron", r=0.0)
        g = B.node(f.sub((0, 2.25, 0)), "FxBob")
        blk(g, (0, -0.55, 0), (1.5, 1.1, 0.16), c, r=0.08, seg=1)
        PARTS["glyph"](B, g.sub((0, 0, 0.09)), kind=gl, s=0.75, c="white", depth=0.06)
        PARTS["glyph"](B, g.sub((0, 0, -0.09), yaw=180), kind=gl, s=0.75, c="white", depth=0.06)
    elif kind == "neon":
        cyl(f, (0, 0, 0), 0.3, 0.25, "iron", seg=10, bev=0.03)
        blk(f, (0, 0, 0), (0.12, 1.5, 0.12), "iron", r=0.0)
        g = B.node(f.sub((0, 2.2, 0)), "FxPulse")
        PARTS["glyph"](B, g, kind=gl, s=1.3, c=c, depth=0.16)


# ---------------------------------------------------------------- baked ambient occlusion
def _hemi(n=14):
    """n directions over the +z hemisphere, cosine-weighted (a golden-angle spiral: the same every build)."""
    out = []
    for i in range(n):
        r = math.sqrt((i + 0.5) / n)
        a = i * 2.39996323
        out.append(Vector((r * math.cos(a), r * math.sin(a), math.sqrt(max(0.0, 1 - r * r)))))
    return out


BAY = 1.7      # the widest a dressed wall's bays get (m): under 3 m at the Crystal Palace's largest scale (x1.55)
STOREY = 2.6   # a string course every this far up a dressed wall
PIER = 0.42    # a pilaster's width: over half a metre drawn at the smallest scale (x1.22), so bare-walls' 0.5 m samples
               # always land on it


def dress_bare(B, step=0.3, reach=0.4, least=(1.5, 1.5, 5.0)):
    """No blank walls (the owner, 2026-12-06): every big flat wall face left bare once the building stands (nothing
    of it within `reach` in front, and open to the outside, as tools/bare-walls.mjs judges) is dressed where it is bare:
    pilasters in bays no wider than BAY, a string course every STOREY up, and a raised panel in each bay. Bare patches
    at least `least` (width, height, area; model m) get it; the pieces stand proud of the face and never cross the
    building's inside (tools/room-fit.mjs fits the rooms there)."""
    bpy.context.view_layer.update()
    meshes = [o for o in B.objs if o.type == 'MESH']
    tree = _scene_bvh(meshes)
    if tree is None:
        return
    key_of = {m.name: k for k, m in toy._M.items()}
    up = Vector((0, 0, 1))
    groups = {}
    for ob in meshes:
        mat = ob.data.materials[0] if ob.data.materials else None
        piv = ob.parent
        if mat is None or not mat.name.startswith("Toy_") or mat.name not in key_of:
            continue
        if piv is not None and ("_Fx" in piv.name or "_Door" in piv.name or piv.name not in B.pivot_world):
            continue                       # (a moving part's pieces move with it; never on a leaf or a shader part)
        mw = ob.matrix_world
        nm = mw.to_3x3().inverted().transposed()
        for p in ob.data.polygons:
            n = (nm @ p.normal).normalized()
            if abs(n.z) > 0.5:             # (a wall as bare-walls.mjs counts one: steeper than 60 degrees)
                continue
            c = mw @ p.center
            g = groups.setdefault((piv.name if piv else "", round(n.x * 40), round(n.y * 40), round(n.z * 40), round(n.dot(c) / 0.04)),
                                  {"n": n, "d": n.dot(c), "pts": [], "area": 0.0, "col": key_of[mat.name], "piv": piv})
            g["pts"] += [mw @ ob.data.vertices[i].co for i in p.vertices]
            g["area"] += p.area * (mw.to_3x3().determinant() ** (2 / 3))
    made = 0
    for g in groups.values():
        if os.environ.get("DRESS_DEBUG") and g["area"] > 8:
            print("GROUP %s n=(%.2f,%.2f,%.2f) d=%.2f %s area %.1f" % (B.pid, g["n"].x, g["n"].y, g["n"].z, g["d"], g["col"], g["area"]), flush=True)
        if g["area"] < least[2]:
            continue
        n = g["n"]
        u = up.cross(n).normalized()
        v = n.cross(u)
        us = [q.dot(u) for q in g["pts"]]; vs = [q.dot(v) for q in g["pts"]]
        u0, u1, v0, v1 = min(us), max(us), min(vs), max(vs)
        nu, nv = int((u1 - u0) / step), int((v1 - v0) / step)
        if nu < 2 or nv < 2:
            continue
        o = n * g["d"]
        bare = {}
        for iu in range(nu + 1):
            for iv in range(nv + 1):
                q = o + u * (u0 + step * (iu + 0.5)) + v * (v0 + step * (iv + 0.5))
                hit = tree.ray_cast(q + n * reach, -n, reach + 0.05)
                if hit[0] is None or abs(hit[3] - reach) > 0.03 or hit[1].dot(n) < 0.95:
                    continue                                     # not on this face, or something stands on it
                if tree.ray_cast(q + n * 0.02, n, 1e4)[0] is not None:
                    continue                                     # facing the building itself: not an outside wall
                bare[(iu, iv)] = True
        seen = set()
        for start in list(bare):
            if start in seen:
                continue
            patch, todo = [], [start]
            seen.add(start)
            while todo:
                c = todo.pop(); patch.append(c)
                for du, dv in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                    nb = (c[0] + du, c[1] + dv)
                    if nb in bare and nb not in seen:
                        seen.add(nb); todo.append(nb)
            a0 = min(c[0] for c in patch); a1 = max(c[0] for c in patch) + 1
            b0 = min(c[1] for c in patch); b1 = max(c[1] for c in patch) + 1
            W, H = (a1 - a0) * step, (b1 - b0) * step
            if os.environ.get("DRESS_DEBUG"):
                print("PATCH %s n=(%.2f,%.2f,%.2f) d=%.2f %s %dx%d %.1fx%.1f" % (B.pid, n.x, n.y, n.z, g["d"], g["col"], a1 - a0, b1 - b0, W, H), flush=True)
            if W < least[0] or H < least[1] or len(patch) * step * step < least[2]:
                continue
            made += _dress(B, g, patch, (a0, a1, b0, b1), o, u, v, n, u0, v0, step)
    if made:
        print("DRESSED %s %d pieces" % (B.pid, made), flush=True)


def _dress(B, g, patch, box_, o, u, v, n, u0, v0, step):
    """One bare patch's pilasters, string courses and panels (see dress_bare): each piece only where the patch is."""
    cells = set(patch)
    a0, a1, b0, b1 = box_
    col = g["col"]
    hx = col if col.startswith("#") else toy.PAL.get(col, "#808080")
    dark = sum(int(hx[i:i + 2], 16) for i in (1, 3, 5)) < 240
    panel = shade(col, 1.25 if dark else 0.86)
    # a hall's wall takes its own trim; anything else (a chest, a cabinet, a screen's back) its own colour, deeper
    trim = getattr(B, "walls", {}).get(col) or shade(col, 1.5 if dark else 0.72)
    count = 0

    def piece(uc, va, w, h, c, depth, z0=-0.02):
        nonlocal count
        q = o + u * uc + v * va
        # the face's own frame (glTF x along u, y up the face, z out of it), under the part's pivot if it moves
        M = Matrix(((u.x, -n.x, v.x, q.x), (u.y, -n.y, v.y, q.y), (u.z, -n.z, v.z, q.z), (0, 0, 0, 1)))
        blk(F(B, M, g["piv"]), (0, 0, z0 + depth / 2), (w, h, depth), c, r=0.0)
        count += 1

    def runs(cols, rows, along_u):
        """The bare stretches of one column (along v) or row (along u) of cells: [(first, last), ...]."""
        out, cur = [], None
        for k in (cols if along_u else rows):
            ok = ((k, rows) if along_u else (cols, k)) in cells
            if ok and cur is None:
                cur = [k, k]
            elif ok:
                cur[1] = k
            elif cur is not None:
                out.append(cur); cur = None
        if cur is not None:
            out.append(cur)
        return out

    W, H = (a1 - a0) * step, (b1 - b0) * step
    nb = max(2, math.ceil(W / getattr(B, "dress_bay", BAY)))
    xs = [a0 + (a1 - a0) * j / nb for j in range(1, nb)]
    ns = max(1, math.ceil(H / STOREY)) if H > STOREY * 0.85 else 1
    ys = [b0 + (b1 - b0) * j / ns for j in range(1, ns)]
    for x in xs:                                                  # the pilasters
        ic = int(round(x)) if int(round(x)) < a1 else a1 - 1
        for r0, r1 in runs(ic, range(b0, b1), False):
            piece(u0 + step * x, v0 + step * r0, PIER, step * (r1 - r0 + 1), trim, 0.12)
    for y in ys:                                                  # the string courses
        ir = int(round(y)) if int(round(y)) < b1 else b1 - 1
        for c0, c1 in runs(range(a0, a1), ir, True):
            piece(u0 + step * (c0 + c1 + 1) / 2, v0 + step * y - 0.08, step * (c1 - c0 + 1), 0.16, trim, 0.1)
    xb = [a0] + xs + [a1]; yb = [b0] + ys + [b1]
    for i in range(len(xb) - 1):                                  # a raised panel in each bay, where it is all bare
        for j in range(len(yb) - 1):
            ca, cb, ra, rb = xb[i] * step + 0.3, xb[i + 1] * step - 0.3, yb[j] * step + 0.32, yb[j + 1] * step - 0.32
            if cb - ca < 0.5 or rb - ra < 0.6:
                continue
            corners = [(int((ca + 0.05) / step), int((ra + 0.05) / step)), (int((cb - 0.05) / step), int((ra + 0.05) / step)),
                       (int((ca + 0.05) / step), int((rb - 0.05) / step)), (int((cb - 0.05) / step), int((rb - 0.05) / step)),
                       (int((ca + cb) / 2 / step), int((ra + rb) / 2 / step))]
            if not all(c in cells for c in corners):
                continue
            uc, t = u0 + (ca + cb) / 2, 0.09
            piece(uc, v0 + ra, cb - ca, t, panel, 0.06)
            piece(uc, v0 + rb - t, cb - ca, t, panel, 0.06)
            for x_ in (ca + t / 2, cb - t / 2):
                piece(u0 + x_, v0 + ra + t, t, rb - ra - 2 * t, panel, 0.06)
    return count


def _inside(tree, p, lo, hi):
    """Whether p (Blender axes) is inside a closed mesh (its BVH, bounds lo..hi): an odd count of crossings up a ray."""
    if any(p[i] <= lo[i] + 0.01 or p[i] >= hi[i] - 0.01 for i in range(3)):
        return False
    d = Vector((0.31, 0.27, 0.91)).normalized()
    n, q = 0, p.copy()
    for _ in range(64):
        hit = tree.ray_cast(q, d)
        if hit[0] is None:
            break
        n += 1
        q = hit[0] + d * 1e-4
    return n % 2 == 1


def bury_rings(B):
    """The base bands and water tables round each hall and tower (B.rings) lose their faces buried in another opaque
    body (a wing, a tower, the next hall): in a walk-in room that spans both they'd stand as a bar at knee height."""
    bpy.context.view_layer.update()
    rings = [o for o in getattr(B, "rings", []) if o is not None and o.name in bpy.data.objects]
    names = set(o.name for o in rings)
    bodies = []
    for o in B.objs:
        mat = o.data.materials[0].name if o.type == 'MESH' and o.data.materials else ""
        if o.parent is not None or o.name in names or not mat.startswith("Toy_"):
            continue
        vs = [o.matrix_world @ v.co for v in o.data.vertices]
        if not vs:
            continue
        lo = Vector([min(v[i] for v in vs) for i in range(3)]); hi = Vector([max(v[i] for v in vs) for i in range(3)])
        e = hi - lo
        if e.x * e.y * e.z >= 0.5:
            bodies.append((_scene_bvh([o]), lo, hi))
    gone = 0
    for ob in rings:
        mw = ob.matrix_world
        bm = bmesh.new(); bm.from_mesh(ob.data)
        dead = []
        for fc in bm.faces:
            c = fc.calc_center_median()
            pts = [mw @ c] + [mw @ (v.co + (c - v.co) * 0.08) for v in fc.verts]
            if any(all(_inside(t, p, lo, hi) for p in pts) for t, lo, hi in bodies):
                dead.append(fc)
        if dead:
            bmesh.ops.delete(bm, geom=dead, context='FACES')
            bm.to_mesh(ob.data); gone += len(dead)
        bm.free()
    if gone:
        print("BURIED %s %d ring faces" % (B.pid, gone), flush=True)


def bake_ao(B, reach=1.8, dark=0.4):
    """Per-vertex ambient occlusion over every built mesh (the tile included), written as `_AO` (1 open sky …
    1 - dark shut in: 0.6). The leaves and the window panes take theirs as they stand."""
    bpy.context.view_layer.update()
    meshes = [o for o in B.objs if o.type == 'MESH']
    tree = _scene_bvh(meshes)
    dirs = _hemi()
    zup = Vector((0, 0, 1))
    for ob in meshes:
        me = ob.data
        mw = ob.matrix_world
        nm = mw.to_3x3().inverted().transposed()
        vals = []
        for v in me.vertices:
            p = mw @ v.co
            n = (nm @ v.normal).normalized()
            q = n.rotation_difference(zup).inverted() if n.length > 0.5 else None
            o = p + n * 0.025
            hit = 0
            for dv in dirs:
                dw = (q @ dv) if q is not None else dv
                if tree.ray_cast(o, dw, reach)[0] is not None:
                    hit += 1
            vals.append(1.0 - dark * hit / len(dirs))
        at = me.attributes.get("_AO") or me.attributes.new("_AO", 'FLOAT', 'POINT')
        at.data.foreach_set("value", vals)
