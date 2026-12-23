# The world builder's toy kit: Sendy's palette and materials, the mesh primitives every part is
# made of, and the finish (join, budget, Idle clip, GLB export). Run inside Blender 4.3.
#
# Coordinates: everything a part or landmarks.json says is in glTF axes (x right, y up, z toward
# the front, metres); the kit converts to Blender's (x, -z, y) when it makes a mesh, so a door
# built facing +z faces +Z in the exported GLB.
#
# mat()/hexc() are build_sendy.py's (~/Desktop/Sendy3D/model), so a landmark's lime is Sendy's lime.
import bpy, bmesh, math, os, json, struct
from mathutils import Vector, Matrix

# ---------------------------------------------------------------- palette (sRGB hex)
PAL = {
    # Sendy and Send energy
    "lime": "#9ee81f", "lime2": "#c6f000", "limeD": "#7bc400", "limeL": "#c6ff5e", "limeDark": "#2b5209",
    # reward, safety, ETH
    "gold": "#ffb340", "goldL": "#ffd27a", "goldD": "#e07b00", "brass": "#d99a2b",
    "dia": "#9fe0ff", "diaL": "#d8f4ff", "diaD": "#2a7fb0", "eth": "#8ea6ff", "ethD": "#3c4fb0",
    # ink and night neon
    "ink": "#1f1238", "inkG": "#22261b", "ink2": "#2c3224", "night": "#05030e",
    "magenta": "#ff2bd6", "cyan": "#00e5ff", "pink": "#ff7bd5", "pinkD": "#c2408f", "orange": "#ff8a3d",
    "red": "#ff5d5d", "redD": "#c23b3b", "violet": "#a45cff", "purple": "#6a48c4", "purpleD": "#3b2a6e", "plum": "#8a3f9e",
    # stone, metal, timber, plaster
    "obsid": "#232633", "slate": "#454c63", "slateD": "#2b3042", "marble": "#e9e3f2", "stone": "#a59fb6",
    "stoneL": "#cfc8dc", "stoneD": "#6c6680", "warm": "#cdb894", "warmL": "#e6d3ad",
    "steel": "#8d98ad", "steelD": "#525b70", "iron": "#3a3f4c", "copper": "#c87a4a",
    "wood": "#a5683a", "woodL": "#c98a52", "woodD": "#6d4227",
    "plaster": "#f2e4c4", "cream": "#fff3d6", "white": "#f4f7ff", "paper": "#fff8e6",
    "roofR": "#c74a45", "roofB": "#3d6fc4", "roofT": "#22897d", "roofP": "#6b46b8",
    "teal": "#1f9a8f", "tealL": "#3fcab5", "jade": "#3fae8a", "green": "#3f8f3a", "greenL": "#6dbb3c",
    "water": "#3fb7d9", "waterL": "#8de3f5",
    # the Frontier
    "adobe": "#d39868", "adobeD": "#b47a4e", "sand": "#e8b18a", "tin": "#a9b4c8", "rock": "#b9705a",
    # faces (Sendy's)
    "eyeWhite": "#ffffff", "pupil": "#101a06", "blush": "#ff7ab8", "mouthInner": "#101a06",
    # the data pillar's faces, which the client paints with lime digital rain
    "rain": "#9ee81f",
}
# the five function families of art/style.js: the plinth's rim light
FAMILY = {"trade": "#c6f000", "grow": "#ffb340", "hold": "#9fe0ff", "town": "#ff7bd5", "play": "#ff8a3d"}
# the tile tops (STYLE.md §6), in toy tones
GROUND = {"forge": "#46505c", "kingdom": "#74ad48", "valley": "#93c83f", "frontier": "#e8b18a", "town": "#262a30", "sendlings": "#7d6fae"}


def hexc(h):
    h = h.lstrip('#')
    srgb = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple(((c / 12.92) if c <= 0.04045 else (((c + 0.055) / 1.055) ** 2.4)) for c in srgb)


def mat(name, rgb, rough=0.42, metal=0.0, emit=None, emit_str=1.0, alpha=1.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (*rgb, 1.0)
    b.inputs["Roughness"].default_value = rough
    b.inputs["Metallic"].default_value = metal
    if emit:
        b.inputs["Emission Color"].default_value = (*emit, 1.0)
        b.inputs["Emission Strength"].default_value = emit_str
    if alpha < 1.0:
        b.inputs["Alpha"].default_value = alpha
        m.blend_method = 'BLEND'
    return m


def _cap(k):
    return k[:1].upper() + k[1:]


_M = {}
def M(key):
    """A material from a colour key: "gold" → Toy_Gold, "neon:lime" → Neon_Lime (emissive, the client's
    bloom picks Neon_* out), "glass:dia" → Glass_Dia (alpha), "gem:eth" → Gem_Eth (glossy, a faint glow),
    "#a1b2c3" → Toy_a1b2c3. Every material is flat colour, no textures."""
    if key in _M:
        return _M[key]
    kind, _, col = key.partition(':') if ':' in key else ('toy', '', key)
    if kind == 'rim':             # a plinth's rim light: Neon_Rim_<Family>, so the client can find and light it
        rgb = hexc(FAMILY[col])
        m = mat("Neon_Rim_" + _cap(col), rgb, rough=0.5, emit=rgb, emit_str=1.6)
        m.use_backface_culling = True
        _M[key] = m
        return m
    hx = col if col.startswith('#') else PAL[col]
    nm = col.lstrip('#') if col.startswith('#') else _cap(col)
    rgb = hexc(hx)
    if kind == 'neon' and col == 'rain':     # dark glass that glows lime: the client paints rain over it
        m = mat("Neon_Rain", hexc("#0b1a08"), rough=0.2, emit=rgb, emit_str=0.5)
    elif kind == 'neon':
        m = mat("Neon_" + nm, rgb, rough=0.5, emit=rgb, emit_str=1.6)
    elif kind == 'glow':          # windows and screens: lit, but not bloom-bright
        m = mat("Neon_Glow" + nm, rgb, rough=0.5, emit=rgb, emit_str=0.9)
    elif kind == 'win':           # a window's pane: lit like glow; the client draws a room behind it (neon.js fxify)
        m = mat("Neon_Window" + nm, rgb, rough=0.5, emit=rgb, emit_str=0.9)
    elif kind == 'glass':
        m = mat("Glass_" + nm, rgb, rough=0.06, alpha=0.42)
    elif kind == 'gem':
        m = mat("Gem_" + nm, rgb, rough=0.08, emit=rgb, emit_str=0.25)
    elif kind == 'metal':         # toy chrome: still mostly colour, a little sheen
        m = mat("Toy_" + nm + "Metal", rgb, rough=0.28, metal=0.35)
    else:
        rough = {"gold": 0.3, "goldL": 0.3, "brass": 0.32, "eyeWhite": 0.18, "pupil": 0.14, "mouthInner": 1.0}.get(col, 0.4)
        m = mat("Toy_" + nm, rgb, rough=rough)
    if kind not in ('glass',):
        m.use_backface_culling = True          # closed solids: glTF doubleSided false
    _M[key] = m
    return m


def reset_materials():
    _M.clear()


# ---------------------------------------------------------------- frames (glTF axes → Blender)
def g2b(v):
    x, y, z = v
    return Vector((x, -z, y))


def b2g(v):
    x, y, z = v
    return [x, z, -y]


def _rot(yaw=0.0, pitch=0.0, roll=0.0):
    # yaw about up (+y glTF = +Z), pitch about right (+x), roll about front (+z glTF = -Y Blender)
    return (Matrix.Rotation(math.radians(yaw), 4, 'Z') @ Matrix.Rotation(math.radians(pitch), 4, 'X')
            @ Matrix.Rotation(-math.radians(roll), 4, 'Y'))


def _scl(s):
    if isinstance(s, (int, float)):
        return Matrix.Diagonal((s, s, s, 1.0))
    sx, sy, sz = s
    return Matrix.Diagonal((sx, sz, sy, 1.0))


class F:
    """A placement frame. Parts build in it with glTF-axis local coordinates; `pivot` is the
    animated empty its objects hang from (None: the static body)."""
    def __init__(self, B, Mx, pivot=None):
        self.B, self.M, self.pivot = B, Mx, pivot

    def sub(self, p=(0, 0, 0), yaw=0.0, pitch=0.0, roll=0.0, s=1.0):
        return F(self.B, self.M @ Matrix.Translation(g2b(p)) @ _rot(yaw, pitch, roll) @ _scl(s), self.pivot)

    def world(self, p=(0, 0, 0)):
        """A local point in the landmark's glTF axes."""
        return b2g(self.M @ g2b(p))


# ---------------------------------------------------------------- mesh primitives (bmesh, Blender axes)
Q = {"seg": 1.0, "fine": True, "rich": True}   # detail knobs: the budget pass drops the rich grain, then the fine trims, then lowers seg, when a landmark runs over

def nseg(n, lo=6):
    return max(lo, int(round(n * Q["seg"] / 2)) * 2)


def _obj(f, bm, key, local=Matrix(), shade='hard', name=None):
    me = bpy.data.meshes.new(name or "m")
    bm.normal_update()
    bm.to_mesh(me)
    bm.free()
    me.materials.append(M(key))
    B = f.B
    ob = bpy.data.objects.new(name or B.nextname(), me)
    bpy.context.scene.collection.objects.link(ob)
    W = f.M @ local
    if f.pivot is not None:
        ob.parent = f.pivot
        ob.matrix_parent_inverse = Matrix()
        ob.matrix_basis = B.pivot_world[f.pivot.name].inverted() @ W
    else:
        ob.matrix_world = W
    if shade == 'flat':
        for p in me.polygons: p.use_smooth = False
    else:
        for p in me.polygons: p.use_smooth = True
        if shade == 'hard':
            m = ob.modifiers.new("WN", 'WEIGHTED_NORMAL'); m.keep_sharp = True; m.weight = 100; m.mode = 'FACE_AREA'
    B.objs.append(ob)
    return ob


def _bevel(bm, r, seg, edges=None):
    if r <= 0:
        return
    bmesh.ops.bevel(bm, geom=list(edges if edges is not None else bm.edges), offset=r, segments=seg,
                    profile=0.5, affect='EDGES', clamp_overlap=True)


def box(f, p, size, c, r=0.12, seg=2, name=None, shade='hard', uv=False):
    """A rounded box centred at p; size (w, h, d) in glTF axes. uv: each face mapped 0..1 (for a
    material the client paints, such as Neon_Rain)."""
    w, h, d = size
    bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1.0)
    for v in bm.verts:
        v.co.x *= w; v.co.y *= d; v.co.z *= h
    r = min(r, 0.45 * min(w, h, d))
    _bevel(bm, r, max(1, int(round(seg * min(1.0, Q["seg"])))))
    if uv:
        lay = bm.loops.layers.uv.new("UVMap")
        ext_ = (w, d, h)
        for fc in bm.faces:
            n = fc.normal
            ax = max(range(3), key=lambda k: abs(n[k]))
            u_ax, v_ax = [k for k in range(3) if k != ax]
            if ax != 2: v_ax = 2; u_ax = 1 - ax if ax < 2 else 0
            for lp in fc.loops:
                co = lp.vert.co
                lp[lay].uv = (co[u_ax] / ext_[u_ax] + 0.5, co[v_ax] / ext_[v_ax] + 0.5)
    return _obj(f, bm, c, Matrix.Translation(g2b(p)), shade, name)


def blk(f, p, size, c, **kw):
    """A rounded box standing on p (its bottom centre)."""
    x, y, z = p
    return box(f, (x, y + size[1] / 2, z), size, c, **kw)


_AX = {'y': Matrix(), 'x': Matrix.Rotation(math.pi / 2, 4, 'Y'), 'z': Matrix.Rotation(math.pi / 2, 4, 'X'),
       '-y': Matrix.Rotation(math.pi, 4, 'X'), '-x': Matrix.Rotation(-math.pi / 2, 4, 'Y'), '-z': Matrix.Rotation(-math.pi / 2, 4, 'X')}


def cyl(f, p, r, h, c, seg=24, r2=None, bev=0.06, axis='y', name=None, shade='hard', cap=True):
    """A cylinder (a cone or frustum with r2) whose base centre is p, rising h along axis."""
    n = nseg(seg)
    r2 = r if r2 is None else r2
    bm = bmesh.new()
    bot = [bm.verts.new((r * math.cos(2 * math.pi * i / n), r * math.sin(2 * math.pi * i / n), 0)) for i in range(n)]
    if r2 > 1e-4:
        top = [bm.verts.new((r2 * math.cos(2 * math.pi * i / n), r2 * math.sin(2 * math.pi * i / n), h)) for i in range(n)]
        for i in range(n):
            j = (i + 1) % n
            bm.faces.new((bot[i], bot[j], top[j], top[i]))
        if cap:
            bm.faces.new(list(reversed(bot))); bm.faces.new(top)
    else:
        apex = bm.verts.new((0, 0, h))
        for i in range(n):
            bm.faces.new((bot[i], bot[(i + 1) % n], apex))
        if cap:
            bm.faces.new(list(reversed(bot)))
    if bev > 0 and cap:
        rims = [e for e in bm.edges if all(abs(v.co.z) < 1e-6 or abs(v.co.z - h) < 1e-6 for v in e.verts)
                and abs(e.verts[0].co.z - e.verts[1].co.z) < 1e-6]
        if r2 <= 1e-4:
            rims = [e for e in rims if abs(e.verts[0].co.z) < 1e-6]
        _bevel(bm, min(bev, 0.3 * min(r, max(r2, r) , h)), 2, rims)
    return _obj(f, bm, c, Matrix.Translation(g2b(p)) @ _AX[axis], shade, name)


def sph(f, p, r, c, sc=(1, 1, 1), seg=20, name=None, shade='smooth'):
    """A sphere centred at p, scaled by sc (glTF axes)."""
    n = nseg(seg)
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=n, v_segments=max(6, n // 2), radius=r)
    return _obj(f, bm, c, Matrix.Translation(g2b(p)) @ _scl(sc), shade, name)


def dome(f, p, r, c, h=None, seg=24, name=None, shade='smooth', axis='y'):
    """A half sphere on p (its flat base), h tall (default r)."""
    n = nseg(seg)
    bm = bmesh.new()
    rings = max(4, n // 4)
    vs = [[bm.verts.new((r * math.cos(a) * math.cos(2 * math.pi * i / n), r * math.cos(a) * math.sin(2 * math.pi * i / n),
                         (h or r) * math.sin(a))) for i in range(n)]
          for a in [math.pi / 2 * k / rings for k in range(rings)]]
    top = bm.verts.new((0, 0, h or r))
    for a, b in zip(vs, vs[1:]):
        for i in range(n):
            j = (i + 1) % n
            bm.faces.new((a[i], a[j], b[j], b[i]))
    for i in range(n):
        bm.faces.new((vs[-1][i], vs[-1][(i + 1) % n], top))
    bm.faces.new(list(reversed(vs[0])))
    return _obj(f, bm, c, Matrix.Translation(g2b(p)) @ _AX[axis], shade, name)


def tor(f, p, R, r, c, axis='y', seg=24, sseg=10, arc=360.0, name=None, shade='smooth', a0=0.0):
    """A torus about p in the plane normal to axis; arc < 360 makes an open arch (from angle a0)."""
    n = nseg(seg); m = nseg(sseg, 4)
    full = arc >= 359.9
    cnt = n if full else max(2, int(n * arc / 360)) + 1
    bm = bmesh.new()
    rings = []
    for i in range(cnt):
        t = math.radians(a0) + math.radians(arc) * i / (n if full else cnt - 1)
        cx, cy = R * math.cos(t), R * math.sin(t)
        rings.append([bm.verts.new(((R + r * math.cos(2 * math.pi * k / m)) * math.cos(t),
                                    (R + r * math.cos(2 * math.pi * k / m)) * math.sin(t),
                                    r * math.sin(2 * math.pi * k / m))) for k in range(m)])
    pairs = list(zip(rings, rings[1:])) + ([(rings[-1], rings[0])] if full else [])
    for a, b in pairs:
        for k in range(m):
            l = (k + 1) % m
            bm.faces.new((a[k], b[k], b[l], a[l]))
    if not full:
        bm.faces.new(list(reversed(rings[0]))); bm.faces.new(rings[-1])
    return _obj(f, bm, c, Matrix.Translation(g2b(p)) @ _AX[axis], shade, name)


def lathe(f, p, prof, c, seg=24, axis='y', name=None, shade='smooth'):
    """A solid of revolution: prof = [(radius, height), ...] bottom to top; r = 0 closes a pole."""
    n = nseg(seg)
    bm = bmesh.new()
    rings = []
    for r, z in prof:
        if r < 1e-5:
            rings.append([bm.verts.new((0, 0, z))])
        else:
            rings.append([bm.verts.new((r * math.cos(2 * math.pi * i / n), r * math.sin(2 * math.pi * i / n), z)) for i in range(n)])
    for a, b in zip(rings, rings[1:]):
        if len(a) == 1 and len(b) == 1:
            continue
        if len(a) == 1:
            for i in range(n): bm.faces.new((a[0], b[i], b[(i + 1) % n]))
        elif len(b) == 1:
            for i in range(n): bm.faces.new((a[i], a[(i + 1) % n], b[0]))
        else:
            for i in range(n):
                j = (i + 1) % n
                bm.faces.new((a[i], a[j], b[j], b[i]))
    if len(rings[0]) > 1: bm.faces.new(list(reversed(rings[0])))
    if len(rings[-1]) > 1: bm.faces.new(rings[-1])
    return _obj(f, bm, c, Matrix.Translation(g2b(p)) @ _AX[axis], shade, name)


def ext(f, p, pts, depth, c, plane='front', name=None, shade='hard', bev=0.0):
    """A 2D outline [(u, v), ...] extruded `depth`, centred on p. plane 'front': u→x, v→y, facing +z;
    'top': u→x, v→-z, facing up; 'side': u→-z, v→y, facing +x."""
    bm = bmesh.new()
    d = depth / 2
    lo = [bm.verts.new((u, -d, v)) for u, v in pts]
    hi = [bm.verts.new((u, d, v)) for u, v in pts]
    # outline counter-clockwise in (u, v) → the -Y face is the front
    area = sum(pts[i][0] * pts[(i + 1) % len(pts)][1] - pts[(i + 1) % len(pts)][0] * pts[i][1] for i in range(len(pts)))
    if area < 0:
        lo.reverse(); hi.reverse()
    k = len(lo)
    bm.faces.new(lo)
    bm.faces.new(list(reversed(hi)))
    for i in range(k):
        j = (i + 1) % k
        bm.faces.new((lo[j], lo[i], hi[i], hi[j]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    if bev > 0:
        _bevel(bm, bev, 1)
    rot = {'front': Matrix(), 'top': Matrix.Rotation(-math.pi / 2, 4, 'X'), 'side': Matrix.Rotation(math.pi / 2, 4, 'Z')}[plane]
    return _obj(f, bm, c, Matrix.Translation(g2b(p)) @ rot, shade, name)


def tube(f, pts, r, c, seg=8, name=None, shade='smooth', closed=False, caps=True):
    """A round tube along a polyline of glTF points (parallel-transported rings)."""
    n = nseg(seg, 4)
    P = [g2b(q) for q in pts]
    if closed:
        P = P + [P[0]]
    bm = bmesh.new()
    rings = []
    t0 = (P[1] - P[0]).normalized()
    up = Vector((0, 0, 1)) if abs(t0.z) < 0.9 else Vector((1, 0, 0))
    u = t0.cross(up).normalized(); v = t0.cross(u).normalized()
    prev_t = t0
    for i, q in enumerate(P):
        if i == 0: t = t0
        elif i == len(P) - 1: t = (P[i] - P[i - 1]).normalized()
        else: t = ((P[i] - P[i - 1]).normalized() + (P[i + 1] - P[i]).normalized()).normalized()
        if t.length < 1e-6: t = prev_t
        # transport u, v
        ax = prev_t.cross(t)
        if ax.length > 1e-6:
            ang = prev_t.angle(t)
            R = Matrix.Rotation(ang, 3, ax.normalized())
            u = (R @ u).normalized(); v = (R @ v).normalized()
        prev_t = t
        # widen at bends so the tube keeps its thickness
        k = 1.0
        if 0 < i < len(P) - 1:
            a = (P[i] - P[i - 1]).normalized().angle((P[i + 1] - P[i]).normalized())
            k = 1.0 / max(0.5, math.cos(a / 2))
        rings.append([bm.verts.new(q + (u * math.cos(2 * math.pi * j / n) + v * math.sin(2 * math.pi * j / n)) * r * k) for j in range(n)])
    for a, b in zip(rings, rings[1:]):
        for j in range(n):
            l = (j + 1) % n
            bm.faces.new((a[j], a[l], b[l], b[j]))
    if caps and not closed:
        bm.faces.new(list(reversed(rings[0]))); bm.faces.new(rings[-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return _obj(f, bm, c, Matrix(), shade, name)


def gem(f, p, r, h, c, kind='eth', seg=8, name=None, sc=(1, 1, 1)):
    """A faceted gem standing on its point, centred at p: 'eth' (the ETH octahedron, 4 sides,
    tall), 'brilliant' (table, crown and pavilion), 'shard' (a long hexagonal crystal)."""
    bm = bmesh.new()
    if kind == 'eth':
        eq = [bm.verts.new((r * math.cos(math.pi / 2 * i), r * math.sin(math.pi / 2 * i), 0.0)) for i in range(4)]
        top = bm.verts.new((0, 0, h * 0.58)); bot = bm.verts.new((0, 0, -h * 0.42))
        for i in range(4):
            j = (i + 1) % 4
            bm.faces.new((eq[i], eq[j], top)); bm.faces.new((eq[j], eq[i], bot))
    elif kind == 'brilliant':
        n = seg
        tbl = [bm.verts.new((0.55 * r * math.cos(2 * math.pi * (i + 0.5) / n), 0.55 * r * math.sin(2 * math.pi * (i + 0.5) / n), h * 0.32)) for i in range(n)]
        gir = [bm.verts.new((r * math.cos(2 * math.pi * i / n), r * math.sin(2 * math.pi * i / n), h * 0.1)) for i in range(n)]
        gir2 = [bm.verts.new((r * math.cos(2 * math.pi * i / n), r * math.sin(2 * math.pi * i / n), 0.0)) for i in range(n)]
        apex = bm.verts.new((0, 0, -h * 0.68))
        bm.faces.new(tbl)
        # the crown: a triangle under each table vertex and over each table edge
        for i in range(n):
            j = (i + 1) % n
            bm.faces.new((gir[i], gir[j], tbl[i]))
            bm.faces.new((tbl[i], gir[j], tbl[j]))
        for i in range(n):
            j = (i + 1) % n
            bm.faces.new((gir2[i], gir2[j], gir[j], gir[i]))
            bm.faces.new((gir2[j], gir2[i], apex))
    else:  # shard: hexagonal prism with pointed ends
        n = 6
        lo = [bm.verts.new((r * math.cos(2 * math.pi * i / n), r * math.sin(2 * math.pi * i / n), -h * 0.3)) for i in range(n)]
        hi = [bm.verts.new((r * 0.92 * math.cos(2 * math.pi * i / n), r * 0.92 * math.sin(2 * math.pi * i / n), h * 0.3)) for i in range(n)]
        t = bm.verts.new((0, 0, h * 0.5)); b = bm.verts.new((0, 0, -h * 0.5))
        for i in range(n):
            j = (i + 1) % n
            bm.faces.new((lo[i], lo[j], hi[j], hi[i])); bm.faces.new((hi[i], hi[j], t)); bm.faces.new((lo[j], lo[i], b))
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return _obj(f, bm, c, Matrix.Translation(g2b(p)) @ _scl(sc), 'flat', name)


def prism(f, p, w, h, d, c, ridge='x', over=0.0, name=None, r=0.08):
    """A gable roof standing on p: w wide (x), d deep (z), h to the ridge; ridge along x or z."""
    if ridge == 'z':
        o = ext(f, p, [(-w / 2 - over, 0), (w / 2 + over, 0), (0, h)], d + 2 * over, c, 'front', name, bev=r)
        return o
    return ext(f, p, [(-d / 2 - over, 0), (d / 2 + over, 0), (0, h)], w + 2 * over, c, 'side', name, bev=r)


def pyr(f, p, w, d, h, c, top=0.0, name=None, r=0.06, shade='hard'):
    """A hip roof / pyramid / frustum on p; `top` is the top's size as a fraction of the base."""
    bm = bmesh.new()
    b = [bm.verts.new((sx * w / 2, sy * d / 2, 0)) for sx, sy in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
    if top > 0:
        t = [bm.verts.new((sx * w * top / 2, sy * d * top / 2, h)) for sx, sy in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
        for i in range(4):
            j = (i + 1) % 4
            bm.faces.new((b[i], b[j], t[j], t[i]))
        bm.faces.new(t)
    else:
        a = bm.verts.new((0, 0, h))
        for i in range(4):
            bm.faces.new((b[i], b[(i + 1) % 4], a))
    bm.faces.new(list(reversed(b)))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    _bevel(bm, r, 1)
    return _obj(f, bm, c, Matrix.Translation(g2b(p)), shade, name)


def rrect(w, d, r, n=4):
    """A rounded rectangle outline (u, v) for ext()."""
    r = min(r, w / 2 - 1e-3, d / 2 - 1e-3)
    pts = []
    for cx, cy, a0 in ((w / 2 - r, d / 2 - r, 0), (-w / 2 + r, d / 2 - r, 90), (-w / 2 + r, -d / 2 + r, 180), (w / 2 - r, -d / 2 + r, 270)):
        for k in range(n + 1):
            a = math.radians(a0 + 90 * k / n)
            pts.append((cx + r * math.cos(a), cy + r * math.sin(a)))
    return pts


def frame_ring(f, p, w, d, r, t, h, c, n=4, name=None):
    """A flat rounded-rectangle ring (outer w×d, band t wide, h tall) lying on p: the plinth's rim."""
    outer = rrect(w, d, r, n); inner = rrect(w - 2 * t, d - 2 * t, max(0.01, r - t), n)
    bm = bmesh.new()
    k = len(outer)
    ol = [bm.verts.new((u, v, 0)) for u, v in outer]; oh = [bm.verts.new((u, v, h)) for u, v in outer]
    il = [bm.verts.new((u, v, 0)) for u, v in inner]; ih = [bm.verts.new((u, v, h)) for u, v in inner]
    for i in range(k):
        j = (i + 1) % k
        bm.faces.new((ol[i], ol[j], oh[j], oh[i]))
        bm.faces.new((il[j], il[i], ih[i], ih[j]))
        bm.faces.new((oh[i], oh[j], ih[j], ih[i]))
        bm.faces.new((ol[j], ol[i], il[i], il[j]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return _obj(f, bm, c, Matrix.Translation(g2b(p)), 'hard', name)


# ---------------------------------------------------------------- glyph outlines (unit size, centred)
def stroke(pts, t):
    """A polyline [(u, v)] widened to a closed outline t thick."""
    L, R = [], []
    for i, (x, y) in enumerate(pts):
        if i == 0: dx, dy = pts[1][0] - x, pts[1][1] - y
        elif i == len(pts) - 1: dx, dy = x - pts[i - 1][0], y - pts[i - 1][1]
        else: dx, dy = pts[i + 1][0] - pts[i - 1][0], pts[i + 1][1] - pts[i - 1][1]
        l = math.hypot(dx, dy) or 1
        nx, ny = -dy / l * t / 2, dx / l * t / 2
        L.append((x + nx, y + ny)); R.append((x - nx, y - ny))
    return L + R[::-1]


def S_glyph(n=10):
    """Sendy's S as one stroke: an upper arc over the top and a lower arc round the bottom."""
    pts = []
    for k in range(n + 1):
        a = math.radians(25 + (270 - 25) * k / n)
        pts.append((0.23 * math.cos(a), 0.23 + 0.23 * math.sin(a)))
    for k in range(1, n + 1):
        a = math.radians(90 - (90 + 155) * k / n)
        pts.append((0.23 * math.cos(a), -0.23 + 0.23 * math.sin(a)))
    return stroke(pts, 0.15)


def star_pts(n=5, ro=0.5, ri=0.22, rot=90):
    return [((ro if i % 2 == 0 else ri) * math.cos(math.radians(rot + 180 * i / n)),
             (ro if i % 2 == 0 else ri) * math.sin(math.radians(rot + 180 * i / n))) for i in range(2 * n)]


def tick_pts():
    return stroke([(-0.42, 0.02), (-0.12, -0.3), (0.45, 0.38)], 0.2)


def bolt_pts():
    return [(0.12, 0.5), (-0.3, -0.04), (-0.02, -0.04), (-0.14, -0.5), (0.32, 0.08), (0.04, 0.08)]


def heart_pts(n=14):
    pts = []
    for k in range(2 * n):
        t = 2 * math.pi * k / (2 * n)
        x = 16 * math.sin(t) ** 3
        y = 13 * math.cos(t) - 5 * math.cos(2 * t) - 2 * math.cos(3 * t) - math.cos(4 * t)
        pts.append((x / 34, y / 34 + 0.05))
    return pts


def arrow_pts(L=1.0, t=0.22, head=0.42):
    return [(-L / 2, -t / 2), (L / 2 - head, -t / 2), (L / 2 - head, -head * 0.62), (L / 2, 0), (L / 2 - head, head * 0.62),
            (L / 2 - head, t / 2), (-L / 2, t / 2)]


def plus_pts(t=0.3):
    a, b = t / 2, 0.5
    return [(-a, -b), (a, -b), (a, -a), (b, -a), (b, a), (a, a), (a, b), (-a, b), (-a, a), (-b, a), (-b, -a), (-a, -a)]


def circle_pts(r=0.5, n=20):
    return [(r * math.cos(2 * math.pi * k / n), r * math.sin(2 * math.pi * k / n)) for k in range(n)]


# ---------------------------------------------------------------- the builder: one landmark or prop
LOOP = 8.0              # every Idle clip is 8 s at 30 fps, and each motion divides it
FPS = 30


class Builder:
    def __init__(self, pid, kind="place"):
        self.pid, self.kind = pid, kind
        self.objs, self.pivots, self.pivot_world, self.anims = [], [], {}, []
        self.n = 0
        self.door = None; self.emblem = None
        self.doorway = None; self.cuts = []; self.doors = []   # the main door's opening, its cuts, its leaves' moves
        root = bpy.data.objects.new(self.rootname(), None)
        root.empty_display_type = 'PLAIN_AXES'
        bpy.context.scene.collection.objects.link(root)
        self.root = root
        self.f = F(self, Matrix())

    def rootname(self):
        return ("Place_" if self.kind == "place" else "Prop_") + self.pid

    def nextname(self):
        self.n += 1
        return "%s_%d" % (self.pid, self.n)

    def pivot(self, f, name, anim):
        """An animated empty at frame f's origin: parts built in the returned frame move with it."""
        return self.node(f, name, anim)

    def node(self, f, name, anim=None):
        """An empty at frame f's origin that parts build under (their own mesh in the GLB): animated by the Idle clip
        when anim is given; still otherwise (a door leaf, a window's pane, a part the client's shader moves)."""
        nm = "%s_%s" % (self.rootname(), name)
        k = 2
        while nm in self.pivot_world:
            nm = "%s_%s%d" % (self.rootname(), name, k); k += 1
        e = bpy.data.objects.new(nm, None)
        e.empty_display_type = 'PLAIN_AXES'
        bpy.context.scene.collection.objects.link(e)
        if f.pivot is not None:          # a pivot inside a pivot: nest
            e.parent = f.pivot
            e.matrix_basis = self.pivot_world[f.pivot.name].inverted() @ f.M
        else:
            e.parent = self.root
            e.matrix_basis = f.M
        self.pivot_world[nm] = f.M.copy()
        self.pivots.append(e)
        if anim is not None:
            self.anims.append((e, anim))
        return F(self, f.M, e)

    # --- the finish
    def _animate(self):
        sc = bpy.context.scene
        sc.render.fps = FPS
        N = int(LOOP * FPS)
        sc.frame_start, sc.frame_end = 0, N
        for e, a in self.anims:
            kind = a.get("k", "spin")
            per = float(a.get("period", 4.0))
            cyc = max(1, int(round(LOOP / per)))
            amp = float(a.get("amp", 0))
            ph = float(a.get("phase", 0)) * 2 * math.pi
            ax = {"x": 0, "y": 2, "z": 1}[a.get("axis", "y")]
            sgn = -1 if a.get("axis", "y") == "z" else 1          # glTF +z is Blender -Y
            base_loc = e.location.copy(); base_rot = e.rotation_euler.copy(); base_scl = e.scale.copy()
            e.rotation_mode = 'XYZ'
            step = 1 if kind in ("spin", "hover") else 2
            prev = base_rot.copy()
            for fr in range(0, N + 1, step):
                t = fr / N
                w = 2 * math.pi * cyc * t
                if kind == "spin":
                    # a spin turns about the pivot's own axis: compose in local space
                    R = base_rot.to_matrix() @ Matrix.Rotation(sgn * (a.get("dir", 1)) * w, 3, "XYZ"[ax])
                    e.rotation_euler = prev = R.to_euler('XYZ', prev)
                    e.keyframe_insert("rotation_euler", frame=fr)
                elif kind in ("bob", "float"):
                    e.location = base_loc + Vector((0, 0, (amp or 0.25) * math.sin(w + ph)))
                    e.keyframe_insert("location", frame=fr)
                elif kind in ("swing", "tip", "rock"):
                    R = base_rot.to_matrix() @ Matrix.Rotation(sgn * math.radians(amp or 8) * math.sin(w + ph), 3, "XYZ"[ax])
                    e.rotation_euler = prev = R.to_euler('XYZ', prev)
                    e.keyframe_insert("rotation_euler", frame=fr)
                elif kind == "pulse":
                    k = 1 + (amp or 0.08) * math.sin(w + ph)
                    e.scale = base_scl * k
                    e.keyframe_insert("scale", frame=fr)
                elif kind == "hover":         # bob and turn: floating gems and coins
                    e.location = base_loc + Vector((0, 0, (amp or 0.25) * math.sin(w + ph)))
                    R = base_rot.to_matrix() @ Matrix.Rotation(2 * math.pi * t * max(1, int(a.get("turns", 1))), 3, 'Z')
                    e.rotation_euler = prev = R.to_euler('XYZ', prev)
                    e.keyframe_insert("location", frame=fr); e.keyframe_insert("rotation_euler", frame=fr)
            if e.animation_data and e.animation_data.action:
                e.animation_data.action.name = "Idle_" + e.name
                for fc in e.animation_data.action.fcurves:
                    for kp in fc.keyframe_points: kp.interpolation = 'LINEAR'

    def _join(self):
        """Apply every modifier and join the static meshes into one body, and each pivot's
        meshes into one, so a landmark is a handful of draw calls (one per material)."""
        bpy.context.view_layer.update()
        groups = {}
        for ob in self.objs:
            groups.setdefault(ob.parent.name if ob.parent else None, []).append(ob)
        out = []
        for key, obs in groups.items():
            bpy.ops.object.select_all(action='DESELECT')
            for ob in obs: ob.select_set(True)
            bpy.context.view_layer.objects.active = obs[0]
            bpy.ops.object.convert(target='MESH')
            if len(obs) > 1:
                bpy.ops.object.join()
            j = bpy.context.view_layer.objects.active
            if key is None:
                j.name = self.rootname() + "_Body"
                mw = j.matrix_world.copy()
                j.parent = self.root; j.matrix_world = mw
            else:
                j.name = key + "_Mesh"
            j.data.name = j.name
            out.append(j)
        self.objs = out

    def tris(self):
        bpy.context.view_layer.update()
        dg = bpy.context.evaluated_depsgraph_get()
        n = 0
        for ob in self.objs:
            ev = ob.evaluated_get(dg)
            me = ev.to_mesh()
            me.calc_loop_triangles()
            n += len(me.loop_triangles)
            ev.to_mesh_clear()
        return n

    def add_empty(self, name, p):
        e = bpy.data.objects.new(name, None)
        e.empty_display_type = 'SPHERE'; e.empty_display_size = 0.3
        bpy.context.scene.collection.objects.link(e)
        e.parent = self.root
        e.location = g2b(p)
        return e

    def finish(self, path):
        self._animate()
        self._join()
        if self.door is not None:
            self.add_empty("Door", self.door)
        if self.emblem is not None:
            self.add_empty("Emblem", self.emblem)
        tri = self.tris()
        bpy.context.scene.name = "Idle"
        bpy.context.scene.frame_set(0)
        export(path, bool(self.anims))
        return tri


def export(path, anim, doors=()):
    """doors: the DoorOpen clip's moves, [(node name, 'translation', [dx, dy, dz]) | (node, 'rotation', [axis xyz], degrees)]
    in glTF axes; _fix_glb writes them as a second clip (the client slides the leaves itself: bake.js)."""
    os.makedirs(os.path.dirname(path), exist_ok=True)
    bpy.ops.object.select_all(action='SELECT')
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', export_yup=True, export_apply=True,
                              export_texcoords=True, export_normals=True, export_tangents=False, export_attributes=True,
                              export_materials='EXPORT', export_cameras=False, export_lights=False,
                              export_extras=False, export_animations=anim, export_animation_mode='SCENE',
                              export_frame_range=True, export_force_sampling=True, export_optimize_animation_size=True,
                              export_def_bones=False, export_skins=False, export_morph=False)
    _fix_glb(path, doors)


DOOR_SECS = 1.0          # the DoorOpen clip: the leaves slide open in a second, eased
DOOR_KEYS = (0.0, 0.15, 0.35, 0.5, 0.65, 0.85, 1.0)


def _door_clip(j, bin_, doors):
    """Appends the DoorOpen clip to glTF json j (its data to bin_, a bytearray): each move from the node's rest pose."""
    import mathutils
    ease = lambda t: t * t * (3 - 2 * t)
    names = {n.get('name'): i for i, n in enumerate(j['nodes'])}
    j.setdefault('bufferViews', []); j.setdefault('accessors', [])

    def put(vals, comps, mm=False):
        while len(bin_) % 4: bin_.append(0)
        off = len(bin_)
        bin_.extend(struct.pack('<%df' % len(vals), *vals))
        j['bufferViews'].append({'buffer': 0, 'byteOffset': off, 'byteLength': 4 * len(vals)})
        acc = {'bufferView': len(j['bufferViews']) - 1, 'componentType': 5126, 'count': len(vals) // comps,
               'type': {1: 'SCALAR', 3: 'VEC3', 4: 'VEC4'}[comps]}
        if mm: acc['min'] = [min(vals)]; acc['max'] = [max(vals)]
        j['accessors'].append(acc)
        return len(j['accessors']) - 1
    times = put([DOOR_SECS * t for t in DOOR_KEYS], 1, True)
    chans, samps = [], []
    for mv in doors:
        node = j['nodes'][names[mv[0]]]
        if mv[1] == 'translation':
            t0 = node.get('translation', [0, 0, 0])
            out = []
            for t in DOOR_KEYS:
                out += [t0[k] + mv[2][k] * ease(t) for k in range(3)]
            samps.append({'input': times, 'output': put(out, 3), 'interpolation': 'LINEAR'})
        else:
            x, y, z, w = node.get('rotation', [0, 0, 0, 1])
            q0 = mathutils.Quaternion((w, x, y, z))
            out = []
            for t in DOOR_KEYS:
                q = q0 @ mathutils.Quaternion(mathutils.Vector(mv[2]), math.radians(mv[3]) * ease(t))
                out += [q.x, q.y, q.z, q.w]
            samps.append({'input': times, 'output': put(out, 4), 'interpolation': 'LINEAR'})
        chans.append({'sampler': len(samps) - 1, 'target': {'node': names[mv[0]], 'path': mv[1]}})
    j.setdefault('animations', []).append({'name': 'DoorOpen', 'channels': chans, 'samplers': samps})


def _fix_glb(path, doors=()):
    """One clip named Idle (the exporter names a scene clip after an object), the DoorOpen clip after it, and no
    stray extras."""
    with open(path, 'rb') as fh:
        data = fh.read()
    magic, ver, total = struct.unpack_from('<III', data, 0)
    jl, jt = struct.unpack_from('<II', data, 12)
    j = json.loads(data[20:20 + jl])
    rest = data[20 + jl:]
    for a in j.get('animations', []):
        a['name'] = 'Idle'
    if len(j.get('animations', [])) > 1:
        # merge every clip into one Idle (channels may point at the same samplers' indices per clip)
        first = j['animations'][0]
        for a in j['animations'][1:]:
            off = len(first['samplers'])
            first['samplers'] += a['samplers']
            for c in a['channels']:
                c['sampler'] += off
                first['channels'].append(c)
        j['animations'] = [first]
    for s in j.get('scenes', []):
        s['name'] = 'Scene'
    if doors:
        bl, bt = struct.unpack_from('<II', rest, 0)
        bin_ = bytearray(rest[8:8 + bl])
        _door_clip(j, bin_, doors)
        while len(bin_) % 4: bin_.append(0)
        j['buffers'][0]['byteLength'] = len(bin_)
        rest = struct.pack('<II', len(bin_), bt) + bytes(bin_)
    js = json.dumps(j, separators=(',', ':')).encode()
    js += b' ' * ((4 - len(js) % 4) % 4)
    out = struct.pack('<III', magic, ver, 12 + 8 + len(js) + len(rest)) + struct.pack('<II', len(js), jt) + js + rest
    with open(path, 'wb') as fh:
        fh.write(out)


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    reset_materials()
