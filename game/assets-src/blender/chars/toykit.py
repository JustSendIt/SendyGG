# The characters' toy kit: Sendy's palette and materials, the mesh parts every character is made of,
# the face and arm rig, the pose rig and clip keyframer, the GLB export and Sendy's render stage.
# Run inside Blender 4.3 (build.py imports it).
#
# Everything builds in Sendy's toy language (~/Desktop/Sendy3D/model/build_sendy.py): hard-surface parts,
# smooth-shaded; flat PBR colours, no textures; big glossy eyes with a pupil and a shine; brows that carry
# the emotion; blush; stubby arms with mitten hands; named nodes animated by transforms (no skinning).
# mat(), hexc() and smooth() are build_sendy.py's, so a character's lime is Sendy's lime.
#
# Axes: Blender's own (Z up, the face looks down -Y), as build_sendy.py; the glTF export turns that into
# Y up, facing +Z. A node's Blender scale Z is its glTF scale Y, so an eye blinks on glTF Y.
# `_L` / `_R` follow Sendy: `_R` is on +X, the viewer's right when the character faces the camera.
import bpy, bmesh, math, os, json, time, hashlib
from mathutils import Vector, Euler, Quaternion, Matrix
import numpy as np

R = math.radians
HERE = os.path.dirname(os.path.abspath(__file__))
GAME = os.path.normpath(os.path.join(HERE, '..', '..', '..'))
MODELS = os.path.join(GAME, 'public', 'models', 'meta')
PORTRAITS = os.path.join(GAME, 'public', 'img', 'meta', 'portraits')
ICONS = os.path.join(GAME, 'public', 'img', 'meta', 'items')
WORK = os.environ.get('CHARS_WORK') or os.path.join(GAME, 'assets-src', '.build', 'chars')
RECORDS = os.path.join(WORK, 'records')
CARDS = os.path.join(WORK, 'cards')
SENDY_BLEND = os.path.expanduser('~/Desktop/Sendy3D/model/Sendy.blend')
FPS = 30
DETAIL = 1.0          # segment counts of the kit's parts scale with it (creatures build at a lower one)


def seg(n, lo=6):
    return max(lo, int(round(n * DETAIL)))

# ---------------------------------------------------------------- palette (sRGB hex)
# Sendy's own colours (build_sendy.py) first, then the universe's night neon (UNIVERSE.md §1.2); the
# world kit (../world/toy.py) uses the same values.
PAL = {
    "lime": "#9ee81f", "limeDark": "#2b5209", "fin": "#7bc400", "hand": "#c6ff5e", "lime2": "#c6f000",
    "eyeWhite": "#ffffff", "pupil": "#101a06", "blush": "#ff7ab8", "flame": "#ff5a05", "flameEmit": "#ff6a08",
    "core": "#ffb300", "coreEmit": "#ffbe14",
    "gold": "#ffb340", "goldL": "#ffd27a", "goldD": "#e07b00", "dia": "#9fe0ff", "diaL": "#d8f4ff", "eth": "#8ea6ff",
    "ink": "#1f1238", "night": "#05030e", "magenta": "#ff2bd6", "cyan": "#00e5ff", "pink": "#ff7bd5",
    "violet": "#a45cff", "purple": "#6a48c4", "red": "#ff5d5d", "orange": "#ff8a3d",
    "white": "#f4f7ff", "cream": "#fff3d6", "paper": "#fff8e6", "steel": "#8d98ad", "steelD": "#525b70",
    "silver": "#d9e0ec", "bronze": "#c87a3a", "tongue": "#ff6b9a",
}


def hexc(h):
    h = h.lstrip('#')
    srgb = [int(h[i:i+2], 16) / 255 for i in (0, 2, 4)]
    # Blender wants linear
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


def smooth(ob, levels=2, angle=None):
    for p in ob.data.polygons: p.use_smooth = True
    if levels:
        m = ob.modifiers.new("Subdivision", 'SUBSURF')
        m.levels = m.render_levels = levels


_M = {}
def M(name, col=None, rough=0.42, metal=0.0, emit=None, emit_str=1.0, alpha=1.0):
    """A named material, made once per scene. col is a palette key or '#rrggbb'. Names starting Neon_ are
    emissive (the client's bloom picks them out); Tint_ ones are the Sendling's, recoloured per player."""
    if name in _M:
        return _M[name]
    hx = PAL.get(col, col)
    em = None
    if emit is True:
        em = hexc(hx)
    elif emit:
        em = hexc(PAL.get(emit, emit))
    m = mat(name, hexc(hx), rough=rough, metal=metal, emit=em, emit_str=emit_str, alpha=alpha)
    m.use_backface_culling = alpha >= 1.0
    _M[name] = m
    return m


NEON_GLOW = {'lime2': ('#9ee81f', 1.25)}     # the lime glows greener and softer, or it clips to yellow


def neon(name, col, strength=1.6):
    """Neon_<name>: a lit colour (UNIVERSE §3: emissive parts start Neon_)."""
    glow, k = NEON_GLOW.get(col, (col, 1.0))
    return M('Neon_' + name, col, rough=0.5, emit=glow, emit_str=strength * k if col not in NEON_GLOW else min(strength, k))


def std():
    """The face materials every character shares, as Sendy's (build_sendy.py)."""
    return dict(
        white=M('Eye_White', 'eyeWhite', rough=0.18),
        pupil=M('Eye_Pupil', 'pupil', rough=0.14),
        shine=M('Eye_Shine', 'eyeWhite', rough=0.05, emit='eyeWhite', emit_str=1.4),
        blush=M('Blush', 'blush', rough=0.6),
        tongue=M('Tongue', 'tongue', rough=0.5),
        flame=M('Neon_Flame', 'flame', rough=0.9, emit='flameEmit', emit_str=1.0),
        core=M('Neon_FlameCore', 'core', rough=0.9, emit='coreEmit', emit_str=1.6),
    )


def shade(hx, k):
    """hx darker (k < 1) or lighter toward white (k > 1), in sRGB."""
    hx = PAL.get(hx, hx).lstrip('#')
    c = [int(hx[i:i+2], 16) for i in (0, 2, 4)]
    if k <= 1:
        c = [round(v * k) for v in c]
    else:
        t = min(1.0, k - 1)
        c = [round(v + (255 - v) * t) for v in c]
    return '#%02x%02x%02x' % tuple(max(0, min(255, v)) for v in c)


# ---------------------------------------------------------------- scene
def reset():
    for coll in (bpy.data.objects, bpy.data.meshes, bpy.data.materials, bpy.data.actions, bpy.data.curves,
                 bpy.data.lights, bpy.data.cameras, bpy.data.images, bpy.data.worlds):
        for x in list(coll):
            coll.remove(x)
    _M.clear()
    sc = bpy.context.scene
    sc.render.fps = FPS
    sc.unit_settings.system = 'METRIC'
    sc.frame_set(0)


def link(ob):
    bpy.context.scene.collection.objects.link(ob)
    return ob


def empty(name, parent=None, loc=(0, 0, 0), rot=(0, 0, 0), scale=(1, 1, 1), kind='PLAIN_AXES', size=0.2):
    e = link(bpy.data.objects.new(name, None))
    e.empty_display_type = kind
    e.empty_display_size = size
    e.parent = parent
    e.location, e.rotation_euler, e.scale = loc, Euler(rot), scale
    return e


# ---------------------------------------------------------------- mesh parts (bmesh, so every build is exact)
def _mx(loc=(0, 0, 0), rot=(0, 0, 0), scale=(1, 1, 1)):
    if isinstance(scale, (int, float)):
        scale = (scale, scale, scale)
    r = rot if isinstance(rot, (Quaternion, Matrix)) else Euler(rot)
    return Matrix.LocRotScale(Vector(loc), r, Vector(scale))


class MB:
    """A mesh builder: parts are added in the object's own space, each with its material, then made into one
    object (one node). Static decoration goes into the node it rides on, so a character stays a few nodes."""
    def __init__(self):
        self.bm = bmesh.new()
        self.mats = []

    def add(self, part, mtl, loc=(0, 0, 0), rot=(0, 0, 0), scale=(1, 1, 1), smooth=None, M=None):
        Mx = M if M is not None else _mx(loc, rot, scale)
        if mtl not in self.mats:
            self.mats.append(mtl)
        mi = self.mats.index(mtl)
        flip = Mx.to_3x3().determinant() < 0
        # canonical order: some bmesh ops (extrude, bevel, solidify) hand back elements in an order that
        # depends on memory addresses, so vertices go in sorted by position and faces by their vertices, each
        # face starting at its lowest vertex with its winding kept: the same scripts give the same bytes
        key = lambda v: (round(v.co.x, 5), round(v.co.y, 5), round(v.co.z, 5))
        verts = sorted(part.verts, key=key)
        order = {v: i for i, v in enumerate(verts)}
        q = lambda c: Vector(round(x, 5) for x in c)          # 0.01 mm: below sight, above float noise
        vmap = {v: self.bm.verts.new(q(Mx @ v.co)) for v in verts}

        def loop(f):
            ids = [order[v] for v in f.verts]
            k = ids.index(min(ids))
            return ids[k:] + ids[:k]
        faces = sorted(part.faces, key=loop)
        for f in faces:
            ids = loop(f)
            vs = [vmap[verts[i]] for i in ids]
            if flip:
                vs.reverse()
            try:
                nf = self.bm.faces.new(vs)
            except ValueError:
                continue
            nf.material_index = mi
            nf.smooth = f.smooth if smooth is None else smooth
        part.free()
        return self

    def tris(self):
        return sum(len(f.verts) - 2 for f in self.bm.faces)

    def obj(self, name, parent=None, loc=(0, 0, 0), rot=(0, 0, 0), scale=(1, 1, 1)):
        me = bpy.data.meshes.new(name)
        self.bm.normal_update()
        self.bm.to_mesh(me)
        self.bm.free()
        for m in self.mats:
            me.materials.append(m)
        ob = link(bpy.data.objects.new(name, me))
        ob.parent = parent
        ob.location, ob.rotation_euler, ob.scale = loc, Euler(rot), scale
        return ob


def part(name, bm, mtl, parent=None, loc=(0, 0, 0), rot=(0, 0, 0), scale=(1, 1, 1), smooth=None):
    """One primitive as its own node."""
    return MB().add(bm, mtl, smooth=smooth).obj(name, parent, loc, rot, scale)


def _ring(bm, r, z, segs, a0=0.0, sy=1.0):
    return [bm.verts.new((r * math.cos(a0 + 2 * math.pi * i / segs), sy * r * math.sin(a0 + 2 * math.pi * i / segs), z))
            for i in range(segs)]


def lathe(prof, segs=32, smooth=True, caps=True, a0=0.0):
    """A revolved profile [(r, z), ...] traced bottom → outside → top (outward normals). r = 0 at an end is a
    pole; an open end is capped flat when caps."""
    bm = bmesh.new()
    rings = [[bm.verts.new((0.0, 0.0, z))] if r < 1e-6 else _ring(bm, r, z, segs, a0) for r, z in prof]
    for a, b in zip(rings, rings[1:]):
        if len(a) == 1 and len(b) == 1:
            continue
        for i in range(segs):
            j = (i + 1) % segs
            if len(a) == 1:
                f = bm.faces.new((a[0], b[j], b[i]))
            elif len(b) == 1:
                f = bm.faces.new((a[i], a[j], b[0]))
            else:
                f = bm.faces.new((a[i], a[j], b[j], b[i]))
            f.smooth = smooth
    if caps:
        if len(rings[0]) > 1:
            f = bm.faces.new(list(reversed(rings[0]))); f.smooth = False
        if len(rings[-1]) > 1:
            f = bm.faces.new(rings[-1]); f.smooth = False
    return bm


def sphere(r=1.0, segs=24, rings=12):
    return lathe([(r * math.sin(math.pi * k / rings), -r * math.cos(math.pi * k / rings)) for k in range(rings + 1)], segs)


def hemi(r=1.0, segs=24, rings=6, flat_top=True):
    """The lower half of a sphere, flat on top: Sendy's open grin."""
    prof = [(r * math.sin(math.pi / 2 * k / rings), -r * math.cos(math.pi / 2 * k / rings)) for k in range(rings + 1)]
    return lathe(prof + [(0.0, 0.0)], segs, caps=False)


def carve(body, cutter, inner_mat):
    """A dent instead of a lid: cut the cutter (a closed solid) out of body with an Exact Boolean difference,
    then delete it. Only the body's pieces it touches are cut, each on its own (overlapping shells stay
    apart). The new walls take inner_mat, their normals facing out of the solid into the dent; every edge
    where two materials meet or the walls fold is sharp, so the rim stays crisp. The result is written in
    canonical order, as MB does, so the same scripts still give the same bytes."""
    bpy.context.view_layer.update()
    cutter.data.materials.clear()
    cutter.data.materials.append(inner_mat)
    for p in cutter.data.polygons:
        p.material_index = 0
    to_body = body.matrix_world.inverted() @ cutter.matrix_world
    cs = [to_body @ v.co for v in cutter.data.vertices]
    clo = [min(c[i] for c in cs) for i in range(3)]
    chi = [max(c[i] for c in cs) for i in range(3)]
    mats = list(body.data.materials)
    if inner_mat not in mats:
        mats.append(inner_mat)
    bm = bmesh.new()
    bm.from_mesh(body.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts[:], dist=1e-6)          # a lathe split by colour is one solid
    bm.verts.index_update()
    seen, pieces = set(), []
    for v0 in bm.verts:
        if v0.index in seen:
            continue
        seen.add(v0.index)
        stack, vs = [v0], []
        while stack:
            v = stack.pop()
            vs.append(v)
            for e in v.link_edges:
                w = e.other_vert(v)
                if w.index not in seen:
                    seen.add(w.index)
                    stack.append(w)
        pieces.append(vs)
    key = lambda co: (round(co.x, 5), round(co.y, 5), round(co.z, 5))
    out = bmesh.new()

    def put(src, mi_of):
        verts = sorted(src.verts, key=lambda v: key(v.co))
        order = {v: i for i, v in enumerate(verts)}
        vmap = {v: out.verts.new(Vector(round(x, 5) for x in v.co)) for v in verts}

        def loop(f):
            ids = [order[v] for v in f.verts]
            k = ids.index(min(ids))
            return ids[k:] + ids[:k]
        for f in sorted(src.faces, key=loop):
            try:
                nf = out.faces.new([vmap[verts[i]] for i in loop(f)])
            except ValueError:
                continue
            nf.material_index = mi_of(f.material_index)
            nf.smooth = f.smooth
    body_mi = lambda i: mats.index(body.data.materials[i])
    cut = 0
    for vs in sorted(pieces, key=lambda vs: min(key(v.co) for v in vs)):
        part_bm = bm.copy()
        keep = {v.index for v in vs}
        part_bm.verts.index_update()
        bmesh.ops.delete(part_bm, geom=[v for v in part_bm.verts if v.index not in keep], context='VERTS')
        hit = all(min(v.co[i] for v in vs) <= chi[i] and max(v.co[i] for v in vs) >= clo[i] for i in range(3))
        if not hit:
            put(part_bm, body_mi)
            part_bm.free()
            continue
        me = bpy.data.meshes.new('Carve')
        part_bm.to_mesh(me)
        part_bm.free()
        for m in body.data.materials:
            me.materials.append(m)
        tmp = link(bpy.data.objects.new('Carve', me))
        tmp.matrix_world = body.matrix_world
        mod = tmp.modifiers.new('Carve', 'BOOLEAN')
        mod.operation, mod.solver, mod.object, mod.material_mode = 'DIFFERENCE', 'EXACT', cutter, 'TRANSFER'
        bpy.context.view_layer.update()
        ev = tmp.evaluated_get(bpy.context.evaluated_depsgraph_get())
        res_me = ev.to_mesh()
        res = bmesh.new()
        res.from_mesh(res_me)
        names = [m.name for m in res_me.materials]
        ev.to_mesh_clear()
        put(res, lambda i: mats.index(bpy.data.materials[names[i]]))
        res.free()
        bpy.data.objects.remove(tmp)
        bpy.data.meshes.remove(me)
        cut += 1
    bm.free()
    if not cut:
        raise SystemExit(f'carve: {cutter.name} does not touch {body.name}')
    inner = mats.index(inner_mat)
    out.normal_update()
    for e in out.edges:
        fs = e.link_faces
        if len(fs) == 2 and (fs[0].material_index != fs[1].material_index or
                             (inner in (fs[0].material_index, fs[1].material_index) and fs[0].normal.angle(fs[1].normal, 0) > R(40))):
            e.smooth = False
    me = bpy.data.meshes.new(body.data.name)
    out.to_mesh(me)
    out.free()
    for m in mats:
        me.materials.append(m)
    old = body.data
    body.data = me
    bpy.data.meshes.remove(old)
    cm = cutter.data
    bpy.data.objects.remove(cutter)
    bpy.data.meshes.remove(cm)
    return body


def dome(r=1.0, h=None, segs=24, rings=8, base=True):
    """The upper half of an ellipsoid (height h), flat underneath."""
    h = r if h is None else h
    prof = [(0.0, 0.0)] if base else []
    prof += [(r * math.cos(math.pi / 2 * k / rings), h * math.sin(math.pi / 2 * k / rings)) for k in range(rings + 1)]
    prof[-1] = (0.0, h)
    return lathe(prof, segs, caps=not base)


def cyl(r=1.0, h=1.0, segs=24, r2=None, z0=0.0, bevel=0.0, smooth=True):
    """A cylinder or frustum from z0 to z0+h, capped; bevel rounds both rims."""
    r2 = r if r2 is None else r2
    if bevel <= 0:
        return lathe([(0, z0), (r, z0), (r2, z0 + h), (0, z0 + h)], segs, smooth)
    b = bevel
    prof = [(0, z0)]
    for k in range(4):
        a = math.pi / 2 * k / 3
        prof.append((r - b + b * math.sin(a), z0 + b - b * math.cos(a)))
    for k in range(4):
        a = math.pi / 2 * k / 3
        prof.append((r2 - b + b * math.cos(a), z0 + h - b + b * math.sin(a)))
    prof.append((0, z0 + h))
    return lathe(prof, segs, smooth)


def cone(r=1.0, h=1.0, segs=24, z0=0.0):
    return lathe([(0, z0), (r, z0), (0, z0 + h)], segs)


def torus(R_=1.0, r=0.25, segs=32, rsegs=12, arc=2 * math.pi, a0=0.0, caps=True):
    """A torus round Z (or an arc of one, capped)."""
    bm = bmesh.new()
    full = abs(arc - 2 * math.pi) < 1e-6
    n = segs if full else segs + 1
    rings = []
    for i in range(n):
        a = a0 + arc * i / segs
        c, s = math.cos(a), math.sin(a)
        rings.append([bm.verts.new(((R_ + r * math.cos(2 * math.pi * k / rsegs)) * c,
                                    (R_ + r * math.cos(2 * math.pi * k / rsegs)) * s,
                                    r * math.sin(2 * math.pi * k / rsegs))) for k in range(rsegs)])
    for i in range(segs if full else segs):
        A, B = rings[i], rings[(i + 1) % n]
        for k in range(rsegs):
            l = (k + 1) % rsegs
            f = bm.faces.new((A[k], B[k], B[l], A[l]))
            f.smooth = True
    if not full and caps:
        bm.faces.new(list(reversed(rings[0])))
        bm.faces.new(rings[-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    return bm


def box(sx=1.0, sy=1.0, sz=1.0, bevel=0.0, segs=3, z0=None):
    """A box centred on the origin (or standing on z0), its edges rounded by bevel."""
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    for v in bm.verts:
        v.co = Vector((v.co.x * sx, v.co.y * sy, v.co.z * sz + (0 if z0 is None else z0 + sz / 2)))
    if bevel > 0:
        bmesh.ops.bevel(bm, geom=bm.verts[:] + bm.edges[:], offset=min(bevel, min(sx, sy, sz) / 2 - 1e-4),
                        segments=segs, profile=0.5, affect='EDGES', clamp_overlap=True)
    for f in bm.faces:
        f.smooth = bevel > 0
    return bm


def _frames(pts):
    """Parallel-transport frames along a polyline."""
    T = []
    for i in range(len(pts)):
        a = pts[max(0, i - 1)]; b = pts[min(len(pts) - 1, i + 1)]
        T.append((Vector(b) - Vector(a)).normalized())
    up = Vector((0, 0, 1)) if abs(T[0].z) < 0.9 else Vector((1, 0, 0))
    N = [(up - T[0] * up.dot(T[0])).normalized()]
    for i in range(1, len(pts)):
        n = N[-1] - T[i] * N[-1].dot(T[i])
        N.append(n.normalized() if n.length > 1e-6 else N[-1])
    return T, N


def tube(pts, r=0.05, segs=10, caps='round'):
    """A tube along a polyline; r is a number or one radius per point. caps: 'round' | 'flat' | None."""
    rs = r if isinstance(r, (list, tuple)) else [r] * len(pts)
    T, N = _frames(pts)
    bm = bmesh.new()
    rings = []
    for p, t, n, rr in zip(pts, T, N, rs):
        b = t.cross(n)
        rings.append([bm.verts.new(Vector(p) + rr * (math.cos(2 * math.pi * k / segs) * n + math.sin(2 * math.pi * k / segs) * b))
                      for k in range(segs)])
    for A, B in zip(rings, rings[1:]):
        for k in range(segs):
            l = (k + 1) % segs
            f = bm.faces.new((A[k], A[l], B[l], B[k]))
            f.smooth = True
    if caps == 'flat':
        bm.faces.new(list(reversed(rings[0]))); bm.faces.new(rings[-1])
    elif caps == 'round':
        for ring, p, t, sgn in ((rings[0], pts[0], T[0], -1), (rings[-1], pts[-1], T[-1], 1)):
            tip = bm.verts.new(Vector(p) + sgn * t * (rs[0] if sgn < 0 else rs[-1]) * 0.8)
            for k in range(segs):
                l = (k + 1) % segs
                f = bm.faces.new((ring[k], ring[l], tip) if sgn > 0 else (ring[l], ring[k], tip))
                f.smooth = True
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    return bm


def slab(pts2, depth=0.1, bevel=0.0, segs=2, smooth=False):
    """A flat shape: a polygon in the XZ plane [(x, z), ...] (counter-clockwise seen from -Y, the front),
    extruded depth along Y and centred on y = 0; bevel rounds its edges."""
    bm = bmesh.new()
    vs = [bm.verts.new((x, depth / 2, z)) for x, z in pts2]
    f = bm.faces.new(vs)
    bmesh.ops.recalc_face_normals(bm, faces=[f])
    r = bmesh.ops.extrude_face_region(bm, geom=[f])
    nv = [g for g in r['geom'] if isinstance(g, bmesh.types.BMVert)]
    for v in nv:
        v.co.y -= depth
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    if bevel > 0:
        bmesh.ops.bevel(bm, geom=bm.edges[:], offset=bevel, segments=segs, profile=0.5, affect='EDGES', clamp_overlap=True)
    bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 4], quad_method='BEAUTY', ngon_method='EAR_CLIP')
    for f in bm.faces:
        f.smooth = smooth
    return bm


def gem(r=0.2, crown=0.08, pavilion=0.2, n=8, table=0.55):
    """A cut gem: a flat table, a crown, a girdle and a pointed pavilion; faceted (flat shaded)."""
    bm = lathe([(0, -pavilion), (r, 0), (r * table, crown), (0, crown)], n, smooth=False, caps=False)
    for f in bm.faces:
        f.smooth = False
    return bm


def star_pts(n=5, ro=0.5, ri=0.22, rot=90.0):
    return [((ro if k % 2 == 0 else ri) * math.cos(R(rot) + math.pi * k / n),
             (ro if k % 2 == 0 else ri) * math.sin(R(rot) + math.pi * k / n)) for k in range(2 * n)]


def circle_pts(r=0.5, n=20, sx=1.0, sz=1.0):
    return [(sx * r * math.cos(2 * math.pi * k / n), sz * r * math.sin(2 * math.pi * k / n)) for k in range(n)]


def bolt_pts(s=1.0):
    return [(x * s, z * s) for x, z in ((0.05, 0.5), (-0.22, 0.02), (-0.02, 0.02), (-0.12, -0.5), (0.24, 0.08), (0.03, 0.08), (0.2, 0.5))]


def heart_pts(s=1.0, n=16):
    pts = []
    for k in range(n):
        t = 2 * math.pi * k / n
        x = 16 * math.sin(t) ** 3
        z = 13 * math.cos(t) - 5 * math.cos(2 * t) - 2 * math.cos(3 * t) - math.cos(4 * t)
        pts.append((x / 34 * s, z / 34 * s))
    return pts


def bend(bm, k=0.0, axis='z'):
    """Bend a part forward (toward -Y) along Z: a vertex at height z leans by k*z^2."""
    for v in bm.verts:
        v.co.y -= k * v.co.z * v.co.z
    return bm


def warp(bm, fn):
    for v in bm.verts:
        v.co = Vector(fn(v.co.copy()))
    return bm


# ---------------------------------------------------------------- Sendy's hull, generalised
def bez(p0, c0, c1, p1, n):
    pts = []
    for i in range(n + 1):
        t = i / n; s = 1 - t
        pts.append((s*s*s*p0[0] + 3*s*s*t*c0[0] + 3*s*t*t*c1[0] + t*t*t*p1[0],
                    s*s*s*p0[1] + 3*s*s*t*c0[1] + 3*s*t*t*c1[1] + t*t*t*p1[1]))
    return pts


def hull(h=2.9, r=0.96, tip=0.6875, tipv=0.862, belly=0.542, waist=0.393, shoulder=0.6, n=None):
    """Sendy's SVG hull (M 0,-150 C 66,-110 96,-34 96,26 C 96,100 52,140 0,140) as a (r, z) profile, bottom
    (z = 0) to tip (z = h), radius r at the waist. tip > 0.69 blunts the nose (1.0 is a dome); belly > 0.54
    flattens the bottom; waist is where it is widest (0..1 up)."""
    n = n or (seg(16, 5), seg(20, 6))
    lo = bez((0, 0), (belly, 0), (1, waist * 0.35), (1, waist), n[0])
    hi = bez((1, waist), (1, shoulder if shoulder > waist else waist + 0.2), (tip, tipv), (0, 1), n[1])
    return [(u * r, v * h) for u, v in lo[:-1] + hi]


def prof_r(prof, z):
    """The radius of a lathe profile at height z (its outer side)."""
    best = 0.0
    for (r0, z0), (r1, z1) in zip(prof, prof[1:]):
        if (z0 - z) * (z1 - z) <= 0 and abs(z1 - z0) > 1e-9:
            t = (z - z0) / (z1 - z0)
            best = max(best, r0 + (r1 - r0) * t)
    return best


def split_prof(prof, z):
    """Cut a bottom-to-top profile at height z: (below, above), sharing the cut ring."""
    lo, hi = [], []
    for (r0, z0), (r1, z1) in zip(prof, prof[1:]):
        if z0 < z:
            lo.append((r0, z0))
        if z0 < z <= z1:
            t = (z - z0) / (z1 - z0)
            cut = (r0 + (r1 - r0) * t, z)
            lo.append(cut); hi.append(cut)
        if z1 > z and not (z0 < z <= z1 and abs(z1 - z) < 1e-9):
            hi.append((r1, z1))
    return lo, hi


def lathe_surf(prof, z0=0.0, sx=1.0, sy=1.0):
    """front(x, z): the y of the front (-Y) surface of a lathe hull standing at z0, scaled sx, sy."""
    def front(x, z):
        r = prof_r(prof, z - z0)
        if r <= 0:
            return 0.0
        u = x / (r * sx)
        return -sy * r * math.sqrt(max(0.0, 1 - u * u))
    return front


def hull_part(prof, segs, sx=1.0, sy=1.0, z0=0.0):
    bm = lathe(prof, segs)
    for v in bm.verts:
        v.co = Vector((v.co.x * sx, v.co.y * sy, v.co.z + z0))
    return bm


# ---------------------------------------------------------------- the face (Sendy's numbers, relative to the eye)
def face(rig, body, front, eye_z, eye_dx, eye_r, *, dark, sc=(1.0, 0.72, 1.12), pop=0.18, segs=24,
         brow=True, brow_dz=1.32, brow_len=0.82, brow_th=0.15, brow_tilt=6.0, brow_mat=None,
         mouth='grin', mouth_z=None, mouth_w=1.05, mouth_h=0.92, mouth_d=0.62, mouth_in=0.3, tongue=True,
         mouth_mat=None, blush=True, blush_dx=1.5, blush_dz=-0.9, blush_r=0.5, pupil=1.0, shine=1.0, eye_mat=None,
         look=0.33, mouth_carve=False):
    """Eyes (Eye/Pupil/Shine), brows, a mouth and blush on a body whose front surface is front(x, z), as
    build_sendy.py places them on Sendy (eye radius 0.40 there; every other size here is a multiple of it).
    mouth_carve: the grin is a dent cut into the body instead of a lid on it (the same outline); the Mouth
    node keeps only the tongue, inside the dent. With no body yet, carve_mouth() cuts it once there is one."""
    s = std()
    Id = rig.Id
    er = eye_r
    for side, sx in (('L', -1), ('R', 1)):
        x = sx * eye_dx
        y = front(x, eye_z) + er * sc[1] * (1 - pop)
        e = part(f'{Id}_Eye_{side}', sphere(er, seg(segs), seg(segs) // 2), eye_mat or s['white'], body, (x, y, eye_z), scale=sc)
        rig.add(f'Eye_{side}', e)
        if pupil:
            p = part(f'{Id}_Pupil_{side}', sphere(1.25 * er, seg(18), seg(9, 4)), s['pupil'], e,
                     (0.0, -0.75 * er, -0.075 * er), scale=(0.35 * pupil, 0.42, 0.33 * pupil))
            rig.add(f'Pupil_{side}', p)
        if shine:
            h = part(f'{Id}_Shine_{side}', sphere(1.25 * er, seg(10), seg(5, 3)), s['shine'], e,
                     (-sx * 0.4 * er, -1.0 * er, 0.5 * er), scale=(0.15 * shine, 0.15 * shine, 0.13 * shine))
            rig.add(f'Shine_{side}', h)
        if brow:
            bz = eye_z + brow_dz * er
            bx = x
            by = front(bx, bz) + 0.02 * er
            bm = box(brow_len * er, 0.19 * er, brow_th * er, bevel=0.07 * er, segs=3)
            b = part(f'{Id}_Brow_{side}', bm, brow_mat or M(f'{Id}_Dark', dark, rough=0.45), body,
                     (bx, by, bz), rot=(0, R(-brow_tilt * sx), 0))
            rig.add(f'Brow_{side}', b)
    rig.u['look'] = look * er
    rig.u['brow'] = 0.35 * er
    if mouth:
        mz = eye_z - 1.3 * er if mouth_z is None else mouth_z
        my = front(0, mz) + mouth_in * er
        mm = mouth_mat or s['pupil']
        S = (mouth_w * er * 1.25, mouth_d * er * 1.25, mouth_h * er * 1.25)
        if mouth_carve:
            # the grin's solid, where the lid was, becomes the cutter; the tongue's root sits on the dent's
            # floor, so the clips' squash (the node's scale) works the tongue, not a hole
            inner = M(f'{Id}_MouthInner', 'pupil', rough=1.0)          # matte: the walls read as a hole
            rig.cut = (part(f'{Id}_MouthCut', hemi(1.0, seg(32), seg(8, 4)), inner, body, (0, my, mz), scale=S), inner)
            ty, tz = tongue_seat(front, my, mz, S)
            loc = (0, my + ty * S[1], mz + tz * S[2])
            if tongue:
                m = MB().add(sphere(0.55, seg(16), seg(8, 4)), s['tongue'], loc=(0, 0, 0.55 * 0.45), scale=(0.95, 0.75, 0.45)).obj(
                    f'{Id}_Mouth', body, loc, scale=S)
            else:
                m = empty(f'{Id}_Mouth', body, loc, scale=S)
            rig.add('Mouth', m)
            if body is not None:
                carve_mouth(rig, body)
        else:
            mb = MB().add(hemi(1.0, seg(32), seg(8, 4)), mm)
            if tongue:
                mb.add(sphere(0.55, seg(16), seg(8, 4)), s['tongue'], loc=(0, -0.5, -0.6), scale=(0.95, 0.75, 0.45))
            m = mb.obj(f'{Id}_Mouth', body, (0, my, mz), scale=S)
            rig.add('Mouth', m)
    if blush:
        out = []
        for sx in (-1, 1):
            x = sx * eye_dx * blush_dx
            z = eye_z + blush_dz * er
            out.append((x, front(x, z) + 0.12 * er, z))
        rig.blush = out
        rig.blush_r = blush_r * er
    return rig


def tongue_seat(front, my, mz, S, sink=0.05, margin=0.06):
    """Where a carved grin's tongue roots, in the grin's unit space (the hemi of radius 1 under the node at
    (0, my, mz), scale S): on the dent's floor, as far forward as it can be while no pose of the Mouth node
    (the clips' squash 0.22..1.2 on z, 0.6..1.2 on x) brings any of it in front of the body's surface front(x, z)."""
    rx, ry, rz = 0.55 * 0.95, 0.55 * 0.75, 0.55 * 0.45
    ty = (front(0, mz) - my) / S[1] + ry + margin
    while ty < 1 - ry:
        tz = -math.sqrt(max(0.0, 1 - ty * ty)) - sink
        ok = True
        for k in (0.22, 0.6, 1.0, 1.2):
            for w in (0.6, 1.0, 1.2):
                for i in range(7):
                    th = math.pi / 2 * i / 6
                    for j in range(16):
                        ph = 2 * math.pi * j / 16
                        x = rx * math.sin(th) * math.cos(ph) * w
                        y = ty - ry * math.cos(th)
                        z = tz + (rz + rz * math.sin(th) * math.sin(ph)) * k
                        bx, by, bz = x * S[0], my + y * S[1], mz + z * S[2]
                        if by < front(bx, bz) + margin * S[1]:
                            ok = False
        if ok:
            return ty, tz
        ty += 0.02
    raise SystemExit('tongue_seat: the tongue does not fit inside the dent')


def carve_mouth(rig, body):
    """Cut the dent face(mouth_carve=True) left on the rig into the body, now that it exists."""
    cut = getattr(rig, 'cut', None)
    if cut:
        carve(body, *cut)
        rig.cut = None


def add_blush(mb, rig, tilt=True):
    """The blush, merged into the body (it never moves on its own)."""
    s = std()
    for x, y, z in getattr(rig, 'blush', []):
        r = rig.blush_r
        mb.add(sphere(1.0, seg(16), seg(8, 4)), s['blush'], loc=(x, y, z), rot=(0, 0, R(-18 * (1 if x > 0 else -1))) if tilt else (0, 0, 0),
               scale=(r, r * 0.26, r * 0.64))


def make_body(rig, mb, blush=True, loc=(0, 0, 0)):
    """The Body node from a builder (blush merged in); face parts made before it are hung on it."""
    if blush:
        add_blush(mb, rig)
    body = mb.obj(f'{rig.Id}_Body', rig.root, loc)
    rig.add('Body', body)
    carve_mouth(rig, body)
    for k, ob in rig.n.items():
        if ob.parent is None and ob is not body:
            ob.parent = body
            ob.location = ob.location - Vector(loc)
    return body


def feet(rig, body, dx, hip, foot=(0.14, 0.19, 0.09), mat=None, toe=0.05, leg=None, leg_mat=None, extra=None, splay=0.0):
    """Leg_L / Leg_R: a pivot at the hip and a rounded foot whose sole is on the ground (z = 0 at rest);
    leg = (radius) adds a stubby leg from hip to foot. extra(mb, sx) adds toes or a boot cuff."""
    for side, sx in (('L', -1), ('R', 1)):
        mb = MB()
        rx, ry, rz = foot
        mb.add(sphere(1.0, seg(18), seg(9, 4)), mat, loc=(0, -toe, -(hip - rz)), rot=(0, 0, R(sx * splay)), scale=(rx, ry, rz))
        if leg:
            mb.add(cyl(leg, hip - rz, seg(12), z0=-(hip - rz), bevel=leg * 0.3), leg_mat or mat)
        if extra:
            extra(mb, sx)
        ob = mb.obj(f'{rig.Id}_Leg_{side}', body, (sx * dx, 0, hip))
        rig.add(f'Leg_{side}', ob)
    rig.u['lift'] = hip * 0.35


# ---------------------------------------------------------------- arms with mitten hands
def arms(rig, body, x, z, *, length=0.78, r_arm=0.155, r_hand=0.25, tilt=38.0, y=0.0, arm_mat, hand_mat,
         thumb=True, hand_scale=(1, 1, 1), segs=16, hand=None):
    """Sendy's arms: a shoulder pivot on each side (rotate it, not the arm), a capsule arm and a mitten hand.
    x is the shoulder's distance from the middle; length, r_arm and r_hand are Sendy's 0.78 / 0.155 / 0.25."""
    Id = rig.Id
    for side, sx in (('L', -1), ('R', 1)):
        sh = empty(f'{Id}_Shoulder_{side}', body, (sx * x, y, z), (0, R(sx * tilt), 0), kind='SPHERE', size=0.08)
        rig.add(f'Shoulder_{side}', sh)
        a = part(f'{Id}_Arm_{side}', cyl(r_arm, length, seg(segs), z0=-length / 2, bevel=r_arm * 0.38), arm_mat, sh,
                 (sx * (length / 2 + 0.07 * length / 0.78), 0, 0), rot=(0, R(90), 0))
        rig.add(f'Arm_{side}', a)
        hx = sx * (length + 0.12 * length / 0.78)
        if hand:
            h = hand(rig, side, sx, sh, hx)
        else:
            mb = MB().add(sphere(r_hand, seg(segs + 4), seg(segs + 4) // 2), hand_mat, scale=hand_scale)
            if thumb:
                mb.add(sphere(r_hand * 0.42, seg(12), seg(6, 4)), hand_mat, loc=(-sx * r_hand * 0.15, -r_hand * 0.62, r_hand * 0.55),
                       scale=(1, 0.9, 1.15))
            h = mb.obj(f'{Id}_Hand_{side}', sh, (hx, 0, 0))
        rig.add(f'Hand_{side}', h)
    rig.u['tilt'] = tilt
    return rig


def hand_attach(rig, scale=1.0):
    """Attach_Hand_R: in the right mitten, turned back upright at rest so a held item stands up."""
    h = rig.n['Hand_R']
    sh = rig.n['Shoulder_R']
    q = sh.matrix_basis.to_quaternion().inverted()
    e = empty('Attach_Hand_R', h, (0, 0, 0), q.to_euler(), (scale, scale, scale), size=0.1)
    rig.attach['Attach_Hand_R'] = e
    return e


def flame(rig, body, z, scale=1.0, y=0.0):
    """Sendy's exhaust: an empty pivot (scale it for thrust) with an outer and a core cone."""
    s = std()
    Id = rig.Id
    piv = empty(f'{Id}_Flame', body, (0, y, z), kind='SINGLE_ARROW', size=0.3 * scale)
    rig.add('Flame', piv)
    part(f'{Id}_Flame_Outer', cone(0.44 * scale, 1.35 * scale, 20, z0=-0.675 * scale), s['flame'], piv,
         (0, 0, -0.67 * scale), rot=(R(180), 0, 0))
    part(f'{Id}_Flame_Core', cone(0.21 * scale, 0.62 * scale, 16, z0=-0.31 * scale), s['core'], piv,
         (0, 0, -0.31 * scale), rot=(R(180), 0, 0))
    return piv


def attach(rig, name, parent, loc, scale=1.0, rot=(0, 0, 0)):
    """An attachment empty (Attach_Head / _Face / _Back / _Hand_R). Items are made for the Sendling's; an
    empty's uniform scale makes a Sendling-sized item fit a bigger or smaller head."""
    e = empty(name, parent, loc, rot, (scale, scale, scale), size=0.12)
    rig.attach[name] = e
    return e


# ---------------------------------------------------------------- the pose rig
REST = dict(bx=0, by=0, bz=0, pitch=0, roll=0, yaw=0, squash=0,
            armL=0, armR=0, armLf=0, armRf=0, armLs=0, armRs=0,
            brow=0, browUp=0, shut=0, wink=0, lookX=0, lookY=0, mouth=1, mouthW=1,
            flame=1, flameW=1, legL=0, legR=0, liftL=0, liftR=0, spin=0)


class Rig:
    """The named nodes of one character and the pose that drives them. A pose is a dict of the REST keys:
    body offset (bx, by, bz; by > 0 is backward), lean (pitch > 0 forward, roll, yaw in degrees), squash
    (> 0 flat, < 0 tall); arm raise / forward sweep / walking swing in degrees; brow (> 0 lifts the inner ends,
    < 0 the cross V), browUp, shut / wink (0..1), look (-1..1), mouth (1 = rest open, 0 shut), mouthW, flame,
    legs (swing in degrees, lift). Species hooks read their own keys (tail, ears, wheel ...)."""
    def __init__(self, Id, kind):
        self.Id = Id
        self.kind = kind
        self.root = empty(Id, None, kind='PLAIN_AXES', size=0.5)
        self.n = {}
        self.attach = {}
        self.hooks = []
        self.u = dict(look=0.1, brow=0.1, lift=0.12, tilt=38.0)
        self.clips = {}
        self.fns = {}
        self.extra = {}

    def add(self, part_, ob):
        self.n[part_] = ob
        return ob

    def capture(self):
        """Record the rest pose (and switch every node to quaternions, which the clips key)."""
        for ob in self.n.values():
            if ob.rotation_mode != 'QUATERNION':
                q = ob.rotation_euler.to_quaternion()
                ob.rotation_mode = 'QUATERNION'
                ob.rotation_quaternion = q
        self.base = {k: (ob.location.copy(), ob.rotation_quaternion.copy(), ob.scale.copy()) for k, ob in self.n.items()}

    def apply(self, p):
        g = lambda k: p.get(k, REST.get(k, 0.0))
        for k, ob in self.n.items():
            l, q, s = self.base[k]
            ob.location, ob.rotation_quaternion, ob.scale = l.copy(), q.copy(), s.copy()
        n = self.n
        if 'Body' in n:
            l, q, s = self.base['Body']
            b = n['Body']
            b.location = l + Vector((g('bx'), g('by'), g('bz')))
            b.rotation_quaternion = Euler((R(g('pitch')), R(g('roll')), R(g('yaw') + g('spin')))).to_quaternion() @ q
            sq = g('squash')
            b.scale = (s[0] * (1 + 0.45 * sq), s[1] * (1 + 0.45 * sq), s[2] * (1 - sq))
        for side, sx in (('L', -1), ('R', 1)):
            k = 'Shoulder_' + side
            if k in n:
                l, q, s = self.base[k]
                n[k].rotation_quaternion = (Quaternion((1, 0, 0), R(-g('arm' + side + 's'))) @ Quaternion((0, 0, 1), R(-sx * g('arm' + side + 'f')))
                                            @ Quaternion((0, 1, 0), R(-sx * g('arm' + side))) @ q)
            k = 'Brow_' + side
            if k in n:
                l, q, s = self.base[k]
                n[k].rotation_quaternion = Quaternion((0, 1, 0), R(sx * g('brow'))) @ q
                n[k].location = l + Vector((0, 0, g('browUp') * self.u['brow']))
            k = 'Eye_' + side
            if k in n:
                l, q, s = self.base[k]
                shut = max(g('shut'), g('wink') if side == 'L' else 0.0)
                n[k].scale = (s[0], s[1], s[2] * (1 - 0.92 * min(1.0, shut)))
            k = 'Pupil_' + side
            if k in n:
                l, q, s = self.base[k]
                n[k].location = l + Vector((g('lookX') * self.u['look'], 0, g('lookY') * self.u['look']))
            k = 'Leg_' + side
            if k in n:
                l, q, s = self.base[k]
                n[k].rotation_quaternion = Quaternion((1, 0, 0), R(-g('leg' + side))) @ q
                n[k].location = l + Vector((0, 0, g('lift' + side) * self.u['lift']))
        if 'Mouth' in n:
            l, q, s = self.base['Mouth']
            n['Mouth'].scale = (s[0] * g('mouthW'), s[1], s[2] * (0.22 + 0.78 * g('mouth')))
        if 'Flame' in n:
            l, q, s = self.base['Flame']
            n['Flame'].scale = (s[0] * g('flameW'), s[1] * g('flameW'), s[2] * g('flame'))
        for h in self.hooks:
            h(self, p, g)

    def rest(self):
        self.apply({})


def _close(a, b, eps=1e-5):
    return all(abs(x - y) <= eps for x, y in zip(a, b))


def clip(rig, name, dur, fn, loop=True, fps=FPS):
    """Key one clip: fn(u) gives the pose at u = 0..1 of the clip. Each node that moves gets its own action,
    pushed onto an NLA track named after the clip (muted, so the rest pose stays the rest pose); the exporter
    joins the tracks of one name into one glTF animation. A looping clip's last key is its first."""
    n = max(2, int(round(dur * fps)))
    rec = {k: [] for k in rig.n}
    for i in range(n + 1):
        u = i / n
        p = dict(fn(u if not (loop and i == n) else 0.0))
        p['_u'] = 0.0 if (loop and i == n) else u
        p['_clip'] = name
        p['_dur'] = n / fps
        rig.apply(p)
        for k, ob in rig.n.items():
            rec[k].append((tuple(ob.location), tuple(ob.rotation_quaternion), tuple(ob.scale)))
    moved = 0
    for k, ob in rig.n.items():
        vals = rec[k]
        bl, bq, bs = rig.base[k]
        chans = []
        for ci, path, base in ((0, 'location', bl), (1, 'rotation_quaternion', bq), (2, 'scale', bs)):
            series = [v[ci] for v in vals]
            if all(_close(s_, base) for s_ in series):
                continue
            if ci == 1:
                fixed = [series[0]]
                for q in series[1:]:
                    if sum(a * b for a, b in zip(q, fixed[-1])) < 0:
                        q = tuple(-c for c in q)
                    fixed.append(q)
                series = fixed
            chans.append((path, series))
        if not chans:
            continue
        moved += 1
        act = bpy.data.actions.new(f'{name}|{ob.name}')
        ad = ob.animation_data or ob.animation_data_create()
        for path, series in chans:
            for comp in range(len(series[0])):
                fc = act.fcurves.new(path, index=comp)
                fc.keyframe_points.add(len(series))
                for i, v in enumerate(series):
                    kp = fc.keyframe_points[i]
                    kp.co = (i, v[comp])
                    kp.interpolation = 'LINEAR'
                fc.update()
        ad.action = None
        tr = ad.nla_tracks.new()
        tr.name = name
        tr.strips.new(name, 0, act)
        tr.mute = True
    rig.rest()
    rig.clips[name] = dict(dur=round(n / fps, 4), loop=loop)
    rig.fns[name] = (fn, n / fps)
    return moved


def pose_at(rig, name, u):
    """The pose of clip name at u (for contact sheets)."""
    fn, dur = rig.fns[name]
    p = dict(fn(u)); p['_u'] = u; p['_clip'] = name; p['_dur'] = dur
    return p


# ---------------------------------------------------------------- easing and motion helpers
def wave(u, k=1, ph=0.0):
    """A sine with k whole periods over the clip, so a loop closes."""
    return math.sin(2 * math.pi * (k * u + ph))


def bounce(u, k=1, ph=0.0):
    """|sin|: k hops over the clip."""
    return abs(math.sin(math.pi * (k * u + ph)))


def smoothstep(a, b, x):
    t = max(0.0, min(1.0, (x - a) / (b - a))) if b != a else (1.0 if x >= b else 0.0)
    return t * t * (3 - 2 * t)


def back_out(t):
    c = 1.70158
    v = t - 1
    return 1 + (c + 1) * v ** 3 + c * v ** 2


def blink(u, at=0.8, w=0.09):
    """A blink centred at u = at."""
    d = abs(u - at)
    return max(0.0, 1 - d / w) ** 0.7 if d < w else 0.0


def keys(u, track):
    """Piecewise smooth interpolation through [(u, value), ...]."""
    if u <= track[0][0]:
        return track[0][1]
    for (u0, v0), (u1, v1) in zip(track, track[1:]):
        if u <= u1:
            t = (u - u0) / (u1 - u0) if u1 > u0 else 1.0
            t = t * t * (3 - 2 * t)
            return v0 + (v1 - v0) * t
    return track[-1][1]


# ---------------------------------------------------------------- the clip sets
# The Sendling's highest arm raise (degrees from rest, where the arms point 40° below level): 5° above level. Higher,
# an arm runs up the hull's side through what is worn there (glasses' arms, headphones, hair, a visor). While it
# wears something, avatar.js keepArms also holds its arms within 30° below level and 20° of straight out.
SENDLING_REACH = 45


def clips_character(rig, spec=None):
    """The Sendling's full set (UNIVERSE §3): Idle, Walk, Run, Jump, Fall, Land, Wave, Talk, Cheer, Dance."""
    sp = dict(flame_idle=0.55, walk=0.84, run=0.56, hop=0.07)
    top = SENDLING_REACH
    sp.update(spec or {})
    fi = sp['flame_idle']

    def idle(u):
        b = blink(u, 0.78)
        return dict(bz=0.022 * wave(u), squash=0.025 * wave(u, 1, 0.25), roll=1.6 * wave(u, 1, 0.1), pitch=1.2 * wave(u, 1, 0.6),
                    armL=7 * wave(u, 1, 0.18), armR=7 * wave(u, 1, 0.18), armLf=4 * wave(u), armRf=4 * wave(u),
                    shut=b, flame=fi * (1 + 0.18 * wave(u, 4)), flameW=1 + 0.08 * wave(u, 5), lookX=0.12 * wave(u, 1, 0.3),
                    brow=2 * wave(u, 1, 0.5))
    clip(rig, 'Idle', 2.0, idle)

    def walk(u):
        # a bouncy waddle-hop: two steps a cycle, the body rocking onto each foot, arms swinging against the legs
        s = wave(u)
        hop = bounce(u, 2)
        return dict(bz=sp['hop'] * hop, squash=0.06 * (0.5 - hop) * 1.2, roll=7 * s, pitch=5 + 1.5 * wave(u, 2),
                    yaw=4 * s, legL=26 * s, legR=-26 * s, liftL=max(0.0, s) * 0.9, liftR=max(0.0, -s) * 0.9,
                    armLs=-28 * s, armRs=28 * s, armL=6, armR=6, flame=fi * (1 + 0.15 * wave(u, 4)),
                    brow=4, browUp=0.25, mouthW=1.05, lookY=-0.1)
    clip(rig, 'Walk', sp['walk'], walk)

    def run(u):
        s = wave(u)
        hop = bounce(u, 2)
        return dict(bz=sp['hop'] * 1.6 * hop, squash=0.09 * (0.45 - hop), roll=5 * s, pitch=16 + 2 * wave(u, 2), yaw=6 * s,
                    legL=30 * s, legR=-30 * s, liftL=max(0.0, s) * 1.0, liftR=max(0.0, -s) * 1.0,
                    armLs=-50 * s, armRs=50 * s, armL=18, armR=18, armLf=-10, armRf=-10,
                    flame=1.7 + 0.3 * wave(u, 4), flameW=1.15, brow=-8, browUp=0.1, mouth=1.15, mouthW=1.1, lookY=-0.2)
    clip(rig, 'Run', sp['run'], run)

    def jump(u):
        # crouch, spring, stretch into the air (the client lifts the character; Fall carries on from here)
        c = keys(u, [(0, 0), (0.28, 1), (0.5, -0.6), (1, -0.35)])
        # arms up and out, as far as SENDLING_REACH
        arms_ = keys(u, [(0, 0), (0.28, -10), (0.55, top), (1, top - 4)])
        return dict(squash=0.22 * c, bz=-0.04 * max(0.0, c), pitch=keys(u, [(0, 0), (0.28, 10), (0.6, -4), (1, -2)]),
                    armL=arms_, armR=arms_, legL=keys(u, [(0, 0), (0.5, 0), (1, -14)]), legR=keys(u, [(0, 0), (0.5, 0), (1, 14)]),
                    liftL=keys(u, [(0, 0), (0.5, 0.3), (1, 0.8)]), liftR=keys(u, [(0, 0), (0.5, 0.3), (1, 0.8)]),
                    flame=keys(u, [(0, fi), (0.3, fi * 0.6), (0.5, 2.3), (1, 1.6)]), flameW=keys(u, [(0, 1), (0.5, 1.25), (1, 1.1)]),
                    brow=keys(u, [(0, 0), (0.3, -8), (0.6, 14), (1, 12)]), browUp=keys(u, [(0, 0), (0.6, 1), (1, 0.9)]),
                    mouth=keys(u, [(0, 1), (0.3, 0.4), (0.6, 1.25), (1, 1.15)]), lookY=keys(u, [(0, 0), (0.6, 0.6), (1, 0.4)]))
    clip(rig, 'Jump', 0.5, jump, loop=False)

    def fall(u):
        s = wave(u)
        return dict(squash=-0.08, armL=top - 6 + 6 * s, armR=top - 6 - 6 * s, armLf=10 * wave(u, 1, 0.25), armRf=-10 * wave(u, 1, 0.25),
                    legL=-14 + 10 * s, legR=14 - 10 * s, liftL=0.8, liftR=0.8, roll=3 * s, pitch=-3,
                    flame=1.2 + 0.4 * wave(u, 3), brow=16, browUp=1.0, mouth=0.75, mouthW=0.7, lookY=-0.5, shut=0.0)
    clip(rig, 'Fall', 0.6, fall)

    def land(u):
        c = keys(u, [(0, -0.1), (0.18, 1), (0.45, -0.3), (0.7, 0.1), (1, 0)])
        a = keys(u, [(0, top - 4), (0.18, 20), (0.5, 34), (1, 0)])
        return dict(squash=0.24 * c, bz=-0.03 * max(0.0, c), armL=a, armR=a, pitch=keys(u, [(0, 0), (0.2, 8), (1, 0)]),
                    flame=keys(u, [(0, 1.2), (0.2, 0.3), (1, fi)]), shut=keys(u, [(0, 0), (0.18, 0.6), (0.45, 0), (1, 0)]),
                    brow=keys(u, [(0, 14), (0.2, -4), (1, 0)]), mouth=keys(u, [(0, 0.8), (0.2, 0.5), (1, 1)]))
    clip(rig, 'Land', 0.4, land, loop=False)

    clips_social(rig, fi, reach=top)

    def dance(u):
        s = wave(u, 2)
        hop = bounce(u, 4)
        return dict(bz=0.05 * hop, squash=0.07 * (0.5 - hop), roll=9 * s, yaw=22 * wave(u, 1), pitch=2,
                    armL=keys(u, [(0, top - 20), (0.25, top), (0.5, top - 20), (0.75, top - 11), (1, top - 20)]),
                    armR=keys(u, [(0, top - 11), (0.25, top - 20), (0.5, top - 11), (0.75, top), (1, top - 11)]),
                    armLf=20 * wave(u, 2, 0.25), armRf=-20 * wave(u, 2, 0.25),
                    legL=18 * s, legR=-18 * s, liftL=max(0.0, s) * 0.8, liftR=max(0.0, -s) * 0.8,
                    flame=fi * (1.2 + 0.4 * wave(u, 4)), brow=12, browUp=0.8, shut=0.1, mouthW=1.12, mouth=1.1)
    clip(rig, 'Dance', 1.6, dance)


def clips_social(rig, fi=1.0, walk=None, reach=None):
    """Wave, Talk, Cheer: every character and NPC has them. reach caps how far up an arm goes (the Sendling's
    SENDLING_REACH)."""
    up = (lambda a: a) if reach is None else (lambda a: min(a, reach))

    def wave_(u):
        w = wave(u, 2)
        return dict(armR=up(122 + 18 * w) if reach is None else reach - 10 + 10 * w, armRf=-28, armL=8 + 4 * wave(u), yaw=12, roll=-2 + 2 * w, bz=0.01 * bounce(u, 2),
                    brow=12, browUp=0.7, mouthW=1.1, mouth=1.05, shut=0.05, flame=fi * (1 + 0.15 * wave(u, 4)), lookX=0.2)
    clip(rig, 'Wave', 1.2, wave_)

    def talk(u):
        # a mouth that moves in words, not a metronome; brows and a hand that go with it
        m = 0.55 + 0.45 * abs(math.sin(2 * math.pi * 3 * u)) * (0.6 + 0.4 * math.sin(2 * math.pi * 2 * u + 1.1))
        return dict(mouth=m, mouthW=0.92 + 0.08 * wave(u, 3), brow=5 + 5 * wave(u, 2, 0.1), browUp=0.3 + 0.3 * bounce(u, 2),
                    armR=up(34 + 16 * wave(u, 2)), armRf=(34 + 10 * wave(u, 2, 0.3)) if reach is None else 27 + 6 * wave(u, 2, 0.3), armL=10 + 6 * wave(u, 1, 0.4),
                    pitch=2 * wave(u, 2), roll=2 * wave(u, 1), yaw=5 * wave(u, 1, 0.2), bz=0.008 * bounce(u, 4),
                    shut=blink(u, 0.62, 0.06), lookX=0.1 * wave(u, 1), flame=fi * (1 + 0.15 * wave(u, 4)))
    clip(rig, 'Talk', 1.6, talk)

    def cheer(u):
        hop = bounce(u, 2)
        w = wave(u, 2)
        a = 128 + 14 * w if reach is None else reach - 8 + 6 * w
        return dict(bz=0.06 * hop, squash=0.08 * (0.5 - hop), armL=a, armR=a, armLf=-8, armRf=-8,
                    brow=16, browUp=1.0, shut=0.12, mouth=1.2, mouthW=1.15, pitch=-4, roll=3 * wave(u, 1), lookY=0.2,
                    flame=fi * (1.5 + 0.4 * w), flameW=1.15, legL=8 * w, legR=-8 * w, liftL=0.3 * hop, liftR=0.3 * hop)
    clip(rig, 'Cheer', 1.0, cheer)


def clips_npc(rig, fi=1.0, walk_dur=0.9, hop=0.05, sway=1.0):
    """An NPC's set: Idle, Walk (they wander near their posts), Talk, Wave, Cheer."""
    def idle(u):
        return dict(bz=0.02 * wave(u), squash=0.025 * wave(u, 1, 0.25), roll=1.8 * sway * wave(u, 1, 0.1), pitch=1.2 * wave(u, 1, 0.6),
                    armL=7 * wave(u, 1, 0.18), armR=7 * wave(u, 1, 0.18), armLf=4 * wave(u), armRf=4 * wave(u),
                    shut=blink(u, 0.78), flame=fi * (1 + 0.15 * wave(u, 4)), lookX=0.12 * wave(u, 1, 0.3))
    clip(rig, 'Idle', 2.0, idle)

    def walk(u):
        s = wave(u)
        h = bounce(u, 2)
        return dict(bz=hop * h, squash=0.05 * (0.5 - h), roll=6 * sway * s, pitch=4, yaw=3 * s,
                    legL=24 * s, legR=-24 * s, liftL=max(0.0, s) * 0.8, liftR=max(0.0, -s) * 0.8,
                    armLs=-24 * s, armRs=24 * s, armL=6, armR=6, flame=fi * (1 + 0.15 * wave(u, 4)), brow=3)
    clip(rig, 'Walk', walk_dur, walk)
    clips_social(rig, fi)


def clips_creature(rig):
    """A Glitchling's set: Idle, Hop, Hit, Faint, Happy."""
    def idle(u):
        return dict(bz=0.02 * bounce(u, 2), squash=0.05 * wave(u, 2, 0.25), roll=3 * wave(u), shut=blink(u, 0.7),
                    lookX=0.25 * wave(u, 1, 0.3), armL=10 * wave(u, 2), armR=10 * wave(u, 2))
    clip(rig, 'Idle', 1.6, idle)

    def hop(u):
        h = bounce(u, 1)
        c = keys(u, [(0, 0.2), (0.12, -0.15), (0.5, -0.1), (0.88, -0.1), (1, 0.2)])
        return dict(bz=rig.extra.get('hop', 0.25) * h, squash=c, pitch=-6 * h, armL=60 * h, armR=60 * h, legL=-15 * h, legR=-15 * h,
                    brow=6 * h, browUp=0.6 * h, mouth=1 + 0.2 * h)
    clip(rig, 'Hop', 0.6, hop)

    def hit(u):
        k = keys(u, [(0, 0), (0.15, 1), (0.6, 0.6), (1, 0)])
        return dict(by=0.12 * k * rig.extra.get('size', 1), pitch=-18 * k, squash=0.18 * k, shut=keys(u, [(0, 0), (0.1, 1), (0.7, 1), (1, 0)]),
                    brow=-14 * k, mouth=1 - 0.6 * k, mouthW=1 - 0.3 * k, armL=70 * k, armR=70 * k, roll=6 * wave(u, 2) * k)
    clip(rig, 'Hit', 0.45, hit, loop=False)

    def faint(u):
        w = keys(u, [(0, 0), (0.15, 1), (0.35, -1), (0.5, 0.6), (0.6, 0)])
        t = smoothstep(0.5, 0.92, u)
        return dict(roll=10 * w + 84 * t, bx=0.35 * t * rig.extra.get('size', 1) * 0.5, bz=-0.02 * t,
                    shut=keys(u, [(0, 0), (0.2, 0.5), (0.5, 1), (1, 1)]), brow=keys(u, [(0, 0), (0.3, 12), (1, 10)]),
                    mouth=keys(u, [(0, 1), (0.3, 0.4), (1, 0.5)]), squash=keys(u, [(0, 0), (0.88, 0), (0.94, 0.15), (1, 0.05)]),
                    armL=keys(u, [(0, 0), (0.3, 40), (1, 20)]), armR=keys(u, [(0, 0), (0.3, 40), (1, 20)]))
    clip(rig, 'Faint', 1.0, faint, loop=False)

    def happy(u):
        h = bounce(u, 2)
        return dict(bz=0.6 * rig.extra.get('hop', 0.25) * h, squash=0.12 * (0.4 - h), yaw=14 * wave(u), roll=6 * wave(u, 2), shut=0.15 * h, brow=14, browUp=1.0, mouth=1.25, mouthW=1.15, lookY=0.2,
                    armL=100 + 30 * wave(u, 2), armR=100 + 30 * wave(u, 2))
    clip(rig, 'Happy', 0.8, happy)


# ---------------------------------------------------------------- expressions (portraits)
EXPR = {
    'neutral': dict(),
    # Sendy's delight (the videos' grin): eyes wide open, brows lifted, the big grin, arms up
    'happy': dict(brow=16, browUp=1.0, mouth=1.25, mouthW=1.16, lookY=0.18, armL=62, armR=62, squash=-0.05, pitch=-3),
    'talk': dict(mouth=0.62, mouthW=0.94, brow=7, browUp=0.45, armR=40, armRf=36, lookX=0.15, yaw=4),
}


# ---------------------------------------------------------------- records, bounds and export
def tris_of(objs):
    dg = bpy.context.evaluated_depsgraph_get()
    t = 0
    for o in objs:
        if o.type != 'MESH':
            continue
        e = o.evaluated_get(dg)
        me = e.to_mesh()
        me.calc_loop_triangles()
        t += len(me.loop_triangles)
        e.to_mesh_clear()
    return t


def bounds(objs, skip=('Attach_',)):
    bpy.context.view_layer.update()
    dg = bpy.context.evaluated_depsgraph_get()
    lo = Vector((1e9, 1e9, 1e9)); hi = Vector((-1e9, -1e9, -1e9))
    for o in objs:
        if o.type != 'MESH' or o.name.startswith(skip) or o.hide_render:
            continue
        e = o.evaluated_get(dg)
        me = e.to_mesh()
        mw = o.matrix_world
        for v in me.vertices:
            w = mw @ v.co
            lo = Vector(map(min, lo, w)); hi = Vector(map(max, hi, w))
        e.to_mesh_clear()
    return lo, hi


def tree(root):
    out = [root]
    for c in root.children:
        out += tree(c)
    return out


def export_glb(path):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    bpy.context.scene.frame_set(0)
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', export_yup=True, export_apply=True,
                              export_texcoords=False, export_normals=True, export_tangents=False,
                              export_materials='EXPORT', export_cameras=False, export_lights=False, export_extras=False,
                              export_animations=True, export_animation_mode='NLA_TRACKS', export_force_sampling=False,
                              export_optimize_animation_size=False, export_def_bones=False, export_skins=False,
                              export_morph=False, use_selection=False)


def record(kind, key, data):
    os.makedirs(RECORDS, exist_ok=True)
    with open(os.path.join(RECORDS, f'{kind}-{key}.json'), 'w') as fh:
        json.dump(data, fh, indent=1, sort_keys=True)


def finish(rig, file, kind, key, budget, extra=None):
    """Rest pose, budget check, GLB export and the build record the manifest is written from."""
    rig.rest()
    objs = tree(rig.root)
    t = tris_of(objs)
    lo, hi = bounds(objs)
    if t > budget:
        raise SystemExit(f'{key}: {t} triangles is over the {budget} budget')
    path = os.path.join(MODELS, file)
    export_glb(path)
    rec = dict(kind=kind, id=key, root=rig.root.name, file=file, tris=t, budget=budget,
               height=round(hi.z - min(0.0, lo.z), 3), floor=round(lo.z, 3),
               bbox=[[round(v, 3) for v in (lo.x, lo.z, -hi.y)], [round(v, 3) for v in (hi.x, hi.z, -lo.y)]],
               nodes=sorted(o.name for o in objs), clips=rig.clips, attach=sorted(rig.attach), bytes=os.path.getsize(path))
    rec.update(extra or {})
    record(kind, key, rec)
    print(f'BUILT {kind} {key}: {t} tris, {rec["height"]} tall, {len(rig.clips)} clips, {rec["bytes"]} bytes', flush=True)
    return rec


# ---------------------------------------------------------------- Sendy's render stage (scripts/sendy-3d.py)
STAGE_SPAN = 3.4      # a subject is drawn at the size Sendy fills on his stage


def stage():
    """The video stage: an ortho camera looking down +Y, key / fill / lime-rim / warm-rim area lights,
    transparent film, view transform Standard (AgX washes the lime out)."""
    sc = bpy.context.scene
    if 'Cam' in bpy.data.objects:
        return bpy.data.objects['Cam'], bpy.data.objects['FlameL']
    sc.render.engine = 'BLENDER_EEVEE_NEXT'
    sc.render.film_transparent = True
    sc.eevee.taa_render_samples = 16
    sc.view_settings.view_transform = 'Standard'; sc.view_settings.look = 'None'
    sc.view_settings.exposure = 0; sc.view_settings.gamma = 1
    sc.display_settings.display_device = 'sRGB'
    w = bpy.data.worlds.new('W'); sc.world = w; w.use_nodes = True
    bg = w.node_tree.nodes['Background']; bg.inputs[0].default_value = (0.03, 0.045, 0.02, 1); bg.inputs[1].default_value = 0.9
    cd = bpy.data.cameras.new('Cam'); cd.type = 'ORTHO'; cd.ortho_scale = 8.0
    cam = link(bpy.data.objects.new('Cam', cd)); sc.camera = cam
    cam.location = (0, -12, -0.6); cam.rotation_euler = (R(90), 0, 0)

    def light(name, kind, loc, energy, color, size=1.0):
        ld = bpy.data.lights.new(name, kind); ld.energy = energy; ld.color = color
        if kind == 'AREA':
            ld.size = size
        lo = link(bpy.data.objects.new(name, ld)); lo.location = loc
        lo.rotation_euler = (Vector((0, 0, 0)) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()
        return lo
    light('Key', 'AREA', (-4.5, -6, 5), 950, (1, 0.97, 0.9), 4)
    light('Fill', 'AREA', (5, -5, 0.5), 280, (0.75, 0.85, 1.0), 5)
    light('RimG', 'AREA', (3.5, 4.5, 3), 1000, (0.72, 1.0, 0.25), 3)
    light('RimL', 'AREA', (-4, 4, -1), 450, (1.0, 0.75, 0.35), 3)
    fl = light('FlameL', 'POINT', (0, -0.8, -2.3), 0, (1.0, 0.55, 0.15))
    for mn, col, st in (('Neon_Flame', (1.0, 0.144, 0.002, 1), 1.0), ('Neon_FlameCore', (1.0, 0.515, 0.007, 1), 1.6)):
        if mn in bpy.data.materials:
            b = bpy.data.materials[mn].node_tree.nodes['Principled BSDF']
            b.inputs['Emission Color'].default_value = col; b.inputs['Emission Strength'].default_value = st
    return cam, fl


class Framer:
    """Puts a subject on the stage at Sendy's size: its box (over every pose it is drawn in) is scaled to
    STAGE_SPAN and centred where Sendy stands; the camera frames that square."""
    def __init__(self, root, boxes, margin=1.1, yaw=0.0, pitch=0.0, center=None):
        lo = Vector((min(b[0].x for b in boxes), min(b[0].y for b in boxes), min(b[0].z for b in boxes)))
        hi = Vector((max(b[1].x for b in boxes), max(b[1].y for b in boxes), max(b[1].z for b in boxes)))
        self.root = root
        self.base = (root.location.copy(), root.rotation_euler.copy(), root.scale.copy())
        side = max(hi.x - lo.x, hi.z - lo.z)
        self.k = STAGE_SPAN / side
        c = (lo + hi) / 2 if center is None else Vector(center)
        self.c = c
        self.margin = margin
        self.yaw, self.pitch = yaw, pitch

    def on(self, cam):
        r = self.root
        r.rotation_mode = 'XYZ'
        r.scale = (self.k, self.k, self.k)
        r.rotation_euler = (R(self.pitch), 0, R(self.yaw))
        r.location = (-self.c.x * self.k, 0, -self.c.z * self.k - 0.3)
        cam.data.ortho_scale = STAGE_SPAN * self.margin
        cam.location = (0, -12, -0.3)

    def off(self):
        self.root.location, self.root.rotation_euler, self.root.scale = self.base


def posed_box(rig, pose, yaw=0.0, pitch=0.0):
    r = rig.root
    r.rotation_mode = 'XYZ'                 # a GLB loaded back has quaternion roots
    keep = (r.rotation_euler.copy(),)
    r.rotation_euler = (R(pitch), 0, R(yaw))
    rig.apply(pose)
    b = bounds(tree(r))
    r.rotation_euler = keep[0]
    rig.rest()
    return b


def render_png(path, res):
    sc = bpy.context.scene
    sc.render.resolution_x = sc.render.resolution_y = res
    sc.render.resolution_percentage = 100
    s = sc.render.image_settings
    s.file_format = 'PNG'; s.color_mode = 'RGBA'; s.color_depth = '16'; s.compression = 15
    sc.render.filepath = path
    bpy.ops.render.render(write_still=True)


# an exact area average in linear light, premultiplied (scripts/sendy-3d.py, part 4)
def load_px(path):
    im = bpy.data.images.load(path, check_existing=False)
    w, h = im.size
    a = np.empty(w * h * 4, dtype=np.float32); im.pixels.foreach_get(a)
    bpy.data.images.remove(im)
    return a.reshape(h, w, 4)[::-1]


def _weights(start, side, n, size):
    Wm = np.zeros((n, size), dtype=np.float64); step = side / n
    for j in range(n):
        a, b = start + j * step, start + (j + 1) * step
        for k in range(max(int(math.floor(a)), 0), min(int(math.ceil(b)), size)):
            Wm[j, k] = max(0.0, min(b, k + 1) - max(a, k))
        Wm[j] /= step
    return Wm


def to_srgb(c):
    c = np.clip(c, 0, 1)
    return np.where(c <= 0.0031308, c * 12.92, 1.055 * c ** (1 / 2.4) - 0.055)


def shrink(px, n):
    # a 16-bit PNG in Blender is a float buffer: scene-linear and already premultiplied
    h, w = px.shape[:2]
    Wy = _weights(0, h, n, h); Wx = _weights(0, w, n, w)
    a = px[..., 3].astype(np.float64); rgb = px[..., :3].astype(np.float64)
    A = Wy @ a @ Wx.T
    C = np.stack([Wy @ rgb[..., c] @ Wx.T for c in range(3)], -1)
    C = np.where(A[..., None] > 1e-6, C / np.maximum(A[..., None], 1e-6), 0)
    return np.concatenate([to_srgb(C), np.clip(A, 0, 1)[..., None]], -1).astype(np.float32)


def save_png(arr, path):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    h, w = arr.shape[:2]
    im = bpy.data.images.new(os.path.basename(path), w, h, alpha=True)
    im.colorspace_settings.name = 'sRGB'
    im.pixels.foreach_set(np.ascontiguousarray(arr[::-1]).ravel())
    sc = bpy.context.scene
    # save_render applies the scene's view transform: Standard keeps the values as they are (AgX would wash them out)
    sc.view_settings.view_transform = 'Standard'; sc.view_settings.look = 'None'
    sc.view_settings.exposure = 0; sc.view_settings.gamma = 1
    s = sc.render.image_settings
    s.file_format = 'PNG'; s.color_mode = 'RGBA'; s.color_depth = '8'; s.compression = 100
    im.save_render(path, scene=sc)
    bpy.data.images.remove(im)


def sprite(path, size, over=3):
    """Render the stage at over× and bring it down to size by an exact area average."""
    tmp = os.path.join(WORK, 'tmp', hashlib.sha1(path.encode()).hexdigest()[:12] + '.png')
    os.makedirs(os.path.dirname(tmp), exist_ok=True)
    render_png(tmp, size * over)
    save_png(shrink(load_px(tmp), size), path)
    os.remove(tmp)


def portraits(rig, key, exprs=None, yaw=14.0, flame=False, margin=1.12):
    """<key>-neutral / -happy / -talk.png at 256 px, one framing for all three so a swap never jumps."""
    exprs = exprs or EXPR
    cam, fl = stage()
    fl.data.energy = 220 if flame else 0
    boxes = [posed_box(rig, p, yaw) for p in exprs.values()]
    fr = Framer(rig.root, boxes, margin=margin, yaw=yaw)
    fr.on(cam)
    out = {}
    for name, p in exprs.items():
        rig.apply(p)
        path = os.path.join(PORTRAITS, f'{key}-{name}.png')
        sprite(path, 256)
        out[name] = f'img/meta/portraits/{key}-{name}.png'
    rig.rest()
    fr.off()
    return out


def card(rig, path, pose=None, yaw=30.0, span=3.6, z0=0.0, res=360, flame=False, label=None, pitch=0.0):
    """A contact-sheet card at a fixed world scale (span units square, the ground at the bottom), so cards
    side by side compare true sizes."""
    cam, fl = stage()
    fl.data.energy = 220 if flame else 0
    r = rig.root
    r.rotation_mode = 'XYZ'                 # a GLB loaded back has quaternion roots
    base = (r.location.copy(), r.rotation_euler.copy(), r.scale.copy())
    k = STAGE_SPAN / span
    r.scale = (k, k, k)
    r.rotation_euler = (R(pitch), 0, R(yaw))
    r.location = (0, 0, -0.3 - STAGE_SPAN / 2 - z0 * k + 0.06 * STAGE_SPAN)
    cam.data.ortho_scale = STAGE_SPAN
    cam.location = (0, -12, -0.3)
    lbl = None
    if label:
        cu = bpy.data.curves.new('lbl', 'FONT'); cu.body = label; cu.size = 0.2 * STAGE_SPAN / 3.4; cu.align_x = 'CENTER'
        lbl = link(bpy.data.objects.new('lbl', cu)); lbl.rotation_euler = (R(90), 0, 0)
        lbl.location = (0, -6, -0.3 - STAGE_SPAN / 2 + 0.03 * STAGE_SPAN)
        lbl.data.materials.append(M('Label', '#ffffff', emit='#ffffff', emit_str=1.0))
    rig.apply(pose or {})
    os.makedirs(os.path.dirname(path), exist_ok=True)
    sprite(path, res, over=2)
    rig.rest()
    if lbl:
        bpy.data.objects.remove(lbl)
    r.location, r.rotation_euler, r.scale = base


def tile(paths, cols, out, bg=(0.02, 0.012, 0.055)):
    """Contact sheet: cards in a grid on Sendy's night violet."""
    imgs = [load_px(p) if os.path.exists(p) else None for p in paths]
    h = max(i.shape[0] for i in imgs if i is not None)
    w = max(i.shape[1] for i in imgs if i is not None)
    rows = (len(imgs) + cols - 1) // cols
    sheet = np.zeros((rows * h, cols * w, 4), dtype=np.float32)
    sheet[..., :3] = bg; sheet[..., 3] = 1
    for i, im in enumerate(imgs):
        if im is None:
            continue
        ih, iw = im.shape[:2]
        y, x = (i // cols) * h + (h - ih) // 2, (i % cols) * w + (w - iw) // 2
        a = im[..., 3:4]
        # the cards are 8-bit sRGB straight alpha: blend in sRGB, it is only for looking at
        sheet[y:y + ih, x:x + iw, :3] = im[..., :3] * a + sheet[y:y + ih, x:x + iw, :3] * (1 - a)
    save_png(sheet, out)
