# Wearables on a Sendling: how deep each piece sinks into the body, how much of it lies on the body's surface (z-fight),
# and how far it floats, at rest and at its idle loop's extremes (avatar.js WIGGLE). Read-only: writes one JSON.
#   Blender -b --factory-startup --python audit.py -- <out.json> [only=<id,id>]
import bpy, json, sys, os, math
from mathutils import Vector, Matrix
from mathutils.bvhtree import BVHTree

PUB = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', '..', '..', 'public'))
argv = sys.argv[sys.argv.index('--') + 1:]
OUT = argv[0]
ONLY = None
if True:
    for a in argv:
        if a.startswith('only='):
            ONLY = set(a.split('=', 1)[1].split(','))

def imp(path):
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=path)
    return [o for o in bpy.data.objects if o not in before]

def drop(objs):
    for o in objs:
        bpy.data.objects.remove(o, do_unlink=True)
    for m in list(bpy.data.meshes):
        if m.users == 0:
            bpy.data.meshes.remove(m)

bpy.ops.wm.read_factory_settings(use_empty=True)
body = imp(os.path.join(PUB, 'models/meta/sendling.glb'))
dg = bpy.context.evaluated_depsgraph_get()
V, P = [], []
for o in body:
    if o.type != 'MESH':
        continue
    ev = o.evaluated_get(dg)
    me = ev.to_mesh()
    mw = o.matrix_world
    b = len(V)
    V += [mw @ v.co for v in me.vertices]
    P += [[b + i for i in p.vertices] for p in me.polygons]
    ev.to_mesh_clear()
bvh = BVHTree.FromPolygons(V, P)
ATT = {}
for o in body:
    n = o.name.split('.')[0]
    if n.startswith('Attach_'):
        ATT[n] = o.matrix_world.copy()
lo = min(v.z for v in V); hi = max(v.z for v in V)
print('SENDLING', len(V), 'verts, height', round(hi - lo, 3), 'attach', sorted(ATT))

def R(axis, a):
    return Matrix.Rotation(a, 4, axis)

# glTF local (x, y up, z forward) -> Blender local (x, -z, y): rx about X, ry about Z, rz about -Y
def wig(rx=0, ry=0, rz=0, x=0, y=0, z=0, s=1, across=1):
    S = Matrix.Diagonal((s * across, s * across, s, 1))   # (Blender: x and y across, z up)
    return Matrix.Translation((x, -z, y)) @ R('X', rx) @ R('Z', ry) @ R('Y', -rz) @ S

# avatar.js WIGGLE's extremes (glTF: y up, z forward)
POSES = {
    'head': [wig(ry=a, y=b) for a in (-0.06, 0.06) for b in (0, 0.012)],
    'face': [wig(z=0.004)],
    'eyes': [wig(z=0.006)],
    'hand': [wig(ry=a) for a in (-0.08, 0.08)],
    'handLeft': [wig(ry=a) for a in (-0.08, 0.08)],
    'back': [wig(z=-0.008, y=0.006)],
    'body': [wig(across=1.015)],
    'pet': [wig(y=a, ry=b) for a in (0, 0.12) for b in (-0.15, 0.15)],
    'backdrop': [wig(y=a, ry=b) for a in (0, 0.04) for b in (-0.1, 0.1)],
}
KIND = {'Attach_Head': 'head', 'Attach_Body': 'body', 'Attach_Back': 'back', 'Attach_Pet': 'pet', 'Attach_Backdrop': 'backdrop', 'Attach_Hand_R': 'hand', 'Attach_Hand_L': 'handLeft'}

def measure(pts, T, grip=None):
    deep = 0.0; inside = 0; skin = 0; mind = 9.0
    for p in pts:
        w = T @ p
        if grip is not None and (w - grip).length < 0.16:
            continue                                   # (a held thing's grip is inside the mitten)
        loc, nrm, _, d = bvh.find_nearest(w)
        if loc is None:
            continue
        mind = min(mind, d)
        if (w - loc).dot(nrm) < 0:
            inside += 1
            deep = max(deep, d)
        elif d < 0.006:
            skin += 1
    n = max(1, len(pts))
    return {'deep': round(deep, 4), 'inside': round(inside / n, 3), 'skin': round(skin / n, 3), 'gap': round(mind, 4)}

def items():
    wm = json.load(open(os.path.join(PUB, 'models/wardrobe/manifest.json')))
    for k, it in wm['items'].items():
        if it.get('file'): yield 'w' + k, it['slot'], it['attach'], os.path.join(PUB, it['file']), it.get('name')   # (a wrap, a trail, an element piece has none)
    mm = json.load(open(os.path.join(PUB, 'models/meta/manifest.json')))
    for k, it in mm['items'].items():
        if it.get('file') and it.get('attach'):
            yield 's:' + k, it['slot'], it['attach'], os.path.join(PUB, 'models/meta', it['file']), it.get('name')

out = []
for key, slot, attach, path, name in items():
    if ONLY and key not in ONLY:
        continue
    if not os.path.exists(path) or attach not in ATT:
        out.append({'id': key, 'slot': slot, 'error': 'missing file or attach'})
        continue
    objs = imp(path)
    pts = []
    for o in objs:
        if o.type != 'MESH':
            continue
        me = o.data
        mw = o.matrix_world
        vs = me.vertices
        step = max(1, len(vs) // 1500)
        pts += [mw @ vs[i].co for i in range(0, len(vs), step)]
    A = ATT[attach]
    kind = 'eyes' if slot == 'eyes' else 'face' if attach == 'Attach_Face' else KIND.get(attach, slot)
    grip = A.to_translation() if kind in ('hand', 'handLeft') else None
    rest = measure(pts, A, grip)
    worst = None
    for W in POSES.get(kind, []):
        m = measure(pts, A @ W, grip)
        if worst is None or m['deep'] > worst['deep']:
            worst = m
    out.append({'id': key, 'name': name, 'slot': slot, 'kind': kind, 'n': len(pts), 'rest': rest, 'loop': worst})
    drop(objs)
json.dump(out, open(OUT, 'w'), indent=0)
print('AUDITED', len(out))
