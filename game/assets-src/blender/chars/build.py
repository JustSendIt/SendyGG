# Sendy's Universe: the characters' factory. One Blender run builds the groups named after `--`:
#   Blender -b --factory-startup --python build.py -- sendling sendy npcs sea glitch items season2 sheets season2sheets [only=<id>,<id>]
# (build.sh runs the groups in parallel, then writes the manifest). Every run rebuilds from nothing: the
# same scripts give the same GLBs and sprites.
import sys, os, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
bpy.ops.wm.read_factory_settings(use_empty=True)
import toykit

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
only = set()
for a in argv:
    if a.startswith('only='):
        only = set(a[5:].split(','))
groups = [a for a in argv if '=' not in a] or ['sendling']
t0 = time.time()
for g in groups:
    if g == 'sendling':
        import sendling
        sendling.build()
    elif g == 'sendy':
        import sendy_npc
        sendy_npc.build()
    elif g == 'npcs':
        import npcs
        npcs.build_all(only)
    elif g == 'glitch':
        import glitchlings
        glitchlings.build_all(only)
    elif g == 'sea':
        import seafolk
        seafolk.build_all(only)
    elif g == 'items':
        import items
        items.build_all(only)
    elif g == 'sheets':
        import sheets
        sheets.build_all(only)
    elif g == 'season2':
        import season2
        season2.build_all(only)
    elif g == 'season2sheets':
        import season2
        season2.sheets_all(only)
    else:
        raise SystemExit('unknown group ' + g)
print('DONE', groups, '%.1fs' % (time.time() - t0), flush=True)
