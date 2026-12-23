# Parts library, signature props: the Send motifs ($SEND coins, the ETH gem, the Send diamond, the
# rocket, Sendy himself) and the props that say what a building does (a vault door, scales, a silo,
# a telescope, a chart screen, a ballot box...). Same rules as parts_arch: glTF axes, base at y 0,
# facing +z, colours from keys. No text anywhere: glyphs are shapes.
import math
import toy
import bpy, bmesh
from toy import (box, blk, cyl, sph, dome, tor, lathe, ext, tube, gem, prism, pyr, rrect, frame_ring,
                 S_glyph, star_pts, tick_pts, bolt_pts, heart_pts, arrow_pts, plus_pts, circle_pts, stroke, Q)
from parts_arch import PARTS, part, st, window


# ---------------------------------------------------------------- Send motifs
@part
def coin(B, f, r=0.6, t=None, c="lime2", s_c="limeDark", both=False, flat=False, glyph="S"):
    """A $SEND coin: a lime disc with Sendy's dark S, standing and facing +z (flat: lying face up)."""
    t = t or r * 0.3
    g = f.sub((0, 0, 0), pitch=-90) if flat else f
    cyl(g, (0, 0, -t / 2), r, t, c, axis='z', seg=24 if r > 0.4 else 16, bev=t * 0.3)
    if glyph:
        for side in ((1, -1) if both else (1,)):
            gg = g.sub((0, 0, side * (t / 2 + 0.01)), yaw=0 if side > 0 else 180)
            if glyph == "S":
                ext(gg, (0, 0, 0.02), [(u * r * 1.25, v * r * 1.25) for u, v in S_glyph(8)], max(0.04, t * 0.25), s_c, 'front')
            else:
                PARTS["glyph"](B, gg.sub((0, 0, 0.02)), kind=glyph, s=r * 1.2, c=s_c, depth=max(0.04, t * 0.25))


@part
def coins(B, f, n=5, r=0.6, c="lime2", s_c="limeDark", jitter=0.06):
    """A stack of $SEND coins lying flat, the S on top."""
    t = r * 0.3
    for i in range(n):
        top = i == n - 1
        x = jitter * math.sin(i * 2.3) * r; z = jitter * math.cos(i * 1.7) * r
        coin(B, f.sub((x, t / 2 + i * t * 1.02, z), yaw=37 * i), r=r, t=t, c=c, s_c=s_c, flat=True, glyph="S" if top else None)


@part
def coinpile(B, f, r=2.0, h=1.0, c="lime2", n=9, coinR=0.45):
    """A heap of coins: a low mound with coins lying on it."""
    dome(f, (0, 0, 0), r, c, h=h, seg=20)
    for i in range(n):
        a = 2.4 * i
        rr = r * 0.75 * math.sqrt((i + 0.5) / n)
        y = h * math.sqrt(max(0.0, 1 - (rr / r) ** 2))
        coin(B, f.sub((rr * math.cos(a), y, rr * math.sin(a)), pitch=-70, yaw=math.degrees(a)), r=coinR, glyph="S" if i % 3 == 0 else None)


@part
def ethgem(B, f, r=0.5, h=None, c="gem:eth"):
    """The ETH gem: a tall blue octahedron standing on its point (centred on the frame)."""
    gem(f, (0, 0, 0), r, h or r * 2.6, c, 'eth')


@part
def diamond(B, f, r=1.5, h=None, c="gem:dia", seg=8):
    """The Send diamond: a brilliant cut, table up, centred on the frame."""
    gem(f, (0, 0, 0), r, h or r * 1.25, c, 'brilliant', seg=seg)


@part
def rocket(B, f, h=4.0, body="white", trim="lime2", flame=True, window_=True, fins=3):
    """The Send rocket (the logo's, not Sendy): white body, lime nose and fins, a porthole and a flame."""
    R = h * 0.17
    lathe(f, (0, h * 0.1, 0), [(R * 0.72, 0), (R, h * 0.12), (R, h * 0.5), (R * 0.82, h * 0.7), (R * 0.5, h * 0.82)], body, seg=20)
    lathe(f, (0, h * 0.1 + h * 0.82, 0), [(R * 0.52, -0.02), (R * 0.3, h * 0.07), (0, h * 0.11)], trim, seg=20)
    cyl(f, (0, h * 0.02, 0), R * 0.6, h * 0.1, "iron", r2=R * 0.75, seg=16, bev=0.03)
    for i in range(fins):
        az = 180 + 360 * i / fins          # one fin at the back, two at the front sides (as Sendy's)
        ext(f.sub((0, h * 0.1, 0), yaw=az), (0, 0, 0), [(-R * 0.6, h * 0.02), (-R * 0.6, h * 0.34), (-R * 1.75, h * 0.04), (-R * 1.75, -h * 0.1)],
            h * 0.045, trim, 'side', bev=0.02)
    if window_:
        tor(f, (0, h * 0.1 + h * 0.42, R * 0.93), R * 0.38, R * 0.09, "gold", axis='z', seg=16, sseg=6)
        sph(f, (0, h * 0.1 + h * 0.42, R * 0.9), R * 0.36, "glow:dia", sc=(1, 1, 0.45), seg=14)
    if flame:
        cyl(f, (0, h * 0.04, 0), R * 0.55, h * 0.36, "neon:orange", r2=0.0, axis='-y', seg=14, bev=0.0)
        cyl(f, (0, h * 0.04, 0), R * 0.3, h * 0.2, "neon:goldL", r2=0.0, axis='-y', seg=12, bev=0.0)


def _bez(p0, c0, c1, p1, n):
    out = []
    for i in range(n + 1):
        t = i / n; s = 1 - t
        out.append(tuple(s * s * s * p0[k] + 3 * s * s * t * c0[k] + 3 * s * t * t * c1[k] + t * t * t * p1[k] for k in (0, 1)))
    return out


@part
def sendy(B, f, h=3.2, pose="vee", body="lime", fin="limeD", nozzle="limeDark", hand="limeL"):
    """Sendy as a statue: build_sendy.py's hull profile, eyes, brows, grin, blush, fins and arms, in his
    own materials, scaled so nozzle-to-nose is h (his body centre at h·0.53). A Sendling passes its own
    colours (the sendling part)."""
    k = h / 3.19
    g = f.sub((0, 1.69 * k, 0), s=k)
    prof = _bez((0, -150), (66, -110), (96, -34), (96, 26), 13)[:-1] + _bez((96, 26), (96, 100), (52, 140), (0, 140), 11)
    prof = [(x * 0.01, -y * 0.01) for (x, y) in prof][::-1]
    hull = lathe(g, (0, 0, 0), prof, body, seg=28)
    for i, az in enumerate((90, 210, 330)):
        a = math.radians(az)
        ext(g.sub((0.6 * math.cos(a), -0.34, -0.6 * math.sin(a)), yaw=az), (0, 0, 0),
            [(0, 0.34), (0, -0.30), (0.74, -1.16), (0.92, -1.06)], 0.16, fin, 'front', bev=0.03)
    cyl(g, (0, -1.69, 0), 0.40, 0.34, nozzle, r2=0.30, seg=20, bev=0.03)
    for sx in (-1, 1):
        ey = (sx * 0.44, 0.10, 0.60)
        sph(g, ey, 0.40, "eyeWhite", sc=(1.0, 1.12, 0.72), seg=16)
        sph(g, (ey[0], ey[1] - 0.034, ey[2] + 0.216), 1.0, "pupil", sc=(0.175, 0.185, 0.151), seg=12)
        sph(g, (ey[0] - sx * 0.16, ey[1] + 0.224, ey[2] + 0.288), 1.0, "neon:white", sc=(0.075, 0.073, 0.054), seg=8)
        box(g.sub((sx * 0.44, 0.64, 0.68), roll=-6 * sx + (10 * sx if pose == "vee" else 0)), (0, 0, 0), (0.34, 0.07, 0.09), nozzle, r=0.03, seg=1)
        sph(g, (sx * 0.66, -0.26, 0.62), 0.2, "blush", sc=(1.0, 0.64, 0.26), seg=10)
        # arms: up in a V (the videos' win) or relaxed
        up = 105 if pose == "vee" else 38
        sh = g.sub((sx * 0.80, -0.18, 0), roll=sx * (up - 0) if pose == "vee" else -sx * 38)
        cyl(sh, (sx * 0.07, 0, 0), 0.155, 0.78, body, axis='x' if sx > 0 else '-x', seg=12, bev=0.05)
        sph(sh, (sx * 0.90, 0, 0), 0.25, hand, seg=12)
    # the grin: the bottom half of a sphere, flat on top, carved into the hull as a dent (build_sendy.py's)
    cut = lathe(g.sub((0, -0.42, 0.80), s=(1.05, 0.92, 0.62)), (0, 0, 0),
                [(0, -0.5)] + [(0.5 * math.sin(math.pi / 2 * i / 6), -0.5 * math.cos(math.pi / 2 * i / 6)) for i in range(1, 7)], "mouthInner", seg=20)
    carve(B, hull, cut)


def _mixhex(h, t, to):
    a = [int(h.lstrip('#')[i:i + 2], 16) for i in (0, 2, 4)]
    b = [int(to.lstrip('#')[i:i + 2], 16) for i in (0, 2, 4)]
    return "#" + "".join("%02x" % round(x + (y - x) * t) for x, y in zip(a, b))


@part
def sendling(B, f, h=1.8, c="#9b6bff", pose="relaxed"):
    """A Sendling (contracts/sendlings/SENDLINGS.md): Sendy's toy rocket-egg in a tint pack's colour, with
    the same eyes, carved grin and fins, its shades mixed from the tint (darker fins and nozzle, lighter hands)."""
    sendy(B, f, h=h, pose=pose, body=c, fin=_mixhex(c, 0.22, "#1f1238"), nozzle=_mixhex(c, 0.6, "#1f1238"),
          hand=_mixhex(c, 0.35, "#fff8dc"))


def carve(B, body, cutter):
    """A dent instead of a lid: the cutter (a closed solid) is cut out of body with an Exact Boolean difference
    and deleted. Its material (Toy_MouthInner) moves onto the dent's walls, whose normals face out of the solid
    into the dent; the rim, and the fold into the flat roof, are sharp edges so they stay crisp."""
    for ob in (body, cutter):            # lathe() winds a bottom pole's fan inward: both solids face out first
        bm = bmesh.new(); bm.from_mesh(ob.data)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
        bm.to_mesh(ob.data); bm.free()
    bpy.context.view_layer.update()
    mod = body.modifiers.new("Carve", 'BOOLEAN')
    mod.operation, mod.solver, mod.object, mod.material_mode = 'DIFFERENCE', 'EXACT', cutter, 'TRANSFER'
    me = bpy.data.meshes.new_from_object(body.evaluated_get(bpy.context.evaluated_depsgraph_get()))
    body.modifiers.remove(mod)
    inner = [m.name for m in me.materials].index(cutter.data.materials[0].name)
    faces = {}
    for p in me.polygons:
        for k in p.edge_keys:
            faces.setdefault(k, []).append(p)
    sharp = me.attributes.get("sharp_edge") or me.attributes.new("sharp_edge", 'BOOLEAN', 'EDGE')
    for e in me.edges:
        fs = faces.get(e.key, [])
        if len(fs) == 2 and inner in (fs[0].material_index, fs[1].material_index) and (
                fs[0].material_index != fs[1].material_index or fs[0].normal.angle(fs[1].normal, 0) > math.radians(40)):
            sharp.data[e.index].value = True
    old = body.data
    body.data = me
    me.name = old.name
    bpy.data.meshes.remove(old)
    B.objs.remove(cutter)
    cm = cutter.data
    bpy.data.objects.remove(cutter)
    bpy.data.meshes.remove(cm)


# ---------------------------------------------------------------- signature props
@part
def vault(B, f, r=2.4, d=0.7, c="steel", rim="steelD", wheel="gold", spin=False):
    """A round vault door facing +z: a thick disc in a riveted ring, with a spoked gold wheel."""
    cyl(f, (0, 0, -0.1), r * 1.12, d * 0.6, rim, axis='z', seg=32, bev=0.08)
    cyl(f, (0, 0, 0), r, d, c, axis='z', seg=32, bev=0.12)
    tor(f, (0, 0, d), r * 0.78, 0.09, rim, axis='z', seg=32, sseg=6)
    for i in range(12):
        a = 2 * math.pi * i / 12
        sph(f, (r * 0.9 * math.cos(a), r * 0.9 * math.sin(a), d), 0.13, "gold", seg=8)
    for sy in (-1, 1):
        blk(f, (r * 0.95, sy * r * 0.45 - 0.3, d * 0.5), (0.7, 0.6, d * 0.8), rim, r=0.08)
    g = B.pivot(f.sub((0, 0, d)), "Wheel", {"k": "spin", "axis": "z", "period": 8}) if spin else f.sub((0, 0, d))
    tor(g, (0, 0, 0.25), r * 0.42, 0.11, wheel, axis='z', seg=24, sseg=8)
    cyl(g, (0, 0, 0), r * 0.13, 0.5, wheel, axis='z', seg=16, bev=0.04)
    for i in range(3):
        box(g.sub((0, 0, 0.25), roll=60 * i), (0, 0, 0), (r * 1.0, 0.14, 0.14), wheel, r=0.04, seg=1)
    for i in range(6):
        a = 2 * math.pi * i / 6
        sph(g, (r * 0.5 * math.cos(a), r * 0.5 * math.sin(a), 0.25), 0.16, wheel, seg=8)


@part
def silo(B, f, r=2.0, h=8, c="white", dome_="lime2", bands="limeD", ladder=True):
    cyl(f, (0, 0, 0), r, h, c, seg=24, bev=0.12)
    for y in (h * 0.25, h * 0.5, h * 0.75):
        cyl(f, (0, y, 0), r + 0.06, 0.25, bands, seg=24, bev=0.04)
    dome(f, (0, h, 0), r + 0.08, dome_, h=r * 0.9, seg=24)
    sph(f, (0, h + r * 0.9, 0), 0.25, "gold", seg=8)
    if ladder:
        for sx in (-0.3, 0.3):
            blk(f, (sx, 0, r + 0.08), (0.08, h, 0.08), "iron", r=0.0)
        for i in range(int(h / 0.7)):
            blk(f, (0, 0.4 + i * 0.7, r + 0.08), (0.6, 0.06, 0.06), "iron", r=0.0)


@part
def crops(B, f, rows=3, L=6, gap=1.3, plant="coin", soil="woodD", leaf="greenL", fruit="lime2", n=None):
    """Rows of crops along x: soil ridges, leafy stalks and (plant coin) $SEND coin fruit."""
    n = n or max(2, int(L / 1.1))
    for j in range(rows):
        z = -(rows - 1) * gap / 2 + j * gap
        blk(f, (0, 0, z), (L, 0.3, 0.8), soil, r=0.12)
        for i in range(n):
            x = -L / 2 + L * (i + 0.5) / n
            cyl(f, (x, 0.25, z), 0.06, 0.9, leaf, seg=6, bev=0.0)
            sph(f, (x, 0.8, z), 0.3, leaf, sc=(1, 0.7, 1), seg=8)
            if plant == "coin":
                coin(B, f.sub((x, 1.25, z + 0.05)), r=0.3, c=fruit, glyph="S" if (i + j) % 2 == 0 else None)
            elif plant == "corn":
                cyl(f, (x + 0.15, 0.7, z), 0.14, 0.6, "gold", seg=8, bev=0.06)


@part
def windmill(B, f, h=8, r=1.8, blade=4.0, c="plaster", roofC=None, sail="white", spin=True):
    """A windmill: a tapered tower, a cap and four sails turning about +z."""
    cyl(f, (0, 0, 0), r, h, c, r2=r * 0.72, seg=16, bev=0.1)
    cyl(f, (0, h, 0), r * 0.85, r * 1.1, st(B, "roof", roofC), r2=0.0, seg=16, bev=0.05)
    hub = f.sub((0, h - 0.3, r * 0.8))
    g = B.pivot(hub, "Sails", {"k": "spin", "axis": "z", "period": 8}) if spin else hub
    cyl(g, (0, 0, -0.2), 0.35, 0.6, "woodD", axis='z', seg=12, bev=0.05)
    for i in range(4):
        gg = g.sub((0, 0, 0.3), roll=90 * i + 15)
        blk(gg, (0, 0.2, 0), (0.18, blade, 0.12), "woodD", r=0.02, seg=1)
        blk(gg, (0.42, 0.9, -0.02), (0.75, blade * 0.72, 0.07), sail, r=0.02, seg=1)


@part
def waterwheel(B, f, r=3.0, w=1.4, c="wood", rim="gold", hub="coin", n=10, spin=True, axis="x"):
    """A paddle wheel turning about x, its hub a $SEND coin."""
    g0 = f.sub((0, 0, 0), yaw=90 if axis == "x" else 0)
    g = B.pivot(g0, "Wheel", {"k": "spin", "axis": "z", "period": 8, "dir": -1}) if spin else g0
    for sz in (-1, 1):
        tor(g, (0, 0, sz * w / 2), r, 0.14, rim, axis='z', seg=28, sseg=6)
    for i in range(n):
        a = 360 * i / n
        gg = g.sub((0, 0, 0), roll=a)
        blk(gg, (0, r * 0.15, 0), (0.12, r * 0.85, 0.12), c, r=0.0)
        blk(gg, (0, r * 0.82, 0), (0.18, r * 0.36, w), c, r=0.03, seg=1)
    if hub == "coin":
        coin(B, g.sub((0, 0, 0)), r=r * 0.3, t=w * 0.9, both=True)
    else:
        cyl(g, (0, 0, -w / 2), r * 0.2, w, rim, axis='z', seg=16)


@part
def telescope(B, f, L=5, r=0.55, c="brass", mount="iron", tilt=35, yaw_=20):
    """A brass telescope on a fork mount, pointing up and out."""
    cyl(f, (0, 0, 0), 0.6, 0.4, mount, seg=12, bev=0.05)
    cyl(f, (0, 0.4, 0), 0.22, 1.2, mount, seg=10, bev=0.0)
    g = f.sub((0, 1.6, 0), yaw=yaw_, pitch=-tilt)
    cyl(g, (0, 0, -L * 0.35), r, L, c, axis='z', r2=r * 1.25, seg=16, bev=0.05)
    cyl(g, (0, 0, L * 0.65 - 0.1), r * 1.35, 0.35, mount, axis='z', seg=16, bev=0.05)
    sph(g, (0, 0, L * 0.65 + 0.2), r * 1.1, "glow:dia", sc=(1, 1, 0.3), seg=14)
    cyl(g, (0, 0, -L * 0.35 - 0.5), r * 0.5, 0.5, mount, axis='z', seg=10)
    for sx in (-1, 1):
        blk(f, (sx * (r + 0.25), 1.0, 0), (0.18, 0.9, 0.3), mount, r=0.03, seg=1)


@part
def scales(B, f, w=6, h=4.5, beam="brass", left="coins", right="eth", tip=True):
    """A brass balance: post, rocking beam, two hanging pans; $SEND coins one side, ETH gems the other."""
    cyl(f, (0, 0, 0), 0.9, 0.4, beam, seg=16, bev=0.08)
    cyl(f, (0, 0.4, 0), 0.22, h, beam, seg=12, bev=0.0)
    sph(f, (0, h + 0.5, 0), 0.38, beam, seg=12)
    g = B.pivot(f.sub((0, h + 0.3, 0)), "Beam", {"k": "rock", "axis": "z", "period": 4, "amp": 7}) if tip else f.sub((0, h + 0.3, 0))
    blk(g, (0, -0.15, 0), (w, 0.3, 0.3), beam, r=0.1)
    for sx, load in ((-1, left), (1, right)):
        x = sx * w / 2
        tube(g, [(x, 0, 0), (x - 0.6, -2.0, 0)], 0.05, "iron", seg=4)
        tube(g, [(x, 0, 0), (x + 0.6, -2.0, 0)], 0.05, "iron", seg=4)
        cyl(g, (x, -2.2, 0), 0.95, 0.25, beam, r2=1.15, seg=16, bev=0.06)
        if load == "coins":
            coins(B, g.sub((x, -1.95, 0)), n=3, r=0.5)
        elif load == "eth":
            ethgem(B, g.sub((x - 0.3, -1.3, 0)), r=0.35)
            ethgem(B, g.sub((x + 0.35, -1.4, 0.1)), r=0.3)
        elif load == "items":
            blk(g, (x, -1.95, 0), (0.8, 0.8, 0.8), "gold", r=0.12)


@part
def anvil(B, f, s=1.0, c="obsid", hallmark="lime2"):
    """A chunky anvil: waisted foot, flat face, horn to the right."""
    g = f.sub((0, 0, 0), s=s)
    blk(g, (0, 0, 0), (2.2, 0.5, 1.4), c, r=0.12)
    blk(g, (0, 0.5, 0), (1.3, 0.9, 0.9), c, r=0.1)
    blk(g, (-0.2, 1.4, 0), (2.6, 0.7, 1.2), c, r=0.12)
    cyl(g, (1.1, 1.75, 0), 0.34, 1.3, c, axis='x', r2=0.05, seg=12, bev=0.0)
    if hallmark:
        ext(g, (-0.3, 1.75, 0.62), [(u * 0.55, v * 0.55) for u, v in S_glyph(6)], 0.06, "neon:" + hallmark if not hallmark.startswith("neon") else hallmark, 'front')


@part
def hammer(B, f, L=3.2, head="iron", handle="wood", swing=False):
    g = B.pivot(f, "Hammer", {"k": "swing", "axis": "z", "period": 2, "amp": 14}) if swing else f
    cyl(g, (0, -L, 0), 0.13, L, handle, seg=8, bev=0.03)
    blk(g, (0, -L - 0.35, 0), (1.3, 0.7, 0.7), head, r=0.1)


@part
def gantry(B, f, h=14, w=2.6, c="orange", beacon="neon:red"):
    """A lattice launch tower: four legs, cross braces, platforms and a beacon on top."""
    for sx in (-1, 1):
        for sz in (-1, 1):
            blk(f, (sx * w / 2, 0, sz * w / 2), (0.3, h, 0.3), c, r=0.04, seg=1)
    n = int(h / 2.2)
    for i in range(n):
        y = 1.2 + i * h / n
        for sz in (-1, 1):
            blk(f, (0, y, sz * w / 2), (w, 0.18, 0.18), c, r=0.0)
            box(f.sub((0, y + h / n / 2, sz * w / 2), roll=math.degrees(math.atan2(h / n, w))), (0, 0, 0), (math.hypot(w, h / n), 0.12, 0.12), c, r=0.0)
        for sx in (-1, 1):
            blk(f, (sx * w / 2, y, 0), (0.18, 0.18, w), c, r=0.0)
    blk(f, (0, h, 0), (w + 0.8, 0.3, w + 0.8), "iron", r=0.06, seg=1)
    sph(f, (0, h + 0.6, 0), 0.4, beacon, seg=12)
    for i in range(2):
        blk(f, (w / 2 + 0.8, h * (0.45 + 0.25 * i), 0), (1.6, 0.2, 0.5), "iron", r=0.03, seg=1)


@part
def ringwall(B, f, R=7, h=4.5, t=1.2, c="warm", trim="stone", gap=30, arches=16, tiers=0, crowd=False):
    """A colosseum ring: an arcaded wall round the yard, open at the front for the gate."""
    n = arches
    step = 360 / n
    for i in range(n):
        a = -180 + step * (i + 0.5)
        if abs(a) < gap / 2 + step / 2 and gap > 0:
            continue
        ar = math.radians(a)
        g = f.sub((R * math.sin(ar), 0, R * math.cos(ar)), yaw=a)
        seg_w = 2 * math.pi * R / n * 1.02
        blk(g, (0, 0, 0), (seg_w, h, t), c, r=0.1, seg=1)
        ext(g, (0, 0, t / 2 + 0.01), [(-0.6, 0.0), (0.6, 0.0), (0.6, h * 0.5)] + [(0.6 * math.cos(math.pi * k / 6), h * 0.5 + 0.6 * math.sin(math.pi * k / 6)) for k in range(1, 6)] + [(-0.6, h * 0.5)],
            0.06, "ink", 'front')
        blk(g, (0, h, 0), (seg_w * 1.02, 0.4, t + 0.3), trim, r=0.06, seg=1)
        if crowd and i % 2 == 0:
            for j in range(3):
                sph(g, (-seg_w * 0.3 + j * seg_w * 0.3, h + 0.65, -0.2), 0.32, ("pink", "cyan", "gold", "lime2", "orange")[(i + j) % 5], seg=8)


@part
def banner(B, f, h=5, w=1.4, L=2.4, c="roofR", glyph=None, gc="gold", pole="woodD", tip="gold", sway=False):
    """A pole with a hanging banner facing +z, a glyph shape on it."""
    cyl(f, (0, 0, 0), 0.1, h, pole, seg=8, bev=0.0)
    sph(f, (0, h + 0.1, 0), 0.2, tip, seg=8)
    blk(f, (0, h - 0.25, 0), (w + 0.4, 0.14, 0.14), pole, r=0.03, seg=1)
    g = B.pivot(f.sub((0, h - 0.25, 0)), "Banner", {"k": "swing", "axis": "x", "period": 4, "amp": 6}) if sway else f.sub((0, h - 0.25, 0))
    ext(g, (0, 0, 0.12), [(-w / 2, 0), (w / 2, 0), (w / 2, -L), (0, -L + 0.45), (-w / 2, -L)], 0.1, c, 'front')
    if glyph:
        PARTS["glyph"](B, g.sub((0, -L * 0.42, 0.2)), kind=glyph, s=w * 0.62, c=gc, depth=0.06)


@part
def flag(B, f, h=5, w=2.0, fh=1.2, c="lime2", glyph=None, gc="limeDark", pole="iron", wave=False):
    cyl(f, (0, 0, 0), 0.09, h, pole, seg=8, bev=0.0)
    sph(f, (0, h + 0.1, 0), 0.18, "gold", seg=8)
    g = B.pivot(f.sub((0, h - fh / 2 - 0.1, 0)), "Flag", {"k": "swing", "axis": "y", "period": 2, "amp": 10}) if wave else f.sub((0, h - fh / 2 - 0.1, 0))
    ext(g, (0, 0, 0), [(0, -fh / 2), (w, -fh / 2 + 0.1), (w * 0.85, 0), (w, fh / 2 - 0.1), (0, fh / 2)], 0.08, c, 'front')
    if glyph:
        PARTS["glyph"](B, g.sub((w * 0.45, 0, 0.06)), kind=glyph, s=fh * 0.6, c=gc, depth=0.05)


@part
def chest(B, f, w=2.4, c="wood", band="gold", lid=25, hoard=True, lock=True):
    """A treasure chest, its lid ajar over a hoard of coins."""
    d, h = w * 0.62, w * 0.45
    blk(f, (0, 0, 0), (w, h, d), c, r=0.1)
    for x in (-w * 0.35, w * 0.35):
        blk(f, (x, -0.02, 0), (0.22, h + 0.04, d + 0.06), band, r=0.03, seg=1)
    if lock:
        blk(f, (0, h * 0.5, d / 2 + 0.03), (0.4, 0.5, 0.12), band, r=0.05, seg=1)
    if hoard:
        dome(f, (0, h - 0.1, 0), w * 0.42, "gold", h=0.45, seg=14)
        coin(B, f.sub((-0.2, h + 0.35, 0.05), pitch=-40), r=0.3, glyph="S")
        ethgem(B, f.sub((0.45, h + 0.45, 0)), r=0.2)
    g = f.sub((0, h, -d / 2), pitch=-lid)
    ext(g, (0, 0, d / 2), [(-d / 2, 0), (d / 2, 0)] + [(d / 2 * math.cos(math.pi * k / 8), d * 0.45 * math.sin(math.pi * k / 8)) for k in range(1, 8)],
        w, c, 'side', bev=0.04)
    for x in (-w * 0.35, w * 0.35):
        ext(g, (x, 0, d / 2), [(-d / 2 - 0.03, 0), (d / 2 + 0.03, 0)] + [((d / 2 + 0.03) * math.cos(math.pi * k / 8), (d * 0.45 + 0.03) * math.sin(math.pi * k / 8)) for k in range(1, 8)],
            0.24, band, 'side')


@part
def cauldron(B, f, r=1.2, c="iron", brew="neon:lime2", bubbles=True):
    lathe(f, (0, 0.3, 0), [(r * 0.5, 0), (r * 0.95, r * 0.4), (r, r * 0.8), (r * 0.85, r * 1.2), (r * 0.92, r * 1.28), (r * 0.75, r * 1.28), (r * 0.7, r * 1.1), (0, r * 1.1)], c, seg=20)
    cyl(f, (0, 0.3 + r * 1.08, 0), r * 0.74, 0.1, brew, seg=20, bev=0.0)
    for i in range(3):
        a = 2 * math.pi * i / 3
        blk(f, (r * 0.6 * math.cos(a), 0, r * 0.6 * math.sin(a)), (0.2, 0.5, 0.2), c, r=0.04, seg=1)
    if bubbles:
        for i, (x, y, s) in enumerate(((0.2, 0.3, 0.22), (-0.3, 0.55, 0.16), (0.1, 0.85, 0.12))):
            sph(f, (x * r, 0.3 + r * 1.1 + y, 0.1 * i), s, brew, seg=8)


@part
def chart(B, f, w=4, h=3, kind="bars", frame="ink", screen="night", line="neon:lime2", posts=0.0, n=6, up=True):
    """A chart screen facing +z: bars, a line, candles or a crash curve, drawn as shapes."""
    y0 = posts
    if posts > 0:
        for sx in (-1, 1):
            blk(f, (sx * w * 0.35, 0, -0.1), (0.25, posts + 0.2, 0.25), "iron", r=0.03, seg=1)
    blk(f, (0, y0, 0), (w + 0.4, h + 0.4, 0.4), frame, r=0.12)
    blk(f, (0, y0 + 0.2, 0.12), (w, h, 0.2), screen, r=0.04, seg=1)
    z = 0.24
    g = f.sub((0, y0 + 0.2, z))
    if kind == "bars":
        for i in range(n):
            bh = h * (0.25 + 0.65 * ((i + 1) / n if up else (0.5 + 0.5 * math.sin(i * 1.7))))
            x = -w / 2 + w * (i + 0.5) / n
            blk(g, (x, 0.2, 0.06), (w / n * 0.62, bh - 0.3, 0.12), line if i % 2 == 0 else "neon:gold", r=0.02, seg=1)
    elif kind in ("line", "curve"):
        pts = []
        for i in range(n * 2 + 1):
            t = i / (n * 2)
            yy = (0.15 + 0.7 * (t ** 2.2)) if kind == "curve" else (0.3 + 0.45 * t + 0.12 * math.sin(t * 13))
            pts.append((-w / 2 + 0.3 + (w - 0.6) * t, yy * h, 0.08))
        tube(g, pts, 0.08, line, seg=6)
        if kind == "curve":
            PARTS["rocket"](B, g.sub((pts[-1][0], pts[-1][1] - 0.25, 0.3), roll=-35), h=0.9, flame=True, window_=False)
    elif kind == "candles":
        for i in range(n):
            x = -w / 2 + w * (i + 0.5) / n
            base = h * (0.15 + 0.6 * i / n)
            ch = h * 0.18 + 0.1 * (i % 2)
            green = i % 3 != 1
            blk(g, (x, base - 0.3, 0.05), (0.05, ch + 0.6, 0.06), "white", r=0.0)
            blk(g, (x, base, 0.08), (w / n * 0.5, ch, 0.12), "neon:lime2" if green else "neon:red", r=0.02, seg=1)
    elif kind == "steps":
        for i in range(n):
            x = -w / 2 + w * (i + 0.5) / n
            bh = h * (0.85 - 0.7 * i / n)
            blk(g, (x, 0.15, 0.06), (w / n * 0.8, bh, 0.12), "neon:gold" if i else "neon:lime2", r=0.02, seg=1)


@part
def ballot(B, f, s=1.0, c="white", lid="ink", paper="paper", tick="lime2"):
    """A ballot box with a ticked paper going into its slot."""
    g = f.sub((0, 0, 0), s=s)
    blk(g, (0, 0, 0), (1.6, 1.3, 1.2), c, r=0.1)
    blk(g, (0, 1.3, 0), (1.75, 0.2, 1.35), lid, r=0.05, seg=1)
    blk(g, (0, 0.55, 0.61), (0.9, 0.12, 0.04), lid, r=0.0)
    gp = g.sub((0, 1.5, 0), roll=-8)
    blk(gp, (0, 0, 0), (0.75, 0.95, 0.05), paper, r=0.02, seg=1)
    ext(gp, (0, 0.55, 0.05), [(u * 0.5, v * 0.5) for u, v in tick_pts()], 0.04, tick, 'front')


@part
def fountain(B, f, r=3.0, tiers=2, c="stoneL", water="glow:water", statue=None):
    cyl(f, (0, 0, 0), r, 0.8, c, seg=28, bev=0.12)
    # (the basin is solid: its water lies 5 cm over its top, or the stone hides it; the owner, 2026-12-13: "make the fountain glow")
    cyl(f, (0, 0.73, 0), r - 0.35, 0.12, water, seg=28, bev=0.0)
    y = 0.8
    rr = r * 0.45
    for i in range(tiers):
        cyl(f, (0, y - 0.1, 0), 0.35, 1.3, c, seg=12, bev=0.04)
        y += 1.2
        lathe(f, (0, y, 0), [(0.3, 0), (rr, 0.35), (rr, 0.55), (rr - 0.2, 0.55), (0, 0.3)], c, seg=20)
        cyl(f, (0, y + 0.43, 0), rr - 0.22, 0.08, water, seg=20, bev=0.0)
        y += 0.5
        rr *= 0.6
    # the water falling from bowl to bowl and into the basin: thin glowing streams along a thrown arc (under 0.3 m wide, so
    # the bake keeps them at their full glow: js/meta/bake.js BROAD)
    if tiers == 2:
        for n, r0, y0, r1, y1, w, turn in ((6, r * 0.218, 4.34, r * 0.309, 2.63, 0.035, 0.2), (10, r * 0.376, 2.64, r * 0.662, 0.85, 0.045, 0.0)):
            for k in range(n):
                a = k / n * 2 * math.pi + turn
                pts = [(math.cos(a) * (r0 + (r1 - r0) * t), y0 + 0.504 * t * (1 - t) + (y1 - y0) * t * t, math.sin(a) * (r0 + (r1 - r0) * t)) for t in (i / 7 for i in range(8))]
                tube(f, pts, w, water, seg=4)
    if statue == "S":
        PARTS["glyph"](B, f.sub((0, y + 0.8, 0)), kind="S", s=1.3, c="lime2", depth=0.35)
    elif statue == "coin":
        coin(B, f.sub((0, y + 0.7, 0)), r=0.6)
    else:
        sph(f, (0, y + 0.25, 0), 0.3, water, seg=10)


@part
def tank(B, f, r=2.2, h=3.2, legs=4.5, c="steel", band="steelD", roofC=None):
    """A water tower: a banded tank on four legs with a cone roof."""
    for i in range(4):
        a = math.pi / 4 + i * math.pi / 2
        blk(f, (r * 0.7 * math.cos(a), 0, r * 0.7 * math.sin(a)), (0.3, legs, 0.3), "woodD", r=0.03, seg=1)
    blk(f, (0, legs * 0.45, 0), (r * 1.4, 0.15, 0.15), "woodD", r=0.0)
    blk(f, (0, legs * 0.45, 0), (0.15, 0.15, r * 1.4), "woodD", r=0.0)
    cyl(f, (0, legs, 0), r, h, c, seg=24, bev=0.1)
    for y in (0.3, h * 0.5, h - 0.4):
        cyl(f, (0, legs + y, 0), r + 0.05, 0.16, band, seg=24, bev=0.0)
    cyl(f, (0, legs + h, 0), r + 0.25, r * 0.6, st(B, "roof", roofC), r2=0.0, seg=24, bev=0.05)


@part
def gear(B, f, r=1.2, t=0.35, teeth=10, c="brass", spin=False, period=8, dir=1, axis="z"):
    g = B.pivot(f, "Gear", {"k": "spin", "axis": axis, "period": period, "dir": dir}) if spin else f
    ax = {"z": 'z', "x": 'x', "y": 'y'}[axis]
    cyl(g, (0, 0, -t / 2) if axis == "z" else (-t / 2, 0, 0) if axis == "x" else (0, -t / 2, 0), r, t, c, axis=ax, seg=24, bev=0.04)
    for i in range(teeth):
        a = 360 * i / teeth
        if axis == "z":
            box(g.sub((0, 0, 0), roll=a), (0, r + 0.12, 0), (0.32, 0.4, t), c, r=0.04, seg=1)
        elif axis == "x":
            box(g.sub((0, 0, 0), pitch=a), (0, r + 0.12, 0), (t, 0.4, 0.32), c, r=0.04, seg=1)
        else:
            box(g.sub((0, 0, 0), yaw=a), (0, 0, r + 0.12), (0.32, t, 0.4), c, r=0.04, seg=1)
    cyl(g, (0, 0, -t / 2 - 0.05) if axis == "z" else (-t / 2 - 0.05, 0, 0) if axis == "x" else (0, -t / 2 - 0.05, 0), r * 0.3, t + 0.1, "iron", axis=ax, seg=12, bev=0.03)


@part
def megaphone(B, f, L=3, r=1.2, c="lime2", inner="ink", handle="iron"):
    """A megaphone pointing +z (aim it with yaw/pitch)."""
    cyl(f, (0, 0, -L * 0.5), r * 0.25, L, c, axis='z', r2=r, seg=20, bev=0.04)
    cyl(f, (0, 0, L * 0.5 - 0.02), r * 0.92, 0.06, inner, axis='z', seg=20, bev=0.0)
    tor(f, (0, 0, L * 0.5), r, 0.1, "white", axis='z', seg=20, sseg=6)
    cyl(f, (0, 0, -L * 0.5 - 0.3), r * 0.3, 0.35, handle, axis='z', seg=12, bev=0.04)


@part
def hourglass(B, f, h=4, r=1.4, frame="woodD", glass="glass:dia", top="lime2", bottom="gold"):
    for y in (0, h - 0.4):
        cyl(f, (0, y, 0), r + 0.3, 0.4, frame, seg=16, bev=0.08)
    for i in range(3):
        a = 2 * math.pi * i / 3
        cyl(f, ((r + 0.1) * math.cos(a), 0.3, (r + 0.1) * math.sin(a)), 0.13, h - 0.6, frame, seg=8, bev=0.0)
    lathe(f, (0, 0.4, 0), [(r, 0), (r, (h - 0.8) * 0.2), (0.18, (h - 0.8) * 0.5), (r, (h - 0.8) * 0.8), (r, h - 0.8)], glass, seg=18)
    hb = h - 0.8
    lathe(f, (0, 0.4, 0), [(r * 0.85, 0), (r * 0.85, hb * 0.12), (r * 0.3, hb * 0.32), (0, hb * 0.35)], bottom, seg=16)
    lathe(f, (0, 0.4, 0), [(0.12, hb * 0.55), (r * 0.62, hb * 0.66), (r * 0.8, hb * 0.74), (0, hb * 0.74)], top, seg=16)
    cyl(f, (0, 0.4 + hb * 0.3, 0), 0.05, hb * 0.25, top, seg=6, bev=0.0)


@part
def padlock(B, f, s=1.0, c="gold", shackle="steel", keyhole="ink", r=0.3):
    """A padlock facing +z: a rounded body (corners r round, before s) under a steel shackle."""
    g = f.sub((0, 0, 0), s=s)
    blk(g, (0, 0, 0), (2.0, 1.7, 1.0), c, r=r)
    tor(g, (0, 1.7, 0), 0.68, 0.17, shackle, axis='z', arc=180, seg=18, sseg=8)
    for sx in (-1, 1):
        cyl(g, (sx * 0.68, 1.4, 0), 0.17, 0.35, shackle, seg=10, bev=0.0)
    cyl(g, (0, 0.95, 0.5), 0.2, 0.06, keyhole, axis='z', seg=12, bev=0.0)
    blk(g, (0, 0.45, 0.5), (0.16, 0.45, 0.06), keyhole, r=0.0)


@part
def chain(B, f, pts=((0, 0, 0), (3, 0, 0)), r=0.22, c="steel", t=0.07):
    """A chain of links along a polyline."""
    for (x0, y0, z0), (x1, y1, z1) in zip(pts, pts[1:]):
        L = math.dist((x0, y0, z0), (x1, y1, z1))
        n = max(1, int(L / (r * 1.5)))
        yaw = math.degrees(math.atan2(x1 - x0, z1 - z0)) - 90
        pitch = math.degrees(math.atan2(y1 - y0, math.hypot(x1 - x0, z1 - z0)))
        for i in range(n):
            t0 = (i + 0.5) / n
            p = (x0 + (x1 - x0) * t0, y0 + (y1 - y0) * t0, z0 + (z1 - z0) * t0)
            g = f.sub(p, yaw=yaw, roll=pitch)
            tor(g, (0, 0, 0), r * 0.55, t, c, axis='y' if i % 2 else 'z', seg=10, sseg=4)


@part
def clock(B, f, r=1.6, face="cream", rim="gold", hands="ink", tick=True):
    """A clock face on a wall (+z): a gold rim, hour marks and two hands (the minute hand ticks)."""
    cyl(f, (0, 0, 0), r + 0.2, 0.3, rim, axis='z', seg=28, bev=0.08)
    cyl(f, (0, 0, 0.2), r, 0.15, face, axis='z', seg=28, bev=0.0)
    for i in range(12):
        a = 2 * math.pi * i / 12
        blk(f, ((r - 0.25) * math.sin(a), (r - 0.25) * math.cos(a) - 0.1, 0.36), (0.12, 0.2 if i % 3 else 0.32, 0.06), hands, r=0.0)
    blk(f.sub((0, 0, 0.42), roll=-60), (0, 0, 0), (0.16, r * 0.5, 0.06), hands, r=0.02, seg=1)
    g = B.pivot(f.sub((0, 0, 0.48)), "Hand", {"k": "spin", "axis": "z", "period": 8, "dir": -1}) if tick else f.sub((0, 0, 0.48))
    blk(g, (0, 0, 0), (0.1, r * 0.8, 0.05), "redD" if hands == "ink" else hands, r=0.0)
    cyl(f, (0, 0, 0.4), 0.14, 0.15, rim, axis='z', seg=10, bev=0.0)


@part
def bell(B, f, r=1.0, c="gold", swing=True, yoke="woodD"):
    blk(f, (0, 0.1, 0), (r * 2.6, 0.3, 0.4), yoke, r=0.05, seg=1)
    g = B.pivot(f, "Bell", {"k": "swing", "axis": "x", "period": 4, "amp": 10}) if swing else f
    lathe(g, (0, -r * 1.5, 0), [(r, 0), (r * 0.95, 0.15), (r * 0.62, r * 0.6), (r * 0.55, r * 1.2), (r * 0.3, r * 1.45), (0, r * 1.5)], c, seg=20)
    sph(g, (0, -r * 1.55, 0), r * 0.22, c, seg=10)


@part
def book(B, f, w=8, d=5.5, h=1.0, cover="lime2", page="paper", turn=True):
    """An open book as a roof: two curved page blocks over a lime cover, one page mid-turn."""
    for sx in (-1, 1):
        g = f.sub((sx * 0.1, 0, 0), roll=-sx * 8)
        blk(g, (sx * w / 4, 0, 0), (w / 2, 0.28, d + 0.4), cover, r=0.1)
        ext(g, (sx * w / 4, 0.25, 0), [(-w / 4 + 0.1, 0), (w / 4 - 0.1, 0), (w / 4 - 0.1, h * 0.55)] + [(w / 4 * math.cos(math.pi * k / 8), h * 0.55 + h * 0.5 * math.sin(math.pi * k / 8)) for k in range(1, 8)] + [(-w / 4 + 0.1, h * 0.55)],
            d, page, 'front')
    cyl(f, (0, -0.1, -d / 2 - 0.2), 0.35, d + 0.4, cover, axis='z', seg=12, bev=0.05)
    if turn:
        g = B.pivot(f.sub((0, h + 0.2, 0)), "Page", {"k": "rock", "axis": "z", "period": 4, "amp": 18}) if turn == "anim" else f.sub((0, h + 0.2, 0))
        blk(g.sub((0, 0, 0), roll=70), (w * 0.22, -0.04, 0), (w * 0.44, 0.08, d * 0.92), page, r=0.03, seg=1)


@part
def eye(B, f, r=2.0, iris="lime2", lid="obsid", blink=False):
    """A giant toy eye facing +z: a white ball, iris, pupil and shine, with a lid brow."""
    sph(f, (0, 0, 0), r, "eyeWhite", sc=(1, 1, 0.8), seg=24)
    sph(f, (0, 0, r * 0.62), r * 0.5, iris, sc=(1, 1, 0.42), seg=18)
    sph(f, (0, 0, r * 0.72), r * 0.28, "pupil", sc=(1, 1, 0.4), seg=14)
    sph(f, (-r * 0.16, r * 0.18, r * 0.8), r * 0.1, "neon:white", sc=(1, 1, 0.5), seg=8)
    tor(f, (0, 0, 0), r * 1.02, r * 0.14, lid, axis='z', seg=24, sseg=8)


@part
def beam(B, f, L=8, r0=0.4, r1=1.8, c="glass:limeL", sweep=True):
    """A searchlight beam along +z (a faint transparent cone)."""
    g = B.pivot(f, "Beam", {"k": "rock", "axis": "y", "period": 8, "amp": 25}) if sweep else f
    cyl(g, (0, 0, 0), r0, L, c, axis='z', r2=r1, seg=16, bev=0.0, cap=False, shade='smooth')
    return g


@part
def siren(B, f, r=0.6, c="neon:red", base="iron"):
    cyl(f, (0, 0, 0), r * 1.1, 0.25, base, seg=12, bev=0.04)
    dome(f, (0, 0.25, 0), r, c, h=r * 1.2, seg=14)


@part
def levers(B, f, n=4, w=3.0, c="iron", knob=("red", "lime2")):
    """A console of pause levers."""
    blk(f, (0, 0, 0), (w, 1.1, 1.0), c, r=0.1)
    blk(f.sub((0, 1.1, 0), pitch=20), (0, 0, 0), (w, 0.2, 1.0), "ink", r=0.04, seg=1)
    for i in range(n):
        x = -w / 2 + w * (i + 0.5) / n
        a = 25 if i % 2 else -25
        g = f.sub((x, 1.25, 0), pitch=a)
        cyl(g, (0, 0, 0), 0.06, 0.9, "steel", seg=6, bev=0.0)
        sph(g, (0, 0.95, 0), 0.17, knob[i % 2], seg=8)


@part
def portal(B, f, w=3.2, h=4.6, ring="gold", film="neon:violet", spin=False):
    """A tall glowing portal (the hero mint): an arched gold frame round a glowing film."""
    pts = [(-w / 2, 0), (w / 2, 0)] + [((w / 2) * math.cos(math.pi * k / 12), h - w / 2 + (w / 2) * math.sin(math.pi * k / 12)) for k in range(13)]
    ext(f, (0, 0, 0), pts, 0.2, film, 'front')
    for sx in (-1, 1):
        blk(f, (sx * (w / 2 + 0.2), 0, 0), (0.4, h - w / 2, 0.5), ring, r=0.08)
    tor(f, (0, h - w / 2, 0), w / 2 + 0.2, 0.22, ring, axis='z', arc=180, seg=24, sseg=8)


@part
def star4(B, f, r=1.0, c="gold", depth=0.4, hover=False):
    """The four-point mint star."""
    g = B.pivot(f, "Star", {"k": "hover", "amp": 0.3}) if hover else f
    ext(g, (0, 0, 0), [(u * r * 2, v * r * 2) for u, v in star_pts(4, 0.5, 0.15, 90)], depth, c, 'front', bev=0.04)


@part
def star(B, f, r=1.0, c="gold", depth=0.4, n=5):
    ext(f, (0, 0, 0), [(u * r * 2, v * r * 2) for u, v in star_pts(n, 0.5, 0.22)], depth, c, 'front', bev=0.04)


@part
def dummy(B, f, h=2.6, c="warm", target="red"):
    """A training dummy: a post, a sack body with a target, arms."""
    cyl(f, (0, 0, 0), 0.12, h * 0.5, "woodD", seg=8, bev=0.0)
    lathe(f, (0, h * 0.35, 0), [(0.3, 0), (0.6, 0.3), (0.62, h * 0.35), (0.4, h * 0.45), (0, h * 0.47)], c, seg=14)
    sph(f, (0, h * 0.92, 0), 0.38, c, seg=12)
    blk(f, (0, h * 0.62, 0), (2.0, 0.22, 0.22), "woodD", r=0.03, seg=1)
    for i, (rr, col) in enumerate(((0.5, "white"), (0.35, target), (0.18, "white"))):
        cyl(f, (0, h * 0.55, 0.55 + i * 0.03), rr, 0.05, col, axis='z', seg=16, bev=0.0)


@part
def tent(B, f, r=3, h=4, c1="roofR", c2="white", n=10, door_=True):
    """A striped round tent."""
    lathe(f, (0, 0, 0), [(r, 0), (r, h * 0.35), (0.15, h), (0, h)], c1, seg=n * 2)
    # stripes: thin skins just outside the cone on every other panel
    for i in range(0, n, 2):
        a0 = 2 * math.pi * i / n; a1 = 2 * math.pi * (i + 1) / n
        P = [(r + 0.04, 0), (r + 0.04, h * 0.35), (0.19, h)]
        pts = []
        for rr, y in P:
            pts.append((rr * math.sin(a0), y, rr * math.cos(a0)))
        for rr, y in reversed(P):
            pts.append((rr * math.sin(a1), y, rr * math.cos(a1)))
        _panel(B, f, pts, c2)
    sph(f, (0, h + 0.15, 0), 0.25, "gold", seg=8)
    cyl(f, (0, h, 0), 0.06, 1.2, "woodD", seg=6, bev=0.0)


def _panel(B, f, pts, c):
    """A thin closed panel from a 3D outline (fan from the first point), 0.06 thick outward."""
    import bmesh
    from toy import g2b, _obj
    from mathutils import Matrix
    bm = bmesh.new()
    P = [g2b(p) for p in pts]
    cx = sum((p for p in P), P[0] * 0) / len(P)
    out = [bm.verts.new(p) for p in P]
    inn = [bm.verts.new(p + (cx - p).normalized() * 0.0 + (p - cx).normalized() * -0.06) for p in P]
    bm.faces.new(out)
    bm.faces.new(list(reversed(inn)))
    for i in range(len(P)):
        j = (i + 1) % len(P)
        bm.faces.new((out[j], out[i], inn[i], inn[j]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return _obj(f, bm, c, Matrix(), 'flat')


@part
def campfire(B, f, r=0.8):
    for i in range(4):
        box(f.sub((0, 0.15, 0), yaw=45 * i), (0, 0, 0), (r * 2, 0.22, 0.22), "woodD", r=0.06, seg=1)
    cyl(f, (0, 0.2, 0), r * 0.55, r * 1.3, "neon:orange", r2=0.0, seg=10, bev=0.0)
    cyl(f, (0, 0.2, 0), r * 0.3, r * 0.8, "neon:goldL", r2=0.0, seg=8, bev=0.0)
    for i in range(7):
        a = 2 * math.pi * i / 7
        sph(f, (r * 1.1 * math.cos(a), 0.15, r * 1.1 * math.sin(a)), 0.22, "stone", seg=6)


@part
def heart(B, f, s=1.0, c="neon:pink", depth=0.4, hover=False):
    g = B.pivot(f, "Heart", {"k": "bob", "amp": 0.25, "period": 2}) if hover else f
    ext(g, (0, 0, 0), [(u * s, v * s) for u, v in heart_pts()], depth, c, 'front', bev=0.04)


@part
def orb(B, f, r=0.6, c="neon:cyan", hover=True, ring="gold"):
    g = B.pivot(f, "Orb", {"k": "bob", "amp": 0.25, "period": 4}) if hover else f
    sph(g, (0, 0, 0), r, c, seg=16)
    if ring:
        tor(g, (0, 0, 0), r * 1.35, 0.06, ring, axis='x', seg=20, sseg=4)


@part
def sword(B, f, L=2.0, blade="steel", hilt="gold"):
    """A sword standing point down (its pommel at the top)."""
    ext(f, (0, 0, 0), [(0, 0), (0.14, 0.3), (0.14, L * 0.7), (-0.14, L * 0.7), (-0.14, 0.3)], 0.08, blade, 'front')
    blk(f, (0, L * 0.7, 0), (0.75, 0.14, 0.18), hilt, r=0.04, seg=1)
    cyl(f, (0, L * 0.7 + 0.14, 0), 0.08, L * 0.22, "woodD", seg=8, bev=0.0)
    sph(f, (0, L * 0.95, 0), 0.13, hilt, seg=8)


@part
def rack(B, f, w=2.6, h=2.2, c="wood"):
    for sx in (-1, 1):
        blk(f, (sx * w / 2, 0, 0), (0.2, h, 0.3), c, r=0.04, seg=1)
    blk(f, (0, h * 0.85, 0), (w + 0.3, 0.18, 0.3), c, r=0.03, seg=1)
    blk(f, (0, 0.3, 0), (w + 0.3, 0.18, 0.4), c, r=0.03, seg=1)
    for i, x in enumerate((-0.8, 0, 0.8)):
        sword(B, f.sub((x * w / 2.6, 0.4, 0.05), roll=4 * (i - 1)), L=h * 0.85)


@part
def helmet(B, f, r=2.5, c="steel", plume="roofR", visor="ink", sway=False):
    """A knight's helmet as a dome: steel bowl, visor slit, crest and a plume."""
    dome(f, (0, 0, 0), r, c, h=r * 1.05, seg=24)
    cyl(f, (0, -0.05, 0), r + 0.12, 0.45, "gold", seg=24, bev=0.08)
    blk(f, (0, r * 0.45, r * 0.75), (r * 1.1, 0.3, 0.6), visor, r=0.08, seg=1)
    blk(f, (0, r * 0.15, r * 0.82), (0.3, r * 0.6, 0.5), "gold", r=0.08, seg=1)
    g = B.pivot(f.sub((0, r * 1.0, 0)), "Plume", {"k": "rock", "axis": "z", "period": 4, "amp": 5}) if sway else f.sub((0, r * 1.0, 0))
    blk(g, (0, -0.1, 0), (0.3, 0.5, r * 1.2), "gold", r=0.1, seg=1)
    for i in range(7):
        a = math.radians(-70 + 140 * i / 6)
        sph(g, (0, 0.35 + r * 0.42 * math.cos(a), -r * 0.55 * math.sin(a) - r * 0.08), r * (0.2 + 0.03 * (3 - abs(i - 3))), plume, sc=(0.8, 1, 1), seg=12)


@part
def bottle(B, f, h=4.0, r=1.4, glass="glass:dia", liquid="neon:magenta", cork="woodL", tag=True):
    """A potion bottle: round flask, long neck, cork, glowing brew inside; a price tag on its neck."""
    prof = [(r * 0.7, 0), (r, h * 0.12), (r, h * 0.4), (r * 0.55, h * 0.58), (r * 0.32, h * 0.66), (r * 0.32, h * 0.86), (r * 0.42, h * 0.9), (r * 0.36, h * 0.92), (0, h * 0.92)]
    lathe(f, (0, 0, 0), prof, glass, seg=20)
    lathe(f, (0, 0.05, 0), [(r * 0.62, 0), (r * 0.9, h * 0.12), (r * 0.9, h * 0.36), (0, h * 0.36)], liquid, seg=18)
    cyl(f, (0, h * 0.9, 0), r * 0.3, h * 0.12, cork, seg=12, bev=0.04)
    if tag:
        tube(f, [(r * 0.32, h * 0.8, 0), (r * 0.6, h * 0.7, r * 0.3)], 0.03, "white", seg=4)
        PARTS["tag"](B, f.sub((r * 0.85, h * 0.6, r * 0.45), roll=-20), s=0.8)


@part
def tag(B, f, s=1.0, c="gold", hole="ink"):
    """A price tag (the market glyph as a shape)."""
    pts = [(-0.78, -0.2), (-0.2, -0.78), (0.62, -0.78), (0.78, -0.62), (0.78, 0.2), (0.2, 0.78), (0, 0.82), (-0.78, 0)]
    ext(f, (0, 0, 0), [(u * s, -v * s) for u, v in pts], 0.12 * s, c, 'front', bev=0.02)
    cyl(f, (0.26 * s, 0.38 * s, -0.08 * s), 0.13 * s, 0.16 * s, hole, axis='z', seg=10, bev=0.0)


@part
def balloon(B, f, r=2.4, c="lime2", basket="woodL", bob=True, glyph="S", sendy_=False):
    g = B.pivot(f, "Balloon", {"k": "bob", "amp": 0.35, "period": 4}) if bob else f
    lathe(g, (0, 2.6, 0), [(0.5, 0), (r * 0.7, r * 0.5), (r, r * 1.2), (r * 0.9, r * 1.7), (r * 0.5, r * 2.0), (0, r * 2.08)], c, seg=24)
    for i in range(4):
        a = math.pi / 4 + i * math.pi / 2
        tube(g, [(0.55 * math.cos(a), 1.2, 0.55 * math.sin(a)), (0.45 * math.cos(a), 2.65, 0.45 * math.sin(a))], 0.04, "woodD", seg=4)
    blk(g, (0, 0, 0), (1.3, 1.2, 1.3), basket, r=0.15)
    if glyph:
        ext(g, (0, 2.6 + r * 1.15, r * 0.99), [(u * r * 1.2, v * r * 1.2) for u, v in S_glyph(8)], 0.12, "limeDark", 'front')
    if sendy_:
        sendy(B, g.sub((0, 0.6, 0)), h=1.4)


@part
def parachute(B, f, r=1.4, c="lime2", load="crate", drift=True, period=4, phase=0.0):
    g = B.pivot(f, "Chute", {"k": "bob", "amp": 0.4, "period": period, "phase": phase}) if drift else f
    dome(g, (0, 2.2, 0), r, c, h=r * 0.7, seg=16)
    for i in range(4):
        a = math.pi / 4 + i * math.pi / 2
        tube(g, [(r * 0.9 * math.cos(a), 2.2, r * 0.9 * math.sin(a)), (0, 0.5, 0)], 0.03, "white", seg=4)
    if load == "crate":
        crate = PARTS["crate"]; crate(B, g.sub((0, -0.1, 0)), s=0.7)
    else:
        coin(B, g.sub((0, 0.2, 0)), r=0.45)


@part
def easel(B, f, w=1.6, h=2.0, art="pfp", c="woodL", frame="gold", artC="lime2"):
    """A framed picture on an easel (art: pfp — a toy face, coin, gem, curtain)."""
    for sx in (-1, 1):
        box(f.sub((sx * 0.5, 1.2, 0), roll=sx * 8), (0, 0, 0), (0.12, 2.6, 0.12), c, r=0.0)
    box(f.sub((0, 1.1, -0.5), pitch=20), (0, 0, 0), (0.1, 2.3, 0.1), c, r=0.0)
    PARTS["frame"](B, f.sub((0, 1.0, 0.15)), w=w, h=h, art=art, frame=frame, artC=artC)


@part
def frame(B, f, w=1.6, h=2.0, art="pfp", frame="gold", artC="lime2", bg="night"):
    """A picture frame facing +z; art 'pfp' is a toy face (an original collectible), or a coin/gem/star."""
    blk(f, (0, 0, 0), (w + 0.3, h + 0.3, 0.2), frame, r=0.06, seg=1)
    blk(f, (0, 0.15, 0.08), (w, h, 0.1), bg if art != "curtain" else "roofR", r=0.0)
    cx, cy = 0, h / 2 + 0.15
    if art == "pfp":
        sph(f, (cx, cy - 0.1, 0.15), min(w, h) * 0.32, artC, sc=(1, 1.1, 0.3), seg=14)
        for sx in (-1, 1):
            sph(f, (cx + sx * 0.16 * w, cy, 0.25), 0.12 * w, "eyeWhite", sc=(1, 1, 0.4), seg=8)
            sph(f, (cx + sx * 0.16 * w, cy, 0.3), 0.06 * w, "pupil", sc=(1, 1, 0.4), seg=6)
    elif art == "coin":
        coin(B, f.sub((cx, cy, 0.25)), r=min(w, h) * 0.32)
    elif art == "gem":
        ethgem(B, f.sub((cx, cy, 0.3)), r=min(w, h) * 0.18)
    elif art == "star":
        star(B, f.sub((cx, cy, 0.2)), r=min(w, h) * 0.3, c="gold", depth=0.1)
    elif art == "curtain":
        for i in range(4):
            cyl(f, (-w / 2 + w * (i + 0.5) / 4, 0.15, 0.18), w / 8.5, h, "roofR", seg=8, bev=0.0)


@part
def gavel(B, f, L=2.0, c="woodD", head="wood", block=True, s=1.0):
    g = f.sub((0, 0, 0), s=s)
    if block:
        cyl(g, (0, 0, 0), 0.6, 0.3, c, seg=16, bev=0.06)
    gg = g.sub((0, 0.75, 0), roll=-20)
    cyl(gg, (0, 0, 0), 0.08, L, c, axis='x', seg=8, bev=0.0)
    cyl(gg, (-0.05, 0, -0.45), 0.32, 0.9, head, axis='z', seg=14, bev=0.06)


@part
def dial(B, f, r=2.0, face="cream", rim="gold", sectors=("lime2", "eth", "gold", "pink"), needle="redD", wobble=True):
    """A gauge dial facing +z: coloured sectors across the top half and a hunting needle."""
    cyl(f, (0, 0, 0), r + 0.2, 0.3, rim, axis='z', seg=28, bev=0.08)
    cyl(f, (0, 0, 0.2), r, 0.12, face, axis='z', seg=28, bev=0.0)
    n = len(sectors)
    for i, c in enumerate(sectors):
        a0 = 180 - 180 * i / n
        tor(f, (0, 0, 0.32), r * 0.72, r * 0.16, c, axis='z', arc=180 / n - 3, a0=a0 - 180 / n + 1.5, seg=24, sseg=4)
    g = B.pivot(f.sub((0, 0, 0.42)), "Needle", {"k": "rock", "axis": "z", "period": 4, "amp": 20}) if wobble else f.sub((0, 0, 0.42))
    ext(g, (0, 0, 0), [(-0.1, 0), (0.1, 0), (0.02, r * 0.85), (-0.02, r * 0.85)], 0.08, needle, 'front')
    cyl(f, (0, 0, 0.4), 0.2, 0.15, rim, axis='z', seg=12, bev=0.0)


@part
def scroll(B, f, w=2.4, h=3.0, paper="paper", rod="woodD", ticks=3, tick="lime2", seal=True):
    """A hanging scroll with ticked lines (a checklist), sealed with a lime S."""
    blk(f, (0, 0, 0), (w, h, 0.08), paper, r=0.02, seg=1)
    for y in (0, h):
        cyl(f, (-w / 2 - 0.2, y, 0), 0.16, w + 0.4, rod, axis='x', seg=10, bev=0.04)
    for i in range(ticks):
        y = h * (0.78 - 0.24 * i)
        ext(f, (-w * 0.3, y, 0.06), [(u * 0.45, v * 0.45) for u, v in tick_pts()], 0.05, tick, 'front')
        blk(f, (w * 0.1, y - 0.06, 0.06), (w * 0.45, 0.12, 0.04), "stoneD", r=0.0)
    if seal:
        cyl(f, (w * 0.3, h * 0.12, 0.04), 0.32, 0.08, "redD", axis='z', seg=12, bev=0.02)


@part
def mast(B, f, h=14, c="steel", beacon="neon:lime2", dish=True, ping=True):
    """A radio mast: a tapering lattice, a dish and a lime status beacon."""
    for sx in (-1, 1):
        for sz in (-1, 1):
            box(f.sub((sx * 0.55, h / 2, sz * 0.55), pitch=sz * -3, roll=sx * 3), (0, 0, 0), (0.18, h, 0.18), c, r=0.0)
    n = int(h / 1.8)
    for i in range(n):
        y = 0.8 + i * h / n
        k = 1.25 - 0.5 * y / h
        blk(f, (0, y, 0), (k * 1.1 + 0.2, 0.12, k * 1.1 + 0.2), c, r=0.0)
    if dish:
        g = f.sub((0, h * 0.62, 0.7), pitch=-20)
        lathe(g, (0, 0, 0), [(0.1, 0), (1.0, 0.25), (1.4, 0.55), (1.3, 0.6), (0, 0.32)], "white", axis='z', seg=18)
        cyl(g, (0, 0, 0.3), 0.06, 0.9, c, axis='z', seg=6, bev=0.0)
    g = B.pivot(f.sub((0, h + 0.5, 0)), "Beacon", {"k": "pulse", "amp": 0.18, "period": 2}) if ping else f.sub((0, h + 0.5, 0))
    sph(g, (0, 0, 0), 0.55, beacon, seg=12)
    if ping:
        tor(g, (0, 0, 0), 1.0, 0.06, beacon, axis='y', seg=20, sseg=4)


@part
def mailbox(B, f, c="gold", flag="redD"):
    cyl(f, (0, 0, 0), 0.08, 1.1, "woodD", seg=6, bev=0.0)
    blk(f, (0, 1.1, 0), (0.6, 0.5, 0.9), c, r=0.08)
    cyl(f.sub((0, 1.6, 0)), (0, 0, -0.45), 0.3, 0.9, c, axis='z', seg=12, bev=0.03)
    blk(f, (0.34, 1.4, 0.1), (0.06, 0.6, 0.12), flag, r=0.0)
    blk(f, (0.34, 1.85, 0.2), (0.06, 0.2, 0.35), flag, r=0.0)


@part
def signpost(B, f, h=3.4, arrows=(("lime2", 30), ("gold", -40), ("pink", 150)), post="woodD"):
    """A post with arrow boards pointing different ways."""
    cyl(f, (0, 0, 0), 0.14, h, post, seg=8, bev=0.03)
    for i, (c, yaw) in enumerate(arrows):
        g = f.sub((0, h - 0.5 - 0.65 * i, 0), yaw=yaw)
        ext(g, (0.85, 0, 0), [(u * 1.8, v * 1.6) for u, v in [(-0.5, -0.17), (0.3, -0.17), (0.5, 0), (0.3, 0.17), (-0.5, 0.17)]], 0.12, c, 'front')


@part
def barchart(B, f, n=5, w=6, h=6, d=1.4, cols=("lime2", "gold", "eth", "pink", "lime2"), beat=False):
    """3D bars rising toward the back (a roof of bars)."""
    for i in range(n):
        bh = h * (0.3 + 0.7 * (i + 1) / n)
        x = -w / 2 + w * (i + 0.5) / n
        g = B.pivot(f.sub((x, 0, 0)), "Bar%d" % i, {"k": "pulse", "amp": 0.05, "period": 2, "phase": i / n}) if beat else f.sub((x, 0, 0))
        blk(g, (0, 0, 0), (w / n * 0.78, bh, d), cols[i % len(cols)], r=0.12)


@part
def piechart(B, f, r=1.2, cols=("lime2", "gold", "eth", "pink")):
    """A pie chart disc facing +z, sliced into coloured wedges."""
    fr = (0.4, 0.25, 0.2, 0.15)
    a = 90
    for i, c in enumerate(cols):
        span = 360 * fr[i % 4]
        pts = [(0, 0)] + [(r * math.cos(math.radians(a - span * k / 8)), r * math.sin(math.radians(a - span * k / 8))) for k in range(9)]
        ext(f, (0.06 * math.cos(math.radians(a - span / 2)) * (i == 0), 0.06 * math.sin(math.radians(a - span / 2)) * (i == 0), 0), pts, 0.3, c, 'front')
        a -= span


@part
def idcard(B, f, w=6, h=3.8, body="white", header="lime2", photo="eth", chip="gold", holo="neon:lime2"):
    """A giant Send ID card facing +z: lime header, a member's photo (a toy face), a gold chip, the
    number as bars and a hologram S."""
    blk(f, (0, 0, 0), (w, h, 0.4), body, r=0.35)
    blk(f, (0, h * 0.78, 0.15), (w - 0.3, h * 0.2, 0.15), header, r=0.1, seg=1)
    blk(f, (-w * 0.27, h * 0.16, 0.15), (w * 0.3, h * 0.52, 0.12), photo, r=0.1, seg=1)
    sph(f, (-w * 0.27, h * 0.35, 0.25), h * 0.13, "lime", sc=(1, 1.15, 0.35), seg=12)
    for sx in (-1, 1):
        sph(f, (-w * 0.27 + sx * h * 0.05, h * 0.37, 0.32), h * 0.04, "eyeWhite", sc=(1, 1, 0.5), seg=6)
    blk(f, (w * 0.05, h * 0.5, 0.15), (w * 0.14, h * 0.15, 0.12), chip, r=0.05, seg=1)
    for i in range(3):
        blk(f, (w * 0.18, h * (0.4 - 0.12 * i), 0.15), (w * 0.42 - i * 0.4, 0.16, 0.1), "stoneD" if i else "ink", r=0.0)
    for i in range(6):
        blk(f, (w * 0.02 + i * w * 0.07, h * 0.06, 0.15), (w * 0.035, 0.36 - 0.05 * (i % 3), 0.1), "ink", r=0.0)
    ext(f, (w * 0.36, h * 0.47, 0.26), [(u * h * 0.32, v * h * 0.32) for u, v in S_glyph(8)], 0.06, holo, 'front')


@part
def bolt(B, f, h=3.0, c="neon:lime2", depth=0.6):
    ext(f, (0, 0, 0), [(u * h, v * h) for u, v in bolt_pts()], depth, c, 'front', bev=0.05)


@part
def meter(B, f, r=1.6, h=12, glass="glass:dia", fill="neon:lime2", bands="gold", level=0.7, breathe=True):
    """The Send Power meter: a glass column rising from a lime bulb with an S, filled with lime power,
    ringed with gold level bands."""
    sph(f, (0, r * 1.1, 0), r * 1.35, "lime2", seg=24)
    ext(f, (0, r * 1.1, r * 1.32), [(u * r * 1.3, v * r * 1.3) for u, v in S_glyph(8)], 0.18, "limeDark", 'front')
    cyl(f, (0, r * 2.0, 0), r * 0.95, h, glass, seg=24, bev=0.0)
    g = B.pivot(f.sub((0, r * 2.0, 0)), "Power", {"k": "pulse", "amp": 0.03, "period": 4}) if breathe else f.sub((0, r * 2.0, 0))
    cyl(g, (0, 0, 0), r * 0.75, h * level, fill, seg=20, bev=0.0)
    for i in range(5):
        cyl(f, (0, r * 2.0 + h * (0.12 + 0.2 * i), 0), r * 1.0, 0.22, bands, seg=24, bev=0.0)
    cyl(f, (0, r * 2.0 + h, 0), r * 1.15, 0.5, "ink", seg=24, bev=0.1)


@part
def podium(B, f, w=4.5, c=("gold", "steel", "copper"), figures=True):
    """Three steps for the top three (1 in the middle)."""
    for x, hh, col in ((0, 1.4, c[0]), (-w / 3, 0.95, c[1]), (w / 3, 0.6, c[2])):
        blk(f, (x, 0, 0), (w / 3, hh, 1.4), col, r=0.1)
        if figures:
            figure(B, f.sub((x, hh, 0)), h=1.2, c=("lime2" if x == 0 else "pink" if x < 0 else "cyan"))


@part
def figure(B, f, h=1.6, c="lime2", face=True, arms=False):
    """A toy townsperson: a rounded body and a head with Sendy's eyes (an original, faceless toy pawn)."""
    k = h / 1.6
    lathe(f, (0, 0, 0), [(0.32 * k, 0), (0.42 * k, 0.25 * k), (0.36 * k, 0.8 * k), (0.2 * k, 0.95 * k), (0, 0.98 * k)], c, seg=14)
    sph(f, (0, 1.22 * k, 0), 0.34 * k, "limeL" if c != "limeL" else "cream", seg=14)
    if face:
        for sx in (-1, 1):
            sph(f, (sx * 0.12 * k, 1.27 * k, 0.27 * k), 0.08 * k, "eyeWhite", sc=(1, 1.15, 0.6), seg=8)
            sph(f, (sx * 0.12 * k, 1.26 * k, 0.33 * k), 0.04 * k, "pupil", seg=6)
    if arms:
        for sx in (-1, 1):
            tube(f, [(sx * 0.35 * k, 0.75 * k, 0), (sx * 0.6 * k, 1.1 * k, 0.1 * k)], 0.09 * k, c, seg=6)


@part
def phone(B, f, w=6, h=10, body="ink", screen="night", tab="lime2", posts=4):
    """A giant feed screen on its end, like a phone: a lime tab bar and posts with avatars, lines and hearts."""
    blk(f, (0, 0, 0), (w, h, 0.6), body, r=0.5)
    blk(f, (0, 0.5, 0.2), (w - 0.6, h - 1.0, 0.25), screen, r=0.1, seg=1)
    frame_ring(f.sub((0, h / 2, 0.3), pitch=90), (0, -0.05, 0), w + 0.06, h + 0.06, 0.5, 0.12, 0.2, "neon:lime2")
    blk(f, (0, h - 1.6, 0.35), (w - 1.0, 0.7, 0.1), tab, r=0.05, seg=1)
    for i in range(3):
        blk(f, (-w * 0.28 + i * w * 0.28, h - 1.5, 0.42), (w * 0.22, 0.5, 0.06), "limeDark" if i == 0 else "lime", r=0.03, seg=1)
    for i in range(posts):
        y = h - 3.0 - i * (h - 3.6) / posts
        cols = ("pink", "cyan", "gold", "lime2")
        cyl(f, (-w * 0.32, y, 0.33), 0.38, 0.1, cols[i % 4], axis='z', seg=12, bev=0.0)
        blk(f, (w * 0.05, y + 0.05, 0.38), (w * 0.45, 0.16, 0.06), "stoneL", r=0.0)
        blk(f, (w * 0.0, y - 0.3, 0.38), (w * 0.35, 0.14, 0.06), "stoneD", r=0.0)
        ext(f, (w * 0.34, y - 0.15, 0.4), [(u * 0.5, v * 0.5) for u, v in heart_pts(8)], 0.06, "neon:pink", 'front')
        if toy.Q["rich"]:          # each post's picture: the feed fills the screen
            ph = min(1.0, (h - 3.6) / posts - 0.95)
            blk(f, (0, y - 0.48 - ph, 0.36), (w - 0.6, ph, 0.05), ("purple", "teal", "orange", "ethD")[i % 4], r=0.0)


@part
def festoon(B, f, pts=((-5, 4, 0), (5, 4, 0)), sag=0.8, n=8, bulbs=("neon:lime2", "neon:gold")):
    """String lights hung between points, sagging, with alternating bulbs."""
    for (x0, y0, z0), (x1, y1, z1) in zip(pts, pts[1:]):
        P = []
        for i in range(n + 1):
            t = i / n
            P.append((x0 + (x1 - x0) * t, y0 + (y1 - y0) * t - sag * 4 * t * (1 - t), z0 + (z1 - z0) * t))
        tube(f, P, 0.03, "ink", seg=4)
        for i in range(1, n):
            sph(f, (P[i][0], P[i][1] - 0.15, P[i][2]), 0.13, bulbs[i % len(bulbs)], seg=6)


@part
def shield(B, f, s=2.0, c="lime2", rim="gold", glyph="S", gc="limeDark"):
    pts = [(-0.5, 0.5), (0.5, 0.5), (0.5, 0.0)] + [(0.5 * math.cos(-math.pi / 2 * k / 6), 0.0 + 0.6 * math.sin(-math.pi / 2 * k / 6)) for k in range(1, 6)] + \
          [(0, -0.62)] + [(-0.5 * math.cos(-math.pi / 2 * (6 - k) / 6), 0.6 * math.sin(-math.pi / 2 * (6 - k) / 6)) for k in range(1, 6)] + [(-0.5, 0.0)]
    ext(f, (0, 0, -0.05), [(u * s * 1.1, v * s * 1.1) for u, v in pts], 0.2, rim, 'front')
    ext(f, (0, 0, 0.08), [(u * s, v * s) for u, v in pts], 0.2, c, 'front')
    if glyph:
        PARTS["glyph"](B, f.sub((0, 0, 0.22)), kind=glyph, s=s * 0.6, c=gc, depth=0.08)


@part
def tiers(B, f, R=7, n=4, rise=0.6, run=1.1, arc=180, c="stoneL", crowd=0.4):
    """Amphitheatre tiers: half rings of seats climbing away from a stage at the frame origin."""
    import random
    rnd = random.Random(7)
    for i in range(n):
        r0 = R + i * run
        _arcblock(B, f, r0, r0 + run, (i + 1) * rise, arc, c)
        if crowd:
            m = int(arc / 360 * 2 * math.pi * (r0 + run / 2) / 1.6)
            for k in range(m):
                if rnd.random() > crowd: continue
                a = math.radians(-arc / 2 + arc * (k + 0.5) / m) + math.pi
                figure(B, f.sub(((r0 + run * 0.5) * math.sin(a), (i + 1) * rise, (r0 + run * 0.5) * math.cos(a)), yaw=math.degrees(a) + 180),
                       h=1.0, c=("pink", "cyan", "gold", "lime2", "orange", "eth")[rnd.randrange(6)])


def _arcblock(B, f, r0, r1, h, arc, c):
    """A ring segment (seats) behind the origin, spanning `arc` degrees round -z."""
    import bmesh
    from toy import g2b, _obj, nseg
    from mathutils import Matrix
    n = max(6, nseg(int(arc / 10)))
    bm = bmesh.new()
    rings = []
    for i in range(n + 1):
        a = math.radians(-arc / 2 + arc * i / n) + math.pi
        ring = [bm.verts.new(g2b((r * math.sin(a), y, r * math.cos(a)))) for r, y in ((r0, 0), (r0, h), (r1, h), (r1, 0))]
        rings.append(ring)
    for a, b in zip(rings, rings[1:]):
        for k in range(4):
            l = (k + 1) % 4
            bm.faces.new((a[k], b[k], b[l], a[l]))
    bm.faces.new(rings[0]); bm.faces.new(list(reversed(rings[-1])))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return _obj(f, bm, c, Matrix(), 'hard')


@part
def urn(B, f, h=2.0, c="lime2", rim="gold", dots=1):
    lathe(f, (0, 0, 0), [(h * 0.2, 0), (h * 0.3, h * 0.1), (h * 0.38, h * 0.45), (h * 0.25, h * 0.85), (h * 0.3, h * 0.95), (h * 0.18, h), (0, h * 0.98)], c, seg=18)
    cyl(f, (0, h * 0.9, 0), h * 0.3, 0.12, rim, seg=16, bev=0.0)
    for i in range(dots):
        sph(f, ((i - (dots - 1) / 2) * h * 0.18, h * 0.45, h * 0.36), h * 0.07, rim, seg=8)


@part
def button(B, f, r=1.0, c="lime2", base="ink", glow=True, glyph=None):
    cyl(f, (0, 0, 0), r * 0.8, 1.0, base, seg=16, bev=0.08)
    cyl(f, (0, 1.0, 0), r * 1.1, 0.3, "steel", seg=20, bev=0.06)
    dome(f, (0, 1.25, 0), r * 0.9, ("neon:" + c) if glow else c, h=r * 0.55, seg=20)


@part
def jar(B, f, r=0.8, h=1.6, glass="glass:dia", lid="gold", fill="lime2", coinsN=4):
    lathe(f, (0, 0, 0), [(r * 0.85, 0), (r, h * 0.1), (r, h * 0.82), (r * 0.7, h * 0.92), (r * 0.7, h), (0, h)], glass, seg=18)
    cyl(f, (0, h - 0.05, 0), r * 0.78, 0.22, lid, seg=16, bev=0.04)
    if fill:
        cyl(f, (0, 0.1, 0), r * 0.82, h * 0.45, fill, seg=16, bev=0.06)
        for i in range(coinsN):
            coin(B, f.sub((r * 0.35 * math.cos(i * 2.1), h * 0.25 + 0.15 * i, r * 0.35 * math.sin(i * 2.1) + r * 0.25), yaw=40 * i), r=r * 0.32,
                 c=("lime2", "gold", "pink", "cyan")[i % 4], glyph="S" if fill == "lime2" else "circle")


@part
def faucet(B, f, c="steel", drip="neon:lime2", pail=True):
    tube(f, [(0, 0, 0), (0, 2.4, 0), (0.8, 2.4, 0), (0.8, 2.0, 0)], 0.16, c, seg=10)
    cyl(f, (0, 2.6, 0), 0.08, 0.3, c, seg=6, bev=0.0)
    blk(f, (0, 2.9, 0), (0.6, 0.12, 0.12), "redD", r=0.03, seg=1)
    coin(B, f.sub((0.8, 1.6, 0)), r=0.2, c="lime2", glyph=None)
    if pail:
        lathe(f, (0.8, 0, 0), [(0.45, 0), (0.6, 0.8), (0.55, 0.8), (0.4, 0.06), (0, 0.06)], "steelD", seg=14)


@part
def slot(B, f, w=6, h=9, d=4, body="plum", marquee="gold", bulbs=("neon:lime2", "neon:pink"), lever=True, door=False):
    """A giant slot machine as a building: a cabinet under a gold marquee arch of bulbs, three reels
    (the $SEND coin, the rocket, a lucky seven) behind glass on a red payline, and a lever."""
    blk(f, (0, 0, 0), (w, h * 0.72, d), body, r=0.35)
    # marquee arch
    ext(f, (0, h * 0.72 - 0.1, 0), [(-w / 2, 0), (w / 2, 0)] + [((w / 2) * math.cos(math.pi * k / 12), (h * 0.3) * math.sin(math.pi * k / 12)) for k in range(13)], d * 0.8, marquee, 'front', bev=0.1)
    for k in range(13):
        a = math.pi * k / 12
        sph(f, ((w / 2 - 0.15) * math.cos(a), h * 0.72 - 0.1 + (h * 0.3 - 0.15) * math.sin(a), d * 0.4 + 0.05), 0.24, bulbs[k % 2], seg=8)
    # the reel window
    y0 = h * 0.38
    blk(f, (0, y0, d / 2), (w * 0.82, h * 0.24, 0.3), "gold", r=0.1)
    for i, sym in enumerate(("coin", "rocket", "seven")):
        x = -w * 0.27 + i * w * 0.27
        blk(f, (x, y0 + 0.15, d / 2 + 0.1), (w * 0.24, h * 0.24 - 0.3, 0.3), "white", r=0.05, seg=1)
        g = f.sub((x, y0 + h * 0.12, d / 2 + 0.35))
        if sym == "coin":
            coin(B, g, r=0.62, t=0.15)
        elif sym == "rocket":
            rocket(B, g.sub((0, -0.7, 0), roll=-30), h=1.4, flame=False, window_=False)
        else:
            ext(g, (0, 0, 0), [(-0.5, 0.6), (0.5, 0.6), (0.5, 0.4), (-0.05, -0.65), (-0.35, -0.65), (0.15, 0.38), (-0.5, 0.38)], 0.15, "redD", 'front')
    blk(f, (0, y0 + h * 0.12 - 0.06, d / 2 + 0.5), (w * 0.84, 0.12, 0.06), "neon:red", r=0.0)
    # buttons, and the tray of coins (beside the door when there is one)
    tx = w * 0.34 if door else 0
    blk(f, (tx, h * 0.08 if not door else 0.9, d / 2 + 0.3), (w * (0.6 if not door else 0.32), 0.6, 1.0), "ink", r=0.1)
    coins(B, f.sub((tx - 0.4, (h * 0.08 if not door else 0.9) + 0.6, d / 2 + 0.4)), n=2, r=0.32)
    coins(B, f.sub((tx + 0.35, (h * 0.08 if not door else 0.9) + 0.6, d / 2 + 0.45)), n=3, r=0.32)
    for i, c in enumerate(("neon:lime2", "neon:gold", "neon:pink")):
        cyl(f, (-w * 0.2 + i * w * 0.2, h * 0.31, d / 2 + 0.1), 0.28, 0.25, c, axis='z', seg=12, bev=0.04)
    if door:
        PARTS["door"](B, f.sub((0, 0, d / 2)), **(door if isinstance(door, dict) else {}))
    if lever:
        cyl(f, (w / 2, h * 0.4, 0), 0.45, 0.5, "steel", axis='x', seg=14, bev=0.06)
        g = B.pivot(f.sub((w / 2 + 0.5, h * 0.4, 0)), "Lever", {"k": "rock", "axis": "x", "period": 4, "amp": 12})
        cyl(g, (0, 0, 0), 0.12, h * 0.3, "steel", seg=8, bev=0.0)
        sph(g, (0, h * 0.3 + 0.3, 0), 0.42, "red", seg=14)


@part
def ghost(B, f, s=1.0, c="white", bob=True, period=4, phase=0.0):
    """A friendly ghost: a rounded sheet with a wavy hem and Sendy-style eyes."""
    g = B.pivot(f, "Ghost", {"k": "bob", "amp": 0.3 * s, "period": period, "phase": phase}) if bob else f
    prof = [(0.55 * s, 0), (0.62 * s, 0.6 * s), (0.58 * s, 1.0 * s), (0.4 * s, 1.35 * s), (0, 1.48 * s)]
    lathe(g, (0, 0, 0), prof, c, seg=16)
    for i in range(6):
        a = 2 * math.pi * i / 6
        sph(g, (0.48 * s * math.cos(a), 0.0, 0.48 * s * math.sin(a)), 0.16 * s, c, seg=8)
    for sx in (-1, 1):
        sph(g, (sx * 0.17 * s, 1.0 * s, 0.5 * s), 0.12 * s, "pupil", sc=(1, 1.3, 0.5), seg=8)
        sph(g, (sx * 0.17 * s - 0.04 * s, 1.06 * s, 0.56 * s), 0.035 * s, "neon:white", seg=6)
    sph(g, (0, 0.8 * s, 0.56 * s), 0.08 * s, "pupil", sc=(1.2, 0.8, 0.5), seg=8)
    sph(g, (0.3 * s, 0.82 * s, 0.5 * s), 0.08 * s, "blush", sc=(1, 0.6, 0.4), seg=6)
    sph(g, (-0.3 * s, 0.82 * s, 0.5 * s), 0.08 * s, "blush", sc=(1, 0.6, 0.4), seg=6)


@part
def trophy(B, f, h=5, c="gold", base="ink", handles=True, star_=True):
    """A big trophy cup: a stepped base, a stem, the cup and two looped handles."""
    blk(f, (0, 0, 0), (h * 0.5, h * 0.14, h * 0.5), base, r=0.12)
    blk(f, (0, h * 0.14, 0), (h * 0.38, h * 0.08, h * 0.38), c, r=0.08)
    lathe(f, (0, h * 0.22, 0), [(h * 0.12, 0), (h * 0.06, h * 0.12), (h * 0.05, h * 0.26), (h * 0.1, h * 0.32), (h * 0.26, h * 0.42), (h * 0.3, h * 0.62),
                                (h * 0.32, h * 0.72), (h * 0.28, h * 0.72), (h * 0.25, h * 0.6), (0, h * 0.55)], c, seg=24)
    if handles:
        for sx in (-1, 1):
            tor(f.sub((sx * h * 0.31, h * 0.75, 0)), (0, 0, 0), h * 0.11, h * 0.035, c, axis='z', arc=200, a0=-100 if sx > 0 else 80, seg=14, sseg=6)
    if star_:
        star(B, f.sub((0, h * 0.62, h * 0.29), pitch=-8), r=h * 0.09, c="neon:lime2", depth=0.15)


@part
def torii(B, f, w=6, h=5, c="red", top="ink"):
    for sx in (-1, 1):
        cyl(f, (sx * w / 2, 0, 0), 0.32, h, c, seg=12, bev=0.04)
        cyl(f, (sx * w / 2, 0, 0), 0.42, 0.5, top, seg=12, bev=0.04)
    blk(f, (0, h * 0.72, 0), (w + 0.8, 0.4, 0.45), c, r=0.06)
    ext(f, (0, h, 0), [(-w / 2 - 1.2, 0.1), (w / 2 + 1.2, 0.1), (w / 2 + 1.5, 0.75), (0, 0.55), (-w / 2 - 1.5, 0.75)], 0.7, top, 'front', bev=0.06)
    blk(f, (0, h * 0.72, 0), (0.4, h * 0.28, 0.4), c, r=0.04, seg=1)


@part
def pagoda(B, f, w=7, tiers_=3, th=2.6, wall="cream", roofC="jade", trim="red", spire="neon:lime2"):
    """Stacked shrinking storeys with flared jade roofs, a spire on top."""
    y = 0
    for i in range(tiers_):
        ww = w * (1 - 0.18 * i)
        blk(f, (0, y, 0), (ww, th, ww), wall, r=0.12)
        for sx in (-1, 1):
            if i:
                blk(f, (sx * ww / 2, y, ww / 2 - 0.2), (0.35, th, 0.35), trim, r=0.05, seg=1)
        y += th
        pyr(f, (0, y, 0), ww + 2.2, ww + 2.2, 1.4, roofC, top=0.45)
        blk(f, (0, y - 0.05, 0), (ww + 2.3, 0.25, ww + 2.3), trim, r=0.08, seg=1)
        y += 1.0
    return y


@part
def lighthouse(B, f, r=2.4, h=14, c="white", stripe="redD", lamp="lime", roofC="ink"):
    """A tapering striped lighthouse with a glass lamp room (its lamp is a spinning $SEND coin)."""
    cyl(f, (0, 0, 0), r, h, c, r2=r * 0.7, seg=24, bev=0.1)
    for i in range(3):
        y = h * (0.15 + 0.27 * i)
        k = 1 - 0.3 * (y / h)
        cyl(f, (0, y, 0), r * k + 0.05, h * 0.12, stripe, r2=r * (1 - 0.3 * ((y + h * 0.12) / h)) + 0.05, seg=24, bev=0.0)
    cyl(f, (0, h, 0), r * 0.95, 0.4, "ink", seg=24, bev=0.06)
    tor(f, (0, h + 0.5, 0), r * 0.95, 0.06, "gold", seg=24, sseg=4)
    cyl(f, (0, h + 0.4, 0), r * 0.6, 2.4, "glass:goldL", seg=16, bev=0.0)
    g = B.pivot(f.sub((0, h + 1.6, 0)), "Lamp", {"k": "spin", "axis": "y", "period": 4})
    coin(B, g, r=0.8, both=True)
    cyl(f, (0, h + 2.8, 0), r * 0.75, 1.4, roofC, r2=0.0, seg=16, bev=0.05)
    sph(f, (0, h + 4.25, 0), 0.25, "gold", seg=8)


@part
def cart(B, f, c="lime2", load="coins", wheel="woodD"):
    blk(f, (0, 0.5, 0), (1.8, 0.8, 1.2), c, r=0.1)
    for sx in (-1, 1):
        for sz in (-1, 1):
            cyl(f, (sx * 0.6, 0.35, sz * 0.62), 0.35, 0.14, wheel, axis='z', seg=12, bev=0.03)
    if load == "coins":
        coin(B, f.sub((-0.3, 1.4, 0)), r=0.38)
        coin(B, f.sub((0.35, 1.35, 0.1), yaw=20), r=0.35)
    elif load == "eth":
        ethgem(B, f.sub((0, 1.6, 0)), r=0.3)


@part
def chute(B, f, pts=((0, 4, 0), (3, 1, 0)), w=0.8, c="wood"):
    """An open trough along a polyline (coins slide down it)."""
    for (x0, y0, z0), (x1, y1, z1) in zip(pts, pts[1:]):
        L = math.dist((x0, y0, z0), (x1, y1, z1))
        yaw = math.degrees(math.atan2(x1 - x0, z1 - z0)) - 90
        pitch = math.degrees(math.atan2(y1 - y0, math.hypot(x1 - x0, z1 - z0)))
        g = f.sub(((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2), yaw=yaw, roll=pitch)
        box(g, (0, -0.1, 0), (L, 0.12, w), c, r=0.02, seg=1)
        for sz in (-1, 1):
            box(g, (0, 0.05, sz * w / 2), (L, 0.35, 0.1), c, r=0.02, seg=1)


@part
def hopper(B, f, r=1.2, h=1.6, c="gold"):
    cyl(f, (0, 0, 0), r * 0.3, h, c, r2=r, seg=4, bev=0.04)


@part
def cage(B, f, w=2, h=2.6, c="gold", bars=8, inner=None):
    cyl(f, (0, 0, 0), w / 2 + 0.1, 0.3, c, seg=16, bev=0.05)
    for i in range(bars):
        a = 2 * math.pi * i / bars
        cyl(f, (w / 2 * math.cos(a), 0.3, w / 2 * math.sin(a)), 0.05, h - 0.3, c, seg=6, bev=0.0)
    dome(f, (0, h, 0), w / 2 + 0.1, c, h=w * 0.35, seg=16)
    if inner == "card":
        blk(f, (0, 0.5, 0), (w * 0.6, w * 0.8, 0.12), "white", r=0.05, seg=1)
        sph(f, (0, 0.5 + w * 0.5, 0.06), w * 0.15, "orange", sc=(1, 1, 0.4), seg=10)


@part
def cards(B, f, n=5, w=2.4, h=3.4, cols=("lime2", "gold", "eth", "pink", "cyan"), fan=60):
    """A fan of giant collectible cards standing up."""
    for i in range(n):
        a = -fan / 2 + fan * i / max(1, n - 1)
        g = f.sub((0, 0, -0.1 * abs(i - (n - 1) / 2)), roll=-a)
        blk(g, (0, 0.2, -0.05 * i), (w, h, 0.14), "white", r=0.12, seg=1)
        blk(g, (0, 0.45 + h * 0.35, -0.05 * i + 0.06), (w - 0.4, h * 0.5, 0.06), cols[i % len(cols)], r=0.05, seg=1)
        blk(g, (0, 0.45, -0.05 * i + 0.06), (w - 0.6, 0.18, 0.06), "stoneD", r=0.0)


@part
def lens(B, f, r=1.0, c="gold", handle="woodD"):
    tor(f, (0, 0, 0), r, 0.14, c, axis='z', seg=24, sseg=6)
    cyl(f, (0, 0, -0.05), r - 0.05, 0.1, "glass:dia", axis='z', seg=24, bev=0.0)
    tube(f, [(r * 0.7, -r * 0.7, 0), (r * 1.5, -r * 1.5, 0)], 0.14, handle, seg=8)


@part
def rope(B, f, L=4, n=3, post="gold", rope_="redD"):
    """Velvet rope on gold posts."""
    xs = [-L / 2 + L * i / (n - 1) for i in range(n)]
    for x in xs:
        cyl(f, (x, 0, 0), 0.25, 0.12, post, seg=10, bev=0.03)
        cyl(f, (x, 0, 0), 0.07, 1.1, post, seg=8, bev=0.0)
        sph(f, (x, 1.15, 0), 0.12, post, seg=8)
    for a, b in zip(xs, xs[1:]):
        tube(f, [(a, 1.0, 0), ((a + b) / 2, 0.7, 0), (b, 1.0, 0)], 0.07, rope_, seg=6)


@part
def calendar(B, f, w=2.6, h=3.0, c="white", header="redD", mark="lime2", tick=True):
    blk(f, (0, 0, 0), (w, h, 0.3), c, r=0.12)
    blk(f, (0, h * 0.75, 0.12), (w - 0.1, h * 0.25, 0.15), header, r=0.06, seg=1)
    for sx in (-1, 1):
        cyl(f, (sx * w * 0.25, h - 0.1, 0), 0.1, 0.45, "steel", seg=6, bev=0.0)
    for i in range(3):
        for j in range(3):
            blk(f, (-w * 0.28 + j * w * 0.28, h * (0.12 + 0.18 * i), 0.16), (w * 0.18, h * 0.1, 0.06), "stoneL", r=0.0)
    if tick:
        ext(f, (w * 0.28, h * 0.48, 0.2), [(u * 0.9, v * 0.9) for u, v in tick_pts()], 0.08, mark, 'front')


@part
def conveyor(B, f, L=6, h=4, w=1.0, c="iron", belt="ink", coinsN=4):
    """A belt climbing from the ground at -x to a height at +x, coins riding it."""
    ang = math.degrees(math.atan2(h, L))
    g = f.sub((0, h / 2, 0), roll=ang)
    LL = math.hypot(L, h)
    blk(g, (0, -0.2, 0), (LL, 0.3, w), belt, r=0.05, seg=1)
    for sz in (-1, 1):
        blk(g, (0, -0.25, sz * (w / 2 + 0.05)), (LL, 0.5, 0.1), c, r=0.02, seg=1)
    for i in range(coinsN):
        coin(B, g.sub((-LL / 2 + LL * (i + 0.5) / coinsN, 0.35, 0)), r=0.3)
    for x in (-L / 2 + 0.3, 0, L / 2 - 0.3):
        hh = h * (x + L / 2) / L
        if hh > 0.3:
            blk(f, (x, 0, 0), (0.25, hh, 0.25), c, r=0.0)


@part
def tracks(B, f, L=6, gauge=1.2, c="iron", sleeper="woodD"):
    for i in range(int(L / 0.8)):
        blk(f, (-L / 2 + 0.4 + i * 0.8, 0, 0), (0.3, 0.12, gauge + 0.6), sleeper, r=0.0)
    for sz in (-1, 1):
        blk(f, (0, 0.12, sz * gauge / 2), (L, 0.12, 0.12), c, r=0.0)


@part
def screen(B, f, w=4, h=2.4, c="ink", glow="glow:lime2", posts=0):
    """A plain lit screen facing +z (posters, a ticker band)."""
    if posts:
        for sx in (-1, 1):
            blk(f, (sx * w * 0.4, 0, -0.05), (0.2, posts, 0.2), "iron", r=0.03, seg=1)
    blk(f, (0, posts, 0), (w + 0.3, h + 0.3, 0.3), c, r=0.08, seg=1)
    blk(f, (0, posts + 0.15, 0.12), (w, h, 0.12), glow, r=0.02, seg=1)


@part
def group(B, f, parts=()):
    """Children placed in this part's frame (and moving with its anim)."""
    from build_world import place_parts
    place_parts(B, f, parts)
