# Pieces that touch, fitted so both show (README.md; the owner, 2026-12-02: putting a piece on never takes another
# off). Every two worn pieces of different groups (wardrobe items and Season Hall's) that cross standing still get the
# smallest move of one of them that clears it, tried in this order: the later piece (FIT_ORDER) out along its own
# way (a face or eye piece forward, a hat up, a back piece back); the earlier piece grown about its attach point (a
# hat, a garment or a back piece round what is under it); the later piece shrunk about its attach point; the later piece
# moved out and shrunk at once. A pair no move clears gets the largest of the first kind (it shows, touching a little). Held pieces (the hands) are left out:
# they cross other pieces only as an arm swings. The game reads the moves from fit.json `fit` (sendlings/fit.js).
#   Blender -b --factory-startup --python fitsearch.py -- <fit.json>      (merges `fit` into that table)
# ELEMENT_MESHES=<dir> (element-meshes.mjs) brings in the element sets' pieces; ELEMENT_ONLY=1 searches only pairs with
# one of them in, keeping the table's other moves as they are. In a pair of an element piece and another, the element
# piece is the one that moves (out, grown or shrunk): what a Sendling already wears stays where it is.
import bpy, json, sys, os
from mathutils import Vector
from mathutils.bvhtree import BVHTree
PUB = os.environ.get('PUB') or os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', '..', '..', 'public')
OUT = sys.argv[sys.argv.index('--') + 1]
ORDER = ['body', 'head', 'back', 'face', 'eyes', 'pet']               # sendlings/fit.js FIT_ORDER (the earlier wins)
WAY = {'face': Vector((0, -1, 0)), 'eyes': Vector((0, -1, 0)), 'head': Vector((0, 0, 1)), 'back': Vector((0, 1, 0)), 'body': Vector((0, -1, 0)), 'pet': Vector((-1, 0, 0))}
GROWS = {'head', 'body', 'back'}
STEPS = [i / 100 for i in range(1, 13)]                                  # moves out: 1..12 cm
GROW = [1 + i / 50 for i in range(1, 26)]                                # grows: 1.02..1.50
SHRINK = [1 - i / 50 for i in range(1, 16)]                              # shrinks: 0.98..0.70


def imp(path):
    b = set(bpy.data.objects); bpy.ops.import_scene.gltf(filepath=path); return [o for o in bpy.data.objects if o not in b]


def tris(objs, M=None):
    vs, fs = [], []
    for o in objs:
        me = o.data; W = (M @ o.matrix_world) if M is not None else o.matrix_world; n0 = len(vs)
        vs += [W @ v.co for v in me.vertices]; fs += [[n0 + i for i in p.vertices] for p in me.polygons]
    return vs, fs


def tree(vs, fs): return BVHTree.FromPolygons(vs, fs, epsilon=0.0)


bpy.ops.wm.read_factory_settings(use_empty=True)
S = imp(os.path.join(PUB, 'models/meta/sendling.glb'))
by = {o.name.split('.')[0]: o for o in S}
bpy.context.view_layer.update()
binv = by['Sendling_Body'].matrix_world.inverted()
ATT = {n: binv @ by[n].matrix_world for n in by if n.startswith('Attach_')}


def pieces():
    wm = json.load(open(os.path.join(PUB, 'models/wardrobe/manifest.json')))
    for k, it in wm['items'].items():
        if it.get('file') and it['slot'] in WAY: yield 'w' + k, it['slot'], it['attach'], os.path.join(PUB, it['file'])
    mm = json.load(open(os.path.join(PUB, 'models/meta/manifest.json')))
    for k, it in mm['items'].items():
        # (a Season Hall face item is eyewear: it goes in the eyes slot)
        g = {'face': 'eyes', 'head': 'head', 'back': 'back'}.get(it.get('slot'))
        if it.get('file') and it.get('attach') and g: yield 's:' + k, g, it['attach'], os.path.join(PUB, 'models/meta', it['file'])


EL_DIR = os.environ.get('ELEMENT_MESHES')
EL_ONLY = bool(os.environ.get('ELEMENT_ONLY')) and bool(EL_DIR)
ELEMENT = set()
def element_pieces():
    if not EL_DIR: return
    for k, it in json.load(open(os.path.join(EL_DIR, 'index.json'))).items():
        if it['slot'] in WAY:
            ELEMENT.add('w' + k); yield 'w' + k, it['slot'], it['attach'], os.path.join(EL_DIR, it['file'])


GEO = {}
import itertools
for key, group, attach, path in itertools.chain(pieces(), element_pieces()):
    objs = imp(path)
    meshes = [o for o in objs if o.type == 'MESH' and not o.name.split('.')[0].endswith(('_Leg_L', '_Leg_R', '_Arm_L', '_Arm_R'))]
    lvs, lfs = tris(meshes)
    for o in objs: bpy.data.objects.remove(o, do_unlink=True)
    if not lfs: continue   # (everything of it rides a limb)
    M = ATT[attach]; vs = [M @ v for v in lvs]
    GEO[key] = (group, attach, vs, lfs, tree(vs, lfs))
print('PIECES', len(GEO), flush=True)


def clears(vs, fs, other): return not tree(vs, fs).overlap(other)


def search_moving(m, other):
    """The move of element piece m alone that clears the other piece: out along its own way, grown about its attach point
    (a hat, a garment, a back piece round what is under it), shrunk, or out and shrunk at once; the largest out-move
    when none does."""
    gm, attm, vm, fm, tm = GEO[m]; to = GEO[other][4]
    w = WAY[gm]; o = ATT[attm].to_translation()
    for d in STEPS:
        if clears([v + w * d for v in vm], fm, to): return {'k': m, 'd': d, 'w': gm}
    if gm in GROWS:
        for s_ in GROW:
            if clears([o + (v - o) * s_ for v in vm], fm, to): return {'k': m, 's': s_}
    for s_ in SHRINK:
        if clears([o + (v - o) * s_ for v in vm], fm, to): return {'k': m, 's': s_}
    for d in STEPS[3::4]:
        for s_ in SHRINK[::2]:
            if clears([o + (v - o) * s_ + w * d for v in vm], fm, to): return {'k': m, 'd': d, 'w': gm, 's': s_}
    return {'k': m, 'd': STEPS[-1], 'w': gm, 'touch': True}


def search(a, b):
    """The move that clears a and b (a the earlier group), or the largest out-move when none does."""
    if (a in ELEMENT) != (b in ELEMENT): return search_moving(a if a in ELEMENT else b, b if a in ELEMENT else a)
    ga, _, va, fa, ta = GEO[a]; gb, attb, vb, fb, tb = GEO[b]
    w = WAY[gb]
    for d in STEPS:
        if clears([v + w * d for v in vb], fb, ta): return {'k': b, 'd': d, 'w': gb}
    if ga in GROWS:
        o = ATT[GEO[a][1]].to_translation()
        for s in GROW:
            if clears([o + (v - o) * s for v in va], fa, tb): return {'k': a, 's': s}
    o = ATT[attb].to_translation()
    for s in SHRINK:
        if clears([o + (v - o) * s for v in vb], fb, ta): return {'k': b, 's': s}
    for d in STEPS[3::4]:
        for s in SHRINK[::2]:
            if clears([o + (v - o) * s + w * d for v in vb], fb, ta): return {'k': b, 'd': d, 'w': gb, 's': s}
    return {'k': b, 'd': STEPS[-1], 'w': gb, 'touch': True}


def three(v):   # Blender's body frame (x, y back, z up) -> the game's (x, y up, z front)
    return [round(v.x, 3), round(v.z, 3), round(-v.y, 3)]


keys = sorted(GEO, key=lambda k: (ORDER.index(GEO[k][0]), k))
fit, touching = {}, 0
for i, a in enumerate(keys):
    for b in keys[i + 1:]:
        if GEO[a][0] == GEO[b][0]: continue                      # the same group: one slot, never on together
        if EL_ONLY and a not in ELEMENT and b not in ELEMENT: continue
        if not GEO[a][4].overlap(GEO[b][4]): continue
        m = search(a, b)
        e = {'k': m['k']}
        if 'd' in m: e['d'] = three(WAY[m['w']] * m['d'])
        if 's' in m: e['s'] = round(m['s'], 3)
        if m.get('touch'): e['touch'] = True; touching += 1
        fit['|'.join(sorted((a, b)))] = e
print('FIT', len(fit), 'pairs moved,', touching, 'still touching a little', flush=True)
t = json.load(open(OUT)) if os.path.exists(OUT) else {}
t['version'] = 2
if EL_ONLY:   # (every other pair's move stays exactly as it was)
    fit = {**{p: e for p, e in t.get('fit', {}).items() if not any(k in ELEMENT for k in p.split('|'))}, **fit}
t['fit'] = fit
t['aboutFit'] = 'assets-src/blender/wardrobe/audit/fitsearch.py: for two pieces that would cross, standing, how one of them moves so both show: k the piece, d its move (game axes, metres) or s its scale about its attach point; touch: no move clears it, so it shows touching a little'
json.dump(t, open(OUT, 'w'), separators=(',', ':'), sort_keys=True)
