# Every wearable on a Sendling, rendered at rest (or at a pose), framed by slot, labelled, into 4x4 contact sheets.
#   Blender -b --factory-startup --python render.py -- <outdir> [only=<ids>] [pose=loop]
import bpy, json, sys, os, math
import numpy as np
from mathutils import Vector, Matrix

PUB = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', '..', '..', 'public'))
argv = sys.argv[sys.argv.index('--') + 1:]
OUT = argv[0]
ONLY = None
for a in argv:
    if a.startswith('only='):
        ONLY = a.split('=', 1)[1].split(',')
os.makedirs(os.path.join(OUT, 'cells'), exist_ok=True)
C = 360  # a cell's pixels

bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
sc.render.engine = 'BLENDER_EEVEE_NEXT'
sc.render.resolution_x = sc.render.resolution_y = C
sc.render.film_transparent = False
sc.world = bpy.data.worlds.new('w')
sc.world.use_nodes = True
sc.world.node_tree.nodes['Background'].inputs[0].default_value = (0.55, 0.6, 0.7, 1)
sc.world.node_tree.nodes['Background'].inputs[1].default_value = 0.9
sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN'))
sun.data.energy = 3.2
sun.rotation_euler = (math.radians(50), 0, math.radians(-35))
sc.collection.objects.link(sun)

def imp(path):
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=path)
    return [o for o in bpy.data.objects if o not in before]

body = imp(os.path.join(PUB, 'models/meta/sendling.glb'))
ATT = {o.name.split('.')[0]: o for o in body if o.name.startswith('Attach_')}
cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
sc.collection.objects.link(cam)
sc.camera = cam
cam.data.lens = 50
txt = bpy.data.objects.new('label', bpy.data.curves.new('label', 'FONT'))
sc.collection.objects.link(txt)
txt.data.size = 0.055
tm = bpy.data.materials.new('label')
tm.use_nodes = True
tm.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (0.02, 0.02, 0.05, 1)
txt.data.materials.append(tm)

VIEW = {  # target, distance, azimuth (deg from the front, toward +x), elevation
    'head': ((0, 0, 1.4), 3.2, 28, 14), 'face': ((0, 0, 1.1), 2.9, 30, 6), 'eyes': ((0, 0, 1.05), 2.5, 22, 4),
    'body': ((0, 0, 0.85), 4.0, 32, 10), 'hand': ((0.3, 0, 0.8), 4.0, 40, 10), 'handLeft': ((-0.3, 0, 0.8), 4.0, -40, 10),
    'back': ((0, 0, 1.0), 3.6, 150, 12), 'pet': ((-0.4, 0.1, 0.6), 5.2, 20, 14), 'backdrop': ((0, 0.4, 0.8), 6.5, 25, 10),
}
def aim(kind):
    t, d, az, el = VIEW[kind]
    a, e = math.radians(az), math.radians(el)
    t = Vector(t)
    p = t + Vector((math.sin(a) * math.cos(e), -math.cos(a) * math.cos(e), math.sin(e))) * d
    cam.location = p
    cam.rotation_euler = (t - p).to_track_quat('-Z', 'Y').to_euler()
    # the label: low in the frame, facing the camera
    bpy.context.view_layer.update()
    txt.location = p + (t - p).normalized() * 1.0 + cam.matrix_world.to_3x3() @ Vector((-0.34, 0.31, 0))
    txt.rotation_euler = cam.rotation_euler

def items():
    wm = json.load(open(os.path.join(PUB, 'models/wardrobe/manifest.json')))
    for k, it in wm['items'].items():
        if it.get('file'): yield 'w' + k, it['slot'], it['attach'], os.path.join(PUB, it['file']), it.get('name')   # (a wrap, a trail, an element piece has none)
    mm = json.load(open(os.path.join(PUB, 'models/meta/manifest.json')))
    for k, it in mm['items'].items():
        if it.get('file') and it.get('attach'):
            yield 's:' + k, it['slot'], it['attach'], os.path.join(PUB, 'models/meta', it['file']), it.get('name')
KIND = {'Attach_Head': 'head', 'Attach_Body': 'body', 'Attach_Back': 'back', 'Attach_Pet': 'pet', 'Attach_Backdrop': 'backdrop', 'Attach_Hand_R': 'hand', 'Attach_Hand_L': 'handLeft'}

done = []
for key, slot, attach, path, name in items():
    if ONLY and key not in ONLY:
        continue
    kind = 'eyes' if slot == 'eyes' else 'face' if attach == 'Attach_Face' else KIND.get(attach, slot)
    objs = imp(path)
    e = ATT[attach]
    for o in objs:
        if o.parent is None:
            o.parent = e
            o.matrix_parent_inverse = Matrix.Identity(4)
    aim(kind)
    txt.data.body = f"{key}  {name or ''}"[:40]
    f = os.path.join(OUT, 'cells', f"{key.replace(':', '_')}.png")
    sc.render.filepath = f
    bpy.ops.render.render(write_still=True)
    done.append((key, f))
    for o in objs:
        bpy.data.objects.remove(o, do_unlink=True)

# 4x4 sheets
N = 4
for s in range(0, len(done), N * N):
    sheet = np.ones((C * N, C * N, 4), dtype=np.float32)
    for i, (key, f) in enumerate(done[s:s + N * N]):
        img = bpy.data.images.load(f)
        px = np.array(img.pixels[:], dtype=np.float32).reshape(C, C, 4)
        r, c = divmod(i, N)
        sheet[(N - 1 - r) * C:(N - r) * C, c * C:(c + 1) * C] = px
        bpy.data.images.remove(img)
    out = bpy.data.images.new('sheet', C * N, C * N, alpha=True)
    out.pixels = sheet.ravel()
    out.filepath_raw = os.path.join(OUT, f"sheet-{s // (N * N) + 1:02d}.png")
    out.file_format = 'PNG'
    out.save()
    bpy.data.images.remove(out)
print('RENDERED', len(done))
