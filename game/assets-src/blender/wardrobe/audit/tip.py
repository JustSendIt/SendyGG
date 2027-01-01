# Head pieces whose crown covers round the Sendling's tip while the tip itself pokes through it.
import bpy, json, sys, os, math
from mathutils import Vector
from mathutils.bvhtree import BVHTree
PUB = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', '..', '..', 'public'))
OUT = sys.argv[sys.argv.index('--') + 1]
def imp(p):
    b = set(bpy.data.objects); bpy.ops.import_scene.gltf(filepath=p); return [o for o in bpy.data.objects if o not in b]
def bvh_of(objs):
    dg = bpy.context.evaluated_depsgraph_get(); V = []; P = []
    for o in objs:
        if o.type != 'MESH': continue
        ev = o.evaluated_get(dg); me = ev.to_mesh(); mw = o.matrix_world; b = len(V)
        V += [mw @ v.co for v in me.vertices]; P += [[b + i for i in p.vertices] for p in me.polygons]; ev.to_mesh_clear()
    return BVHTree.FromPolygons(V, P) if V else None, V
bpy.ops.wm.read_factory_settings(use_empty=True)
body = imp(os.path.join(PUB, 'models/meta/sendling.glb'))
BB, BV = bvh_of(body)
tip = max(BV, key=lambda v: v.z)
A = {o.name.split('.')[0]: o.matrix_world.copy() for o in body if o.name.startswith('Attach_')}['Attach_Head']
print('TIP', [round(c, 3) for c in tip])
down = Vector((0, 0, -1))
def hitz(bvh, x, y):
    loc, n, i, d = bvh.ray_cast(Vector((x, y, tip.z + 2)), down)
    return loc.z if loc else None
items = []
wm = json.load(open(os.path.join(PUB, 'models/wardrobe/manifest.json')))
items += [('w' + k, os.path.join(PUB, it['file'])) for k, it in wm['items'].items() if it.get('attach') == 'Attach_Head']
mm = json.load(open(os.path.join(PUB, 'models/meta/manifest.json')))
items += [('s:' + k, os.path.join(PUB, 'models/meta', it['file'])) for k, it in mm['items'].items() if it.get('attach') == 'Attach_Head' and it.get('file')]
res = []
for key, path in items:
    objs = imp(path)
    for o in objs:
        if o.parent is None:
            o.matrix_world = A @ o.matrix_world
    bpy.context.view_layer.update()
    IB, _ = bvh_of(objs)
    if IB is None:
        res.append({'id': key, 'none': True}); continue
    def covered(x, y):
        hi, hb = hitz(IB, x, y), hitz(BB, x, y)
        return hi is not None and (hb is None or hi > hb + 0.003)
    ring = [covered(tip.x + 0.1 * math.cos(a), tip.y + 0.1 * math.sin(a)) for a in [k * math.pi / 4 for k in range(8)]]
    centre = covered(tip.x, tip.y)
    near = [covered(tip.x + 0.03 * math.cos(a), tip.y + 0.03 * math.sin(a)) for a in [k * math.pi / 3 for k in range(6)]]
    res.append({'id': key, 'ring': sum(ring), 'centre': centre, 'near': sum(near)})
    for o in objs: bpy.data.objects.remove(o, do_unlink=True)
json.dump(res, open(OUT, 'w'))
pokes = [r for r in res if r.get('ring', 0) >= 6 and (not r['centre'] or r['near'] < 6)]
print('POKES', len(pokes), [r['id'] for r in pokes])
