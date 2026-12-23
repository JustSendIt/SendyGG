# A Sendling's traits made visible, as data the client applies to the one sendling.glb (no model per Sendling):
#   - the 13 tint packs (SENDLINGS.md's names and order): colours for Tint_Primary / Tint_Secondary / Tint_Accent;
#   - Eye Shape (trait 4, 0..99) in 11 bands: a pupil shape and, for some, eyelids or lashes;
#   - Eye Colour (trait 5, 0..99) in 9 bands: an iris colour (the middle band keeps Sendy's own dark pupils).
# The shapes live in one shared kit, public/models/meta/sendling-eyes.glb, every node at identity:
#   Pupil_<Shape>         a pupil's geometry in the Pupil_L/_R node's own space: swap it in (mesh.geometry)
#   Iris                  the iris in the Pupil node's space: a child of each Pupil node (it follows the look)
#   Lid_<Shape>_L/_R      eyelids (Tint_Primary, the hull's colour) in the Eye_L/_R node's space: children of the eyes
#   Lash_<Shape>_L/_R     lashes (Sendling_Dark, the brows' colour) in the Eye node's space
# Everything blinks with the eye (a child of the Eye node scales with it) and the pupil's look still moves it.
# The client reads public/meta/sendling-looks.json, written here from the same tables.
import os, json, math
from wkit import *

LOOKS_JSON = os.path.join(GAME, 'public', 'meta', 'sendling-looks.json')
EYES_GLB = os.path.join(GAME, 'public', 'models', 'meta', 'sendling-eyes.glb')

# id, name, Tint_Primary (hull, arms), Tint_Secondary (hands, legs, tail fin), Tint_Accent (nose cap, band, boots)
TINT_PACKS = [
    (0, 'Orange Soda', '#ffa22b', '#ffe0a8', '#2f6bff'),
    (1, 'Grape Fizz', '#8e4dff', '#cbb0ff', '#9eff3d'),
    (2, 'Liquorice', '#3b3344', '#5f566e', '#ff2e63'),
    (3, 'Bubblegum Pop', '#ff7ac0', '#ffc8e6', '#2fd8ff'),
    (4, 'Blueberry', '#3d5cff', '#93a6ff', '#ff9a3d'),
    (5, 'Mint Leaf', '#3ddc97', '#bff5dc', '#13855a'),
    (6, 'Pool Day', '#2ed3e6', '#c9f7ff', '#ffd23f'),
    (7, 'Midnight', '#262c5e', '#414a96', '#00e5ff'),
    (8, 'Strawberry Milk', '#ffa3b8', '#fff0f3', '#e8344f'),
    (9, 'Sky High', '#7cc4ff', '#e8f5ff', '#ffb340'),
    (10, 'Tangerine', '#ff6a1a', '#ffb56e', '#35c95a'),
    (11, 'Lavender', '#b49cff', '#e8deff', '#6f48c4'),
    (12, 'Neon Pink', '#ff2bd6', '#ff9ce9', '#9ee81f'),
]

# Eye Shape: the middle of the range is common, both ends are rare (as the Shine Score counts a trait).
# lo..hi inclusive; pupil: a Pupil_* node (Classic is the model's own); lids / lashes: a Lid_* / Lash_* pair or None
EYE_SHAPES = [
    (0, 1, 'Starry', 'Star', None, None),
    (2, 5, 'Sparkle', 'Sparkle', None, 'Flutter'),
    (6, 12, 'Sleepy', 'Classic', 'Sleepy', None),
    (13, 24, 'Puppy', 'Big', 'Puppy', None),
    (25, 37, 'Button', 'Button', None, None),
    (38, 61, 'Classic', 'Classic', None, None),
    (62, 74, 'Bean', 'Bean', None, None),
    (75, 86, 'Smiley', 'Classic', 'Smiley', None),
    (87, 93, 'Fierce', 'Button', 'Fierce', None),
    (94, 97, 'Diamond', 'Diamond', None, 'Flutter'),
    (98, 99, 'Heart', 'Heart', None, None),
]
# Eye Colour: iris colour (None: Sendy's classic all-dark pupil, no iris), glow (emissive strength, 0 for none),
# metal (0..0.45). The pupil stays dark.
EYE_COLOURS = [
    (0, 1, 'Galaxy', '#7a4dff', 1.4, 0.0),
    (2, 9, 'Ruby', '#e8264f', 0.0, 0.0),
    (10, 24, 'Amber', '#f2a516', 0.0, 0.0),
    (25, 41, 'Ocean', '#2f7df6', 0.0, 0.0),
    (42, 57, 'Ink', None, 0.0, 0.0),
    (58, 74, 'Leaf', '#2fb65a', 0.0, 0.0),
    (75, 89, 'Bubblegum', '#ff5fae', 0.0, 0.0),
    (90, 97, 'Gold', '#ffbf3a', 0.0, 0.4),
    (98, 99, 'Neon Lime', '#b8ff2e', 1.8, 0.0),
]

# ---------------------------------------------------------------- the eye's own numbers (sendling.py / toykit.face)
SC = (1.0, 0.72, 1.12)                       # the Eye node's scale (Blender axes)
PL = Vector((0.0, -0.75 * ER, -0.075 * ER))  # the Pupil node's place in the eye
PS = Vector((0.35, 0.42, 0.33))              # the Pupil node's scale


def to_pupil(bm):
    """Eye-local (the unscaled eye sphere of radius ER) → the Pupil node's own space."""
    for v in bm.verts:
        p = v.co - PL
        v.co = Vector((p.x / PS.x, p.y / PS.y, p.z / PS.z))
    bm.normal_update()
    return bm


def ellipsoid(c, r, segs=18, rings=9):
    bm = sphere(1.0, segs, rings)
    for v in bm.verts:
        v.co = Vector((c[0] + v.co.x * r[0], c[1] + v.co.y * r[1], c[2] + v.co.z * r[2]))
    return bm


def puffy(pts, size, y_front=-1.18, dome=0.16, y_back=-0.55, rings=3):
    """A pupil shape (x, z outline, unit size, star-shaped round its centre) puffed like a sticker: a wall from
    inside the eye out to the edge, then a domed face whose middle stands dome·ER proud, so it shades round."""
    P = [(x * size * ER, z * size * ER) for x, z in pts]
    ye, yb, d = (y_front + dome) * ER, y_back * ER, dome * ER
    bm = bmesh.new()
    back = [bm.verts.new((x, yb, z)) for x, z in P]
    rows = [[bm.verts.new((x, ye, z)) for x, z in P]]
    for k in range(1, rings):
        sk = 1 - k / rings
        yy = ye - d * math.sqrt(max(0.0, 1 - sk * sk))
        rows.append([bm.verts.new((x * sk, yy, z * sk)) for x, z in P])
    tip = bm.verts.new((0, ye - d, 0))
    n = len(P)
    for i in range(n):
        j = (i + 1) % n
        bm.faces.new((back[i], back[j], rows[0][j], rows[0][i]))
        for A, B in zip(rows, rows[1:]):
            bm.faces.new((A[i], A[j], B[j], B[i]))
        bm.faces.new((rows[-1][i], rows[-1][j], tip))
    cap = bm.faces.new(list(reversed(back)))
    bmesh.ops.triangulate(bm, faces=[cap], quad_method='BEAUTY', ngon_method='EAR_CLIP')
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    for f in bm.faces:
        f.smooth = True
    return bm


def pupil_shapes():
    r0 = (0.4375 * ER, 0.525 * ER, 0.4125 * ER)
    c0 = tuple(PL)
    out = {
        'Classic': sphere(1.25 * ER, 18, 9),                                  # the model's own (in pupil space)
        'Button': to_pupil(ellipsoid((0, -0.86 * ER, -0.06 * ER), (r0[0] * 0.7, r0[1] * 0.8, r0[2] * 0.7))),
        'Big': to_pupil(ellipsoid((0, -0.7 * ER, -0.08 * ER), (r0[0] * 1.24, r0[1], r0[2] * 1.26))),
        'Bean': to_pupil(ellipsoid((0, -0.76 * ER, -0.06 * ER), (r0[0] * 0.7, r0[1], r0[2] * 1.35))),
        'Star': to_pupil(puffy(star_pts(5, 0.6, 0.27), 1.0)),
        'Sparkle': to_pupil(puffy(star_pts(4, 0.62, 0.17), 1.0)),
        'Heart': to_pupil(puffy([(x, z + 0.08) for x, z in heart_pts(1.25, 24)], 1.0)),
        'Diamond': None,
    }
    # a cut gem facing front: its table toward the viewer
    d = gem(0.5 * ER, 0.14 * ER, 0.42 * ER, 8, table=0.5)
    for v in d.verts:
        x, y, z = v.co
        v.co = Vector((x, -z - 0.98 * ER, y * 1.15))         # turn the table to face -Y, a little taller than wide
    out['Diamond'] = to_pupil(d)
    return out


def iris():
    """The coloured ring round the pupil: an ellipsoid lens in the eye that shows past the white to about 0.63·ER."""
    return to_pupil(ellipsoid((0, -0.55 * ER, -0.06 * ER), (0.7 * ER, 0.55 * ER, 0.7 * ER), 20, 10))


def lid_edge(name, sx):
    """The lid's edge as seen from the front: z (in ER) at x (in ER) for the eye on side sx (+1: the R eye, at +X).
    'top' lids keep what is above it, 'bottom' lids what is below."""
    if name == 'Sleepy':          # heavy, level: half shut
        return 'top', lambda x: -0.02
    if name == 'Fierce':          # down toward the middle of the face: determined
        return 'top', lambda x: 0.2 + 0.46 * x * sx
    if name == 'Puppy':           # down toward the outside: soft, pleading
        return 'top', lambda x: 0.44 - 0.4 * x * sx
    if name == 'Smiley':          # the cheeks push up: an arch under the pupil
        return 'bottom', lambda x: -0.1 - 0.62 * x * x
    raise KeyError(name)


def lid(name, sx, r=1.035, cols=28, rows=6, back=180.0):
    """An eyelid: the eye's sphere at r·ER from the top (or bottom) pole down to the edge, wrapping back past the
    eye's equator so no white shows behind it; the edge is rolled (a tube)."""
    kind, zf = lid_edge(name, sx)
    rr = r * ER
    bm = bmesh.new()

    def P(th, ps):
        return Vector((rr * math.sin(th) * math.sin(ps), -rr * math.sin(th) * math.cos(ps), rr * math.cos(th)))

    def edge_theta(ps):
        f = lambda th: P(th, ps).z / ER - zf(P(th, ps).x / ER)
        a, b = 0.0, math.pi
        for _ in range(50):
            m = (a + b) / 2
            if f(m) > 0:
                a = m
            else:
                b = m
        return (a + b) / 2
    pss = [R(-back + 2 * back * j / cols) for j in range(cols + 1)]
    edge = [edge_theta(ps) for ps in pss]
    grid = []
    pole = bm.verts.new((0, 0, rr if kind == 'top' else -rr))
    for i in range(1, rows + 1):
        t = i / rows
        row = []
        for ps, te in zip(pss, edge):
            th = te * t if kind == 'top' else math.pi - (math.pi - te) * t
            row.append(bm.verts.new(P(th, ps)))
        grid.append(row)
    for j in range(cols):
        f = bm.faces.new((pole, grid[0][j], grid[0][j + 1]) if kind == 'top' else (pole, grid[0][j + 1], grid[0][j]))
        f.smooth = True
    for i in range(rows - 1):
        for j in range(cols):
            A, B = grid[i], grid[i + 1]
            f = bm.faces.new((A[j], B[j], B[j + 1], A[j + 1]) if kind == 'top' else (A[j], A[j + 1], B[j + 1], B[j]))
            f.smooth = True
    bmesh.ops.remove_doubles(bm, verts=bm.verts[:], dist=1e-6)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    c = bm.faces[len(bm.faces) // 2].calc_center_median()
    if bm.faces[len(bm.faces) // 2].normal.dot(c) < 0:
        bmesh.ops.reverse_faces(bm, faces=bm.faces[:])
    rim = [P(te, ps) * 1.0 for ps, te in zip(pss, edge)]
    return bm, rim


def lashes(sx, n=3):
    """Three little curled lashes at the top outer edge of the eye (Sendling_Dark)."""
    out = []
    for k in range(n):
        ps = R(sx * (28 + 22 * k))
        th = R(38 + 6 * k)
        base = Vector((math.sin(th) * math.sin(ps), -math.sin(th) * math.cos(ps), math.cos(th))) * ER * 0.99
        outv = base.normalized()
        up = Vector((sx * 0.45, -0.2, 1.0)).normalized()
        pts = [base, base + outv * 0.12 * ER + up * 0.1 * ER, base + outv * 0.18 * ER + up * 0.3 * ER + Vector((sx * 0.06 * ER, 0, 0))]
        out.append(tube(pts, [0.05 * ER, 0.04 * ER, 0.015 * ER], 6))
    return out


def build_eye_kit():
    reset()
    root = empty('SendlingEyes', None, size=0.3)
    s = std()
    pupil_m = s['pupil']
    lid_m = M('Tint_Primary', SL.TINTS['Tint_Primary'], rough=0.34)       # the hull's own material and colour
    dark = M('Sendling_Dark', '#2a1846', rough=0.45)
    iris_m = M('Eye_Iris', '#2f7df6', rough=0.16)
    nodes = []
    for name, bm in pupil_shapes().items():
        nodes.append(MB().add(bm, pupil_m).obj(f'Pupil_{name}', root))
    nodes.append(MB().add(iris(), iris_m).obj('Iris', root))
    for name in ('Sleepy', 'Fierce', 'Puppy', 'Smiley'):
        for side, sx in (('L', -1), ('R', 1)):
            bm, rim = lid(name, sx)
            mb = MB().add(bm, lid_m)
            mb.add(tube(rim, 0.07 * ER, 6, caps='round'), lid_m)
            nodes.append(mb.obj(f'Lid_{name}_{side}', root))
    for side, sx in (('L', -1), ('R', 1)):
        mb = MB()
        for t in lashes(sx):
            mb.add(t, dark)
        nodes.append(mb.obj(f'Lash_Flutter_{side}', root))
    export_glb(EYES_GLB)
    tri = tris_of(tree(root))
    print(f'BUILT eye kit: {len(nodes)} nodes, {tri} tris, {os.path.getsize(EYES_GLB)} bytes', flush=True)
    return root


def looks_data():
    shapes = [dict(id=i, name=n, min=lo, max=hi, pupil=f'Pupil_{p}', lids=(f'Lid_{l}' if l else None), lashes=(f'Lash_{a}' if a else None))
              for i, (lo, hi, n, p, l, a) in enumerate(EYE_SHAPES)]
    cols = [dict(id=i, name=n, min=lo, max=hi, iris=c, glow=g, metal=m) for i, (lo, hi, n, c, g, m) in enumerate(EYE_COLOURS)]
    return {
        'version': 1,
        'about': ("A Sendling's traits made visible on the one avatar model (models/meta/sendling.glb), with no model per "
                  "Sendling. Tint packs recolour the Tint_* materials. Eye Shape (trait 4) and Eye Colour (trait 5), each "
                  "0..99, pick a band; out-of-range values clamp to 0..99. The eye kit (eyeKit) holds every shape at "
                  "identity: swap a band's pupil geometry into Pupil_L and Pupil_R (keep their Eye_Pupil material), add a "
                  "clone of Iris under each Pupil node for a band with an iris (its Eye_Iris material set to the band's "
                  "colour, emissive for glow), and add the band's Lid_<Shape>_L / _R and Lash_<Shape>_L / _R under Eye_L / "
                  "Eye_R (the lids' Tint_Primary takes the pack's primary colour). Everything then blinks and looks with "
                  "the rig's own clips. Written by game/assets-src/blender/wardrobe/looks.py; see "
                  "game/assets-src/sendlings/TRAITS.md."),
        'model': 'models/meta/sendling.glb',
        'eyeKit': 'models/meta/sendling-eyes.glb',
        'eyeKitRoot': 'SendlingEyes',
        'tints': ['Tint_Primary', 'Tint_Secondary', 'Tint_Accent'],
        'tintPacks': [dict(id=i, name=n, Tint_Primary=p, Tint_Secondary=s, Tint_Accent=a) for i, n, p, s, a in TINT_PACKS],
        'eyeShape': dict(trait=4, name='Eye Shape', bands=shapes),
        'eyeColour': dict(trait=5, name='Eye Colour', pupil='#101a06', bands=cols),
        'attach': {'head': 'Attach_Head', 'eyes': 'Attach_Face', 'face': 'Attach_Face', 'body': 'Attach_Body',
                   'hand': ['Attach_Hand_R', 'Attach_Hand_L'], 'handLeft': 'Attach_Hand_L', 'pet': 'Attach_Pet',
                   'backdrop': 'Attach_Backdrop'},
    }


def write_json():
    os.makedirs(os.path.dirname(LOOKS_JSON), exist_ok=True)
    with open(LOOKS_JSON, 'w') as fh:
        json.dump(looks_data(), fh, indent=1)
        fh.write('\n')
    print('WROTE', LOOKS_JSON, flush=True)


def band_of(table, v):
    v = max(0, min(99, int(v)))
    for row in table:
        if row[0] <= v <= row[1]:
            return row
    raise ValueError(v)


def build():
    build_eye_kit()
    write_json()
