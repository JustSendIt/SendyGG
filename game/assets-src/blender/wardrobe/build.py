# The wardrobe's factory. One Blender run builds the groups named after `--`:
#   Blender -b --factory-startup --python build.py -- looks | items [only=<id>,<id>] [shard=<k>/<n>] | sheets [what]
#   looks    the eye kit (models/meta/sendling-eyes.glb) and public/meta/sendling-looks.json
#   items    every catalogue item (or only=..., or every n-th from k): models/wardrobe/<id>.glb, img/wardrobe/<id>.png
#   sheets   the contact sheet of every icon and the outfit renders (into $WARDROBE_SHEETS)
# build.sh runs the items in parallel shards, then the manifest and the checker.
import sys, os, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
bpy.ops.wm.read_factory_settings(use_empty=True)

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
only, shard, extra = set(), None, []
for a in argv:
    if a.startswith('only='):
        only = {int(x) for x in a[5:].split(',') if x}
    elif a.startswith('shard='):
        k, n = a[6:].split('/')
        shard = (int(k), int(n))
    elif '=' in a:
        extra.append(a)
groups = [a for a in argv if '=' not in a] or ['items']
t0 = time.time()
for g in groups:
    if g == 'looks':
        import looks
        looks.build()
    elif g == 'items':
        import recipes
        recipes.build_all(only, shard)
    elif g == 'sheets':
        import sheets
        sheets.build_all(extra)
    else:
        raise SystemExit('unknown group ' + g)
print('DONE', groups, '%.1fs' % (time.time() - t0), flush=True)
