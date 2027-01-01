# The wardrobe's kit: the Sendling's fit (where each slot's empty is and the hull's surface around it), the toy
# palette, the six tier finishes, the shared shapes every slot template is made of, and an item's life (start,
# moving parts, the cosmic sparkle, export, build record, icon). Built on the characters' toykit (../chars), so a
# wardrobe item is made of the same parts, materials and stage as Sendy, the cast and Season Hall's items.
#
# Axes are Blender's (Z up, the Sendling looks down -Y, +X is the viewer's right when it faces the camera); the
# export turns them into glTF Y-up facing +Z. Every item's origin is its empty: its root is parented to the
# Sendling's Attach_* empty with an identity transform, as Season Hall's items are.
#   head      Attach_Head      the brim line, where the head is 0.30 wide (the tip of the head is 0.218 above it)
#   eyes      Attach_Face      the front of the eyes (eye centres at x ±0.245, 0.164 behind it, radius 0.228)
#   face      Attach_Face      the same point; beards, ears and earrings reach out from it
#   body      Attach_Body      the hull's axis at the waist (0.936 above the ground, radius 0.52)
#   hand      Attach_Hand_R    inside the right mitten, upright (either hand: Attach_Hand_L takes the same model)
#   handLeft  Attach_Hand_L    inside the left mitten, upright
#   pet       Attach_Pet       a ground spot left of the Sendling and a little behind it (on the root)
#   backdrop  Attach_Backdrop  a ground spot 1.05 behind the Sendling (on the root)
#   back      Attach_Back      the middle of the hull's back, on its surface: a piece stands off it toward +Y
#   feet      Attach_Body      shoes: a part on each leg's hip pivot (Leg_L / Leg_R), which the game hangs on the legs
import sys, os, math, json, hashlib
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.normpath(os.path.join(HERE, '..', 'chars')))
from toykit import *                                    # noqa: F401,F403 (the kit's parts, Rig, clip, stage...)
import toykit as TK
import sendling as SL

REPO = os.path.normpath(os.path.join(GAME, '..'))
OUT_MODELS = os.path.join(GAME, 'public', 'models', 'wardrobe')
OUT_ICONS = os.path.join(GAME, 'public', 'img', 'wardrobe')
WWORK = os.environ.get('WARDROBE_WORK') or os.path.join(GAME, 'assets-src', '.build', 'wardrobe')
WRECORDS = os.path.join(WWORK, 'records')
CATALOGUE = os.path.join(REPO, 'lib', 'seeds', 'wardrobe-catalogue.json')
TIERS = ['common', 'uncommon', 'rare', 'epic', 'legendary', 'cosmic']
ATTACH = {'head': 'Attach_Head', 'eyes': 'Attach_Face', 'face': 'Attach_Face', 'body': 'Attach_Body', 'hand': 'Attach_Hand_R',
          'handLeft': 'Attach_Hand_L', 'pet': 'Attach_Pet', 'backdrop': 'Attach_Backdrop', 'feet': 'Attach_Body', 'back': 'Attach_Back'}
BUDGET = {'pet': 3000, 'back': 3600, 'backdrop': 4500, 'body': 3200, 'feet': 3000}  # triangles; every other slot 2500 (a body
                                                        # piece's seat and flush rows: t_body.py; shoes are two)
IDLE = 4.0                                             # every moving item's Idle loop; each motion divides it


def catalogue():
    with open(CATALOGUE) as fh:
        return json.load(fh)['fits']


_slab = TK.slab


def slab(pts2, depth=0.1, bevel=0.0, segs=1, smooth=True):
    """toykit's slab, smooth-shaded with one bevel segment by default: shared vertices keep the files light
    and the toy shapes read puffy."""
    return _slab(pts2, depth, bevel=bevel, segs=segs, smooth=smooth)


# ---------------------------------------------------------------- the Sendling's fit
Z0, HB, RB, PROF = SL.Z0, SL.HB, SL.RB, SL.PROF
FIT = SL.FIT
HEAD_Z = FIT['head'][2]                  # 1.582
TOP_Z = Z0 + HB                          # 1.8: the tip of the hull
EYE_Z, EX, ER = SL.EYE_Z, SL.EYE_DX, SL.EYE_R
FACE_Y = FIT['face_y']
BODY_Z = FIT['body_z']
EYE_Y = SL.FRONT(EX, EYE_Z) + ER * 0.72 * (1 - 0.18)     # the eye centres' y (the face point is ER*0.72 in front)
MOUTH_Z = EYE_Z - 1.3 * ER               # the grin's top edge; it is 0.27 wide each side and 0.24 deep
SHOULDER_Z = Z0 + 0.36 * HB              # where the arms come out of the hull (0.878)
BAND_Z = Z0 + 0.2 * HB                   # the accent band round the belly (0.648)


def hull_r(z):
    """The hull's radius at world height z (0 below the bottom and above the tip)."""
    if z <= Z0 or z >= TOP_Z:
        return 0.0
    return prof_r(PROF, z - Z0)


def on_hull(phi, z, off=0.0):
    """The point at angle phi (degrees from the front, -Y, toward +X) and world height z, off outside the hull."""
    r = hull_r(z) + off
    a = R(phi)
    return Vector((r * math.sin(a), -r * math.cos(a), z))


def hull_normal(phi, z):
    """The hull's outward normal at (phi, z)."""
    dz = 0.004
    dr = (hull_r(z + dz) - hull_r(z - dz)) / (2 * dz)
    a = R(phi)
    n = Vector((math.sin(a), -math.cos(a), -dr))
    return n.normalized()


def lerp_tab(tab, x):
    """Piecewise-linear lookup in [(x, v), ...]."""
    if x <= tab[0][0]:
        return tab[0][1]
    for (x0, v0), (x1, v1) in zip(tab, tab[1:]):
        if x <= x1:
            t = (x - x0) / (x1 - x0) if x1 > x0 else 1.0
            return v0 + (v1 - v0) * t
    return tab[-1][1]


# ---------------------------------------------------------------- palette (sRGB hex; a key names its materials)
C = {
    'red': '#ff4d5a', 'cherry': '#e0244f', 'scarlet': '#ff3b30', 'maroon': '#8a1c33', 'pink': '#ff7ab8', 'rose': '#ff9ad5',
    'blush': '#ffc4e3', 'magenta': '#ff2bd6', 'hotpink': '#ff4fa3', 'coral': '#ff7a6b', 'salmon': '#ffa48a',
    'orange': '#ff8a3d', 'tangerine': '#ff6a1a', 'peach': '#ffc29a', 'yellow': '#ffd23a', 'lemon': '#ffe680', 'butter': '#fff0a8',
    'cream': '#fff3d6', 'paper': '#fff8e6', 'white': '#f6f8ff', 'snow': '#eef6ff',
    'lime': '#9ee81f', 'lime2': '#c6f000', 'green': '#3ddc5a', 'leaf': '#2fb65a', 'mint': '#5fe3b0', 'teal': '#1f9a8f',
    'olive': '#7d8f2e', 'forest': '#1e6b3a', 'sage': '#9cc9a2', 'jade': '#18b884',
    'cyan': '#00e5ff', 'aqua': '#5ff0ff', 'sky': '#8fd8ff', 'blue': '#3d6fc4', 'royal': '#2f5bff', 'cobalt': '#2443b8',
    'navy': '#1f2f6b', 'denim': '#3f5f9e', 'denimL': '#7d9ccf', 'indigo': '#3a2f8f', 'ice': '#d8f4ff',
    'violet': '#a45cff', 'purple': '#6a48c4', 'grape': '#8e4dff', 'lavender': '#c6b6ff', 'plum': '#5a2a6e',
    'brown': '#8a5a2b', 'cocoa': '#5a3218', 'tan': '#d8a86a', 'kraft': '#c8955a', 'straw': '#e8c46a', 'wood': '#b07a42',
    'woodD': '#7a4f2a', 'sand': '#e9d29a', 'caramel': '#c77d2e', 'chocolate': '#6b3a1e',
    'black': '#24202e', 'ink': '#1f1238', 'charcoal': '#3a3646', 'grey': '#8d98ad', 'greyL': '#c3cad8', 'silver': '#d9e0ec',
    'steel': '#aab4c8', 'gunmetal': '#5c6580',
    'gold': '#ffb340', 'goldL': '#ffd27a', 'brass': '#d9a441', 'bronze': '#c87a3a', 'copper': '#d9774a',
    'dia': '#9fe0ff', 'ruby': '#ff2b6a', 'emerald': '#2ee08a', 'sapphire': '#3d7bff', 'amethyst': '#b45cff',
    'pupil': '#101a06', 'tongue': '#ff6b9a',
}


def hexof(col):
    return C.get(col, col)


def cname(col):
    if col in C:
        return col[:1].upper() + col[1:]
    return col.lstrip('#').lower()


# ---------------------------------------------------------------- stuff (what a part is made of)
# prefix, roughness, metallic, emission strength (None: none), alpha
STUFF = {
    'felt': ('Felt', 0.92, 0.0, None, 1.0), 'paper': ('Paper', 0.82, 0.0, None, 1.0), 'card': ('Card', 0.78, 0.0, None, 1.0),
    'yarn': ('Yarn', 0.96, 0.0, None, 1.0), 'cloth': ('Cloth', 0.7, 0.0, None, 1.0), 'fur': ('Fur', 1.0, 0.0, None, 1.0),
    'cotton': ('Cotton', 0.98, 0.0, None, 1.0), 'foam': ('Foam', 0.72, 0.0, None, 1.0), 'rubber': ('Rubber', 0.5, 0.0, None, 1.0),
    'plastic': ('Plastic', 0.4, 0.0, None, 1.0), 'gloss': ('Gloss', 0.18, 0.0, None, 1.0), 'satin': ('Satin', 0.3, 0.15, None, 1.0),
    'wood': ('Wood', 0.62, 0.0, None, 1.0), 'ceramic': ('Ceramic', 0.14, 0.0, None, 1.0), 'straw': ('Straw', 0.85, 0.0, None, 1.0),
    'tin': ('Metal', 0.32, 0.4, None, 1.0), 'chrome': ('Metal', 0.14, 0.45, None, 1.0), 'gold': ('Metal', 0.2, 0.45, None, 1.0),
    'glass': ('Glass', 0.05, 0.0, None, 0.38), 'tinted': ('Glass', 0.08, 0.0, None, 0.78), 'jelly': ('Glass', 0.12, 0.0, 0.25, 0.7),
    'gem': ('Gem', 0.06, 0.0, 0.5, 1.0), 'neon': ('Neon', 0.5, 0.0, 1.6, 1.0), 'glow': ('Neon', 0.3, 0.0, 0.7, 1.0),
    'holo': ('Neon', 0.16, 0.2, 0.32, 1.0),
}
SUFFIX = {'chrome': 'Chrome', 'gold': '', 'tin': '', 'tinted': 'Tint', 'jelly': 'Jelly', 'glow': 'Glow', 'holo': 'Holo'}


def mat_(stuff, col, strength=None):
    """The material for col made of stuff: <Prefix>_<Colour>[<Kind>] (Neon_ glows, Glass_ is see-through)."""
    pre, rough, metal, emit, alpha = STUFF[stuff]
    name = f'{pre}_{cname(col)}{SUFFIX.get(stuff, "")}'
    if strength is not None and emit is not None and abs(strength - emit) > 1e-6:
        name += f'{int(round(strength * 10))}'
        emit = strength
    hx = hexof(col)
    if emit is not None:
        return M(name, hx, rough=rough, metal=metal, emit=hx, emit_str=emit, alpha=alpha)
    return M(name, hx, rough=rough, metal=metal, alpha=alpha)


class Finish:
    """A tier's finish. main/second are the item's own stuff (the recipe's, else the tier's); trim, jewel and
    glow rise with the tier: common felt and paper, uncommon card and matte plastic, rare glossy plastic and tin,
    epic gloss with neon trims, legendary gloss with gold and gems, cosmic holo with neon, gems and sparkles."""
    MAIN = ['felt', 'card', 'plastic', 'gloss', 'gloss', 'holo']
    TRIM = ['felt', 'plastic', 'tin', 'neon', 'gold', 'neon']

    def __init__(self, tier, stuff=None, trim=None):
        self.tier = tier
        self.stuff = stuff or self.MAIN[tier]
        self.trim_stuff = trim or self.TRIM[tier]

    def main(self, col, stuff=None):
        return mat_(stuff or self.stuff, col)

    def trim(self, col, stuff=None):
        st = stuff or self.trim_stuff
        if st == 'gold':
            return mat_('gold', 'gold')
        return mat_(st, col)

    def glow(self, col, strength=None):
        return mat_('neon', col, strength)

    def gem(self, col='dia'):
        return mat_('gem', col)

    def metal(self, col='silver'):
        return mat_('chrome' if self.tier >= 4 else 'tin', col)

    def gold(self):
        return mat_('gold', 'gold')

    def dark(self, col='ink', stuff='plastic'):
        return mat_(stuff, col)

    def glass(self, col='ice', stuff='glass'):
        return mat_(stuff, col)

    @property
    def fancy(self):
        return self.tier >= 3


# ---------------------------------------------------------------- 2D outlines (unit size, centred; (x, z) seen from the front)
def stroke(pts, t):
    """A polyline widened to a closed outline t thick."""
    L, Rr = [], []
    for i, (x, y) in enumerate(pts):
        if i == 0:
            dx, dy = pts[1][0] - x, pts[1][1] - y
        elif i == len(pts) - 1:
            dx, dy = x - pts[i - 1][0], y - pts[i - 1][1]
        else:
            dx, dy = pts[i + 1][0] - pts[i - 1][0], pts[i + 1][1] - pts[i - 1][1]
        l = math.hypot(dx, dy) or 1
        nx, ny = -dy / l * t / 2, dx / l * t / 2
        L.append((x + nx, y + ny)); Rr.append((x - nx, y - ny))
    return L + Rr[::-1]


def S_pts(n=9):
    """Sendy's S as one stroke (the world kit's glyph)."""
    pts = []
    for k in range(n + 1):
        a = R(25 + (270 - 25) * k / n)
        pts.append((0.23 * math.cos(a), 0.23 + 0.23 * math.sin(a)))
    for k in range(1, n + 1):
        a = R(90 - (90 + 155) * k / n)
        pts.append((0.23 * math.cos(a), -0.23 + 0.23 * math.sin(a)))
    return stroke(pts, 0.15)


def tick_pts():
    return stroke([(-0.42, 0.02), (-0.12, -0.3), (0.45, 0.38)], 0.2)


def arrow_pts(L=1.0, t=0.24, head=0.44):
    """An arrow pointing up (+z)."""
    p = [(-t / 2, -L / 2), (t / 2, -L / 2), (t / 2, L / 2 - head), (head * 0.62, L / 2 - head), (0, L / 2), (-head * 0.62, L / 2 - head), (-t / 2, L / 2 - head)]
    return p


def plus_pts(t=0.3):
    a, b = t / 2, 0.5
    return [(-a, -b), (a, -b), (a, -a), (b, -a), (b, a), (a, a), (a, b), (-a, b), (-a, a), (-b, a), (-b, -a), (-a, -a)]


def rrect_pts(w, h, r, n=3):
    r = min(r, w / 2 - 1e-3, h / 2 - 1e-3)
    pts = []
    for cx, cy, a0 in ((w / 2 - r, -h / 2 + r, 270), (w / 2 - r, h / 2 - r, 0), (-w / 2 + r, h / 2 - r, 90), (-w / 2 + r, -h / 2 + r, 180)):
        for k in range(n + 1):
            a = R(a0 + 90 * k / n)
            pts.append((cx + r * math.cos(a), cy + r * math.sin(a)))
    return pts


def poly_pts(n, r=0.5, rot=90.0):
    return [(r * math.cos(R(rot + 360 * k / n)), r * math.sin(R(rot + 360 * k / n))) for k in range(n)]


def diamond_pts(w=0.7, h=1.0):
    """The Send diamond's outline: a flat top, a pointed bottom."""
    return [(0, -h / 2), (w / 2, h * 0.12), (w * 0.3, h / 2 - 0.02), (-w * 0.3, h / 2 - 0.02), (-w / 2, h * 0.12)]


def flower_pts(n=5, r=0.5, k=0.42, m=3):
    pts = []
    N = n * 2 * m
    for i in range(N):
        a = 2 * math.pi * i / N
        rr = r * (k + (1 - k) * abs(math.cos(n * a / 2)))
        pts.append((rr * math.cos(a + R(90)), rr * math.sin(a + R(90))))
    return pts


def cloud_pts(w=1.0, h=0.6, n=28):
    pts = []
    for i in range(n):
        a = 2 * math.pi * i / n
        bump = 1 + 0.12 * math.cos(5 * a) if math.sin(a) > -0.2 else 1.0
        pts.append((0.5 * w * math.cos(a) * bump, 0.5 * h * math.sin(a) * bump))
    return pts


def scale_pts(pts, s, dx=0.0, dz=0.0):
    sx, sz = (s, s) if isinstance(s, (int, float)) else s
    return [(x * sx + dx, z * sz + dz) for x, z in pts]


def mirror_pts(pts):
    return [(-x, z) for x, z in reversed(pts)]


GLYPHS = {
    'star': lambda: star_pts(5, 0.5, 0.22), 'star4': lambda: star_pts(4, 0.5, 0.16), 'bolt': lambda: bolt_pts(1.0),
    'heart': lambda: heart_pts(1.25), 'diamond': diamond_pts, 'S': S_pts, 'tick': tick_pts, 'arrow': arrow_pts,
    'plus': plus_pts, 'hex': lambda: poly_pts(6, 0.5, 90), 'circle': lambda: circle_pts(0.5, 14), 'flower': lambda: flower_pts(5, 0.5, 0.42, 1),
    'cloud': lambda: cloud_pts(1.0, 0.6, 16), 'square': lambda: rrect_pts(0.9, 0.9, 0.12, 2),
}


def glyph(kind):
    return GLYPHS[kind]() if isinstance(kind, str) else kind


# ---------------------------------------------------------------- shapes on the hull
def wrap_slab(pts2, depth, phi, z, size, off, bevel=0.0, rot=0.0, segs=1, smooth=None):
    """A flat shape (x, z outline) laid onto the hull at (phi, z) like a sticker: its outline follows the hull
    (x wraps round it, z follows its height) and it stands depth proud of the surface at off. Built in the
    Sendling's space; the caller places it relative to an empty."""
    sx, sz = (size, size) if isinstance(size, (int, float)) else size
    c, s = math.cos(R(rot)), math.sin(R(rot))
    pts = [((x * c - y * s) * sx, (x * s + y * c) * sz) for x, y in pts2]
    bm = slab(pts, depth, bevel=bevel, segs=segs, smooth=(bevel > 0) if smooth is None else smooth)
    r0 = hull_r(z) + off
    for v in bm.verts:
        u, w, h = v.co.x, -v.co.y, v.co.z          # u across, w outward (slab's -Y is its front), h up
        zz = z + h
        rr = hull_r(zz) + off + w + depth / 2
        a = R(phi) + u / max(r0, 0.05)
        v.co = Vector((rr * math.sin(a), -rr * math.cos(a), zz))
    bm.normal_update()
    return bm


def shell(z_lo, z_hi, open_fn=None, off=0.03, cols=24, rows=14, flare=None, top=None, mat_fn=None, wobble=None,
          phi_span=None):
    """A garment or cap: a sheet round the hull from z_lo to z_hi (world), off outside it, leaving the front open
    by open_fn(z) degrees each side (0: closed). flare(t, z) adds to off (t = 0 at the hem, 1 at the top);
    top(phi) lowers the top edge per angle (a collar line); wobble(phi, z) adds a ripple (quilting, fur);
    mat_fn(phi, z) picks a material index per cell (stripes, checks, halves). Returns (bm, edges): edges holds the
    point lists of the hem, the top and the two front edges, for piping."""
    open_fn = open_fn or (lambda z: 0.0)
    flare = flare or (lambda t, z: 0.0)
    wobble = wobble or (lambda p, z: 0.0)
    bm = bmesh.new()
    grid = []
    zs = [z_lo + (z_hi - z_lo) * (i / rows) for i in range(rows + 1)]
    for i, z in enumerate(zs):
        t = i / rows
        o = open_fn(z)
        a0, a1 = (o, 360 - o) if phi_span is None else phi_span
        row = []
        for j in range(cols + 1):
            phi = a0 + (a1 - a0) * j / cols
            zz = z
            if top is not None and i == rows:
                zz = min(z, top(phi))
            elif top is not None:
                zz = z_lo + (min(z_hi, top(phi)) - z_lo) * t
            rr = hull_r(min(max(zz, Z0 + 0.002), TOP_Z - 0.002)) + off + flare(t, zz) + wobble(phi, zz)
            a = R(phi)
            row.append(bm.verts.new((rr * math.sin(a), -rr * math.cos(a), zz)))
        grid.append(row)
    for i in range(rows):
        for j in range(cols):
            f = bm.faces.new((grid[i][j], grid[i][j + 1], grid[i + 1][j + 1], grid[i + 1][j]))
            f.smooth = True
            if mat_fn:
                c = f.calc_center_median()
                phi = (math.degrees(math.atan2(c.x, -c.y)) + 360) % 360
                f.material_index = mat_fn(phi, c.z)
    bmesh.ops.remove_doubles(bm, verts=bm.verts[:], dist=1e-5)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    # outward: the first face's normal should point away from the axis
    f0 = bm.faces[0]
    c = f0.calc_center_median()
    if f0.normal.dot(Vector((c.x, c.y, 0))) < 0:
        bmesh.ops.reverse_faces(bm, faces=bm.faces[:])
    edges = dict(hem=[g.co.copy() for g in grid[0]], top=[g.co.copy() for g in grid[-1]],
                 left=[r[0].co.copy() for r in grid], right=[r[-1].co.copy() for r in grid])
    return bm, edges


def multi_add(mb, bm, mats, M_=None):
    """Add a bmesh whose faces carry material indices into a list of materials, keeping them."""
    for m in mats:
        if m not in mb.mats:
            mb.mats.append(m)
    remap = [mb.mats.index(m) for m in mats]
    for f in bm.faces:
        f.material_index = remap[min(f.material_index, len(remap) - 1)]
    # MB.add sets one material; bypass it: copy faces with their own indices
    Mx = M_ if M_ is not None else Matrix.Identity(4)
    key = lambda v: (round(v.co.x, 5), round(v.co.y, 5), round(v.co.z, 5))
    verts = sorted(bm.verts, key=key)
    order = {v: i for i, v in enumerate(verts)}
    q = lambda c: Vector(round(x, 5) for x in c)
    vmap = {v: mb.bm.verts.new(q(Mx @ v.co)) for v in verts}

    def loop(f):
        ids = [order[v] for v in f.verts]
        k = ids.index(min(ids))
        return ids[k:] + ids[:k]
    for f in sorted(bm.faces, key=loop):
        try:
            nf = mb.bm.faces.new([vmap[verts[i]] for i in loop(f)])
        except ValueError:
            continue
        nf.material_index = f.material_index
        nf.smooth = f.smooth
    bm.free()
    return mb


def front_edge(edges, open_fn, z_from=None):
    """The neckline as one polyline: down the left front edge, across the bottom of the opening, up the right."""
    L = [p for p in edges['left'] if z_from is None or p.z >= z_from]
    Rr = [p for p in edges['right'] if z_from is None or p.z >= z_from]
    return list(reversed(L)) + Rr


def opened(pts, open_fn):
    """Keep the run of an edge where the front is open (the rest is a closed seam, not an edge)."""
    return [p for p in pts if open_fn(p.z) > 0.5]


def neckline(edges, open_fn):
    L = opened(edges['left'], open_fn)
    Rr = opened(edges['right'], open_fn)
    if not L or not Rr:
        return []
    return list(reversed(L)) + Rr


# necklines: the front stays open where the face is (the grin, the blush and the eyes), world z → degrees
# A garment's face opening, as the half-angle from the front by height. The front from the grin up is the face, and
# what is worn there spreads round the cheeks (a moustache's tips, a beard's tufts under the grin, a visor's ends) to
# about 76° each side: a garment stays out of it, its front starting just ahead of the arms.
NECK = {
    'crew': [(0.0, 0.0), (0.42, 0.0), (0.47, 50.0), (0.52, 66.0), (0.6, 72.0), (0.75, 76.0), (0.79, 78.0), (2.0, 78.0)],
    'v': [(0.0, 0.0), (0.38, 0.0), (0.45, 44.0), (0.52, 66.0), (0.6, 72.0), (0.75, 76.0), (0.79, 78.0), (2.0, 78.0)],
    'open': [(0.0, 16.0), (0.42, 18.0), (0.47, 52.0), (0.52, 66.0), (0.6, 72.0), (0.75, 76.0), (0.79, 78.0), (2.0, 78.0)],
    'wide': [(0.0, 0.0), (0.42, 0.0), (0.47, 54.0), (0.52, 68.0), (0.6, 74.0), (0.75, 78.0), (0.79, 80.0), (2.0, 80.0)],
}


def neck(kind):
    tab = NECK[kind]
    return lambda z: lerp_tab(tab, z)


def pipe(mb, pts, r, mtl, segs=6, rel=None, caps='round'):
    """Piping along a polyline (Sendling space; rel is subtracted to make it item-local)."""
    if len(pts) < 2:
        return
    P = [Vector(p) - (rel or Vector()) for p in pts]
    clean = [P[0]]
    for p in P[1:]:
        if (p - clean[-1]).length > 1e-4:
            clean.append(p)
    if len(clean) >= 2:
        mb.add(tube(clean, r, segs, caps=caps), mtl)


def ring_at(mb, z, off, r, mtl, rel, segs=32, rsegs=6, arc=None, a0=0.0):
    """A ring round the hull at world height z (a belt, a band, a hem)."""
    rr = hull_r(z) + off
    if arc is None:
        mb.add(torus(rr, r, segs, rsegs), mtl, loc=(0, 0, z - rel.z))
    else:
        mb.add(torus(rr, r, segs, rsegs, arc=R(arc), a0=R(a0)), mtl, loc=(0, 0, z - rel.z))


def armholes(mb, off, mtl, rel, r=0.11, t=0.018):
    """Rings where the arms leave a garment (the arms come out of the hull at x ±0.51, z 0.878)."""
    for sx in (-1, 1):
        x = sx * (hull_r(SHOULDER_Z) + off)
        mb.add(torus(r, t, 14, 5), mtl, loc=(x - rel.x, -rel.y, SHOULDER_Z - rel.z), rot=(0, R(90), 0))


# ---------------------------------------------------------------- small toy parts
def button(mb, at, r, mtl, n=(0, -1, 0), holes=None):
    """A sewn button facing along n."""
    n = Vector(n).normalized()
    q = Vector((0, 0, 1)).rotation_difference(n)
    mb.add(cyl(r, r * 0.45, seg(12), bevel=r * 0.2), mtl, loc=at, rot=q.to_euler())


def stud(mb, at, r, mtl, segs=10):
    mb.add(sphere(r, seg(segs), seg(segs) // 2), mtl, loc=at)


def eyes_pair(mb, cx, cy, cz, r, dx, white=None, pupil=None, shine=True, look=(0.0, 0.0), sc=(1.0, 0.7, 1.15)):
    """A pet's Sendy-style eyes on a front at y = cy: white, pupil, shine."""
    s = std()
    white = white or s['white']
    pupil = pupil or s['pupil']
    for sx in (-1, 1):
        x = cx + sx * dx
        mb.add(sphere(r, seg(16), seg(8)), white, loc=(x, cy, cz), scale=sc)
        mb.add(sphere(r * 0.55, seg(12), seg(6)), pupil, loc=(x + look[0] * r, cy - r * sc[1] * 0.62, cz + look[1] * r - r * 0.05), scale=(1, 0.7, 1.1))
        if shine:
            mb.add(sphere(r * 0.16, seg(8), seg(4)), s['shine'], loc=(x - sx * r * 0.22 - r * 0.1 * sx, cy - r * sc[1] * 0.95, cz + r * 0.32))


def smile(mb, cx, cy, cz, w, mtl, k=0.5, t=None):
    """A little curved smile (a tube arc) on a front facing -Y."""
    t = t or w * 0.12
    pts = [Vector((cx + w * (i / 8 - 0.5), cy, cz - k * w * 0.5 * math.sin(math.pi * i / 8))) for i in range(9)]
    mb.add(tube(pts, t, 6), mtl)


def blush(mb, cx, cy, cz, dx, r):
    s = std()
    for sx in (-1, 1):
        mb.add(sphere(1.0, seg(10), seg(5)), s['blush'], loc=(cx + sx * dx, cy, cz), scale=(r, r * 0.3, r * 0.62))


# ---------------------------------------------------------------- an item's life
class Item:
    """One wardrobe item while it is built: its rig (root Wardrobe_<id>), its finish, its moving parts."""
    def __init__(self, it, stuff=None, trim=None):
        reset()
        self.it = it
        self.id = it['id']
        self.slot = it['slot']
        self.tier = it['tier']
        self.root_name = f'Wardrobe_{self.id}'
        self.rig = Rig(self.root_name, 'item')
        self.F = Finish(self.tier, stuff, trim)
        self.parts = 0
        self.view = None
        self.center = None

    def node(self, mb, name='Main', loc=(0, 0, 0), rot=(0, 0, 0), scale=(1, 1, 1), parent=None):
        ob = mb.obj(f'{self.root_name}_{name}', parent or self.rig.root, loc, rot, scale)
        return ob

    def mover(self, mb, name, loc=(0, 0, 0), rot=(0, 0, 0), fn=None):
        """A moving part: fn(u, base) returns (location offset, rotation quaternion, scale factor) at u of Idle."""
        ob = mb.obj(f'{self.root_name}_{name}', self.rig.root, loc, rot)
        self.rig.add(name, ob)

        def hook(rig_, p, g):
            u = p.get('_u', 0.0)
            l, q, s = rig_.base[name]
            dl, dq, ds = fn(u)
            ob_ = rig_.n[name]
            ob_.location = l + Vector(dl)
            ob_.rotation_quaternion = q @ dq
            ob_.scale = (s[0] * ds[0], s[1] * ds[1], s[2] * ds[2])
        self.rig.hooks.append(hook)
        return ob


def still(u):
    return ((0, 0, 0), Quaternion(), (1, 1, 1))


def bob(amp=0.03, k=2, ph=0.0, roll=0.0, yaw=0.0, sq=0.0):
    """Hover: up and down k times per Idle, with a little roll / yaw sway and squash."""
    def f(u):
        w = wave(u, k, ph)
        q = Euler((0, R(roll * wave(u, k, ph + 0.25)), R(yaw * wave(u, max(1, k // 2), ph)))).to_quaternion()
        return ((0, 0, amp * w), q, (1 + sq * w * 0.5, 1 + sq * w * 0.5, 1 - sq * w))
    return f


def hop(h=0.06, k=4, sq=0.12):
    def f(u):
        b = bounce(u, k)
        return ((0, 0, h * b), Quaternion(), (1 + sq * (0.5 - b) * 0.6, 1 + sq * (0.5 - b) * 0.6, 1 - sq * (0.5 - b)))
    return f


def spin(axis=(0, 0, 1), turns=1, bob_=0.0, k=2):
    def f(u):
        return ((0, 0, bob_ * wave(u, k)), Quaternion(axis, 2 * math.pi * turns * u), (1, 1, 1))
    return f


def sway(axis=(0, 1, 0), deg=8.0, k=2, ph=0.0):
    def f(u):
        return ((0, 0, 0), Quaternion(axis, R(deg) * wave(u, k, ph)), (1, 1, 1))
    return f


def pulse(amp=0.08, k=4):
    def f(u):
        s = 1 + amp * wave(u, k)
        return ((0, 0, 0), Quaternion(), (s, s, s))
    return f


def flap_pair(item, build, pivot, flap=14, k=4, spread=0.0, name='Wing'):
    """Two wings hinged at pivot (x, y, z) and its mirror, flapping k times per Idle; build(mb, sx) draws one."""
    for side, sx in (('L', -1), ('R', 1)):
        mb = MB()
        build(mb, sx)

        def fn(u, sx=sx):
            a = flap * (0.5 + 0.5 * wave(u, k))
            return ((0, 0, 0), Quaternion((0, 0, 1), R(sx * a)) @ Quaternion((0, 1, 0), R(-sx * a * 0.35)), (1, 1, 1))
        item.mover(mb, f'{name}_{side}', (sx * pivot[0], pivot[1], pivot[2]), (0, 0, R(-sx * spread)), fn)


def sparkles(item, center, radius, n=4, cols=('white', 'magenta', 'cyan', 'lemon'), size=0.045, tilt=12.0, height=0.0):
    """The cosmic tier's mark: little four-point stars orbiting the item once per Idle."""
    mb = MB()
    for i in range(n):
        a = 2 * math.pi * i / n
        zz = height * math.sin(2 * a)
        s = size * (1.0 if i % 2 == 0 else 0.7)
        mb.add(slab(star_pts(4, s, s * 0.28), s * 0.35, bevel=s * 0.08), mat_('neon', cols[i % len(cols)], 2.2),
               loc=(radius * math.cos(a), radius * math.sin(a), zz), rot=(R(90), 0, a + R(90)))
    item.mover(mb, 'Sparkle', center, (R(tilt), 0, 0), spin(turns=1))


def tris_of_root(root):
    return tris_of(tree(root))


def finish_item(item, view=None, budget=None):
    """Rest pose, the Idle clip (when something moves), the budget check, the GLB, the record and the icon."""
    rig = item.rig
    rig.capture()
    if rig.hooks:
        clip(rig, 'Idle', IDLE, lambda u: {})
    rig.rest()
    objs = tree(rig.root)
    t = tris_of(objs)
    lo, hi = bounds(objs)
    budget = budget or BUDGET.get(item.slot, 2500)
    if t > budget:
        raise SystemExit(f'{item.id}: {t} triangles is over the {budget} budget')
    path = os.path.join(OUT_MODELS, f'{item.id}.glb')
    export_glb(path)
    rec = dict(id=item.id, name=item.it['name'], slot=item.slot, tier=item.tier, attach=ATTACH[item.slot],
               root=rig.root.name, file=f'models/wardrobe/{item.id}.glb', tris=t, budget=budget,
               bbox=[[round(v, 3) for v in (lo.x, lo.z, -hi.y)], [round(v, 3) for v in (hi.x, hi.z, -lo.y)]],
               nodes=sorted(o.name for o in objs), clips=sorted(rig.clips), bytes=os.path.getsize(path),
               materials=sorted({m.name for o in objs if o.type == 'MESH' for m in o.data.materials}))
    rec['icon'] = icon(item, view)
    os.makedirs(WRECORDS, exist_ok=True)
    with open(os.path.join(WRECORDS, f'{item.id}.json'), 'w') as fh:
        json.dump(rec, fh, indent=1, sort_keys=True)
    print(f'BUILT {item.id} {item.slot} t{item.tier} {item.it["name"]}: {t} tris, {rec["bytes"]} bytes', flush=True)
    return rec


ICON_VIEW = {'head': (24, 14), 'eyes': (18, 4), 'face': (24, 4), 'body': (205, 8), 'hand': (22, 6), 'handLeft': (-22, 6),
             'pet': (28, 8), 'backdrop': (0, 4), 'feet': (35, 16), 'back': (200, 8)}


GHOST_AT = {'head': (0.0, 0.0, HEAD_Z), 'eyes': (0.0, FACE_Y, EYE_Z), 'face': (0.0, FACE_Y, EYE_Z), 'body': (0.0, 0.0, BODY_Z),
            'back': (0.0, FIT['back_y'], FIT['back_z'])}


def ghost(item):
    """A neutral Sendling (hull and eye whites, matte) under a head, eyes, face or body item's icon, so a hat
    or a beard reads as worn. Only in the icon: it is made after the export and removed after the render."""
    at = Vector(GHOST_AT[item.slot])
    body = M('Ghost_Hull', '#8a85a3', rough=0.7)
    eye = M('Ghost_Eye', '#d9d6e6', rough=0.5)
    mb = MB().add(lathe(PROF, 40), body, loc=(0, 0, Z0))
    for sx in (-1, 1):
        mb.add(sphere(ER, 20, 10), eye, loc=(sx * EX, EYE_Y, EYE_Z), scale=(1.0, 0.72, 1.12))
    ob = mb.obj('Ghost', item.rig.root, loc=-at)
    return ob


def icon(item, view=None):
    yaw, pitch = view or item.view or ICON_VIEW[item.slot]
    cam, fl = stage()
    fl.data.energy = 0
    sp = [o for o in tree(item.rig.root) if o.name.endswith('_Sparkle')]
    for o in sp:
        o.hide_render = True                    # the icon frames the item, not its orbit (bounds() skips hidden)
    box_ = posed_box(item.rig, {}, yaw, pitch)
    for o in sp:
        o.hide_render = False
    gh = ghost(item) if item.slot in GHOST_AT else None
    fr = Framer(item.rig.root, [box_], margin=1.12 if gh is None else 1.2, yaw=yaw, pitch=pitch)
    fr.on(cam)
    path = os.path.join(OUT_ICONS, f'{item.id}.png')
    TK.WORK = WWORK
    sprite(path, 128, over=4)
    fr.off()
    if gh is not None:
        me = gh.data
        bpy.data.objects.remove(gh)
        bpy.data.meshes.remove(me)
    return f'img/wardrobe/{item.id}.png'
