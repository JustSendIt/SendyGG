# Wearables in motion and together (README.md): every piece against the Sendling's moving arms, hands and legs
# through every clip (12 frames each) and swimming's strokes, as a dressed Sendling moves (avatar.js: keepArms'
# limits, held pieces kept upright, sleeves and trouser legs riding their limbs); then every two pieces from different
# slots, standing and moving, for the game's fit table (models/wardrobe/fit.json, sendlings/fit.js).
# A crossing = triangles that intersect (BVHTree.overlap). Where a limb meets the hull (within JOINT of its pivot) is
# left out: the limb comes out of the body there, as out of a sleeve.
#   Blender -b --factory-startup --python clip.py -- <out.json> [ids]           (FIT_OUT=<fit.json> writes the table)
# The element sets' pieces are built in the game (sendlings/elementgear.js), not GLBs: element-meshes.mjs writes them
# out, and ELEMENT_MESHES=<its dir> brings them in here (a cuff rides its forearm, a greave its leg). With ELEMENT_ONLY=1
# only they are checked, and only pairs with one of them in: the table's other entries are kept as they are.
import bpy, json, sys, os, math
from mathutils import Vector, Matrix, Quaternion
from mathutils.bvhtree import BVHTree
PUB = os.environ.get('PUB') or os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', '..', '..', 'public')
argv = sys.argv[sys.argv.index('--') + 1:]
OUT = argv[0]; ONLY = set(argv[1].split(',')) if len(argv) > 1 else None
def imp(path):
    b = set(bpy.data.objects); bpy.ops.import_scene.gltf(filepath=path); return [o for o in bpy.data.objects if o not in b]
def tris(objs, M=Matrix()):
    vs, fs = [], []
    for o in objs:
        me = o.data; W = M @ o.matrix_world; n0 = len(vs)
        vs += [W @ v.co for v in me.vertices]; fs += [[n0 + i for i in p.vertices] for p in me.polygons]
    return vs, fs
def tree(vs, fs): return BVHTree.FromPolygons(vs, fs, epsilon=0.0)
def centre(vs, fs, i): f = fs[i]; return sum((vs[k] for k in f), Vector()) / len(f)

bpy.ops.wm.read_factory_settings(use_empty=True)
S = imp(os.path.join(PUB, 'models/meta/sendling.glb'))
by = {o.name.split('.')[0]: o for o in S}
body = by['Sendling_Body']
import bmesh
for _n in ('Sendling_Arm_L', 'Sendling_Arm_R', 'Sendling_Hand_L', 'Sendling_Hand_R', 'Sendling_Leg_L', 'Sendling_Leg_R'):
    # small triangles, so a crossing's place on the limb (how far down the arm: inside a sleeve or not) is exact enough
    _bm = bmesh.new(); _bm.from_mesh(by[_n].data)
    for _ in range(4):
        long = [e for e in _bm.edges if e.calc_length() > 0.025]
        if not long: break
        bmesh.ops.subdivide_edges(_bm, edges=long, cuts=1, use_grid_fill=True)
    bmesh.ops.triangulate(_bm, faces=_bm.faces[:]); _bm.to_mesh(by[_n].data); _bm.free()
LIMBS = {'arm_L': ['Sendling_Arm_L', 'Sendling_Hand_L'], 'arm_R': ['Sendling_Arm_R', 'Sendling_Hand_R'], 'leg_L': ['Sendling_Leg_L'], 'leg_R': ['Sendling_Leg_R']}
PIVOT = {'arm_L': 'Sendling_Shoulder_L', 'arm_R': 'Sendling_Shoulder_R', 'leg_L': 'Sendling_Leg_L', 'leg_R': 'Sendling_Leg_R'}
JOINT = {'arm_L': 0.16, 'arm_R': 0.16, 'leg_L': 0.11, 'leg_R': 0.11}
SLEEVE = SLEEVE_TOP = 0.19   # t_body.py SLEEVE (0.2), less its cuff
clips = sorted({a.name.split('_Sendling')[0] for a in bpy.data.actions if '_Sendling' in a.name})
sc = bpy.context.scene
def setc(c):
    for o in S:
        if o.animation_data is None: o.animation_data_create()
        o.animation_data.action = bpy.data.actions.get(f"{c}_{o.name}")
# swimming (avatar.js swimPose, then keepArms' band): crawl, breaststroke and treading water, 8 phases each.
# three.js body frame (x side, y up, z forward) -> Blender (x, -z, y)
import struct as _st
_raw = open(os.path.join(PUB, 'models/meta/sendling.glb'), 'rb').read(); _n = _st.unpack('<I', _raw[12:16])[0]
_nodes = {nd['name']: nd for nd in json.loads(_raw[20:20 + _n])['nodes']}
def _rest(name):
    nd = _nodes[name]; t = nd.get('translation', [0, 0, 0]); q = nd.get('rotation', [0, 0, 0, 1])
    return Vector((t[0], -t[2], t[1])), Quaternion((q[3], q[0], -q[2], q[1]))
BAND = (math.sin(math.radians(-30)), math.sin(math.radians(5)))
def b3(x, y, z): return Vector((x, -z, y))
ROUND = math.radians(20)
def _restM(name):
    loc, q = _rest(name); return Matrix.Translation(loc) @ q.to_matrix().to_4x4()
REST_LIMB = {k: _restM('Sendling_' + k) for k in ('Shoulder_L', 'Shoulder_R', 'Leg_L', 'Leg_R')}
LIMB_OF = {'_Arm_L': 'Shoulder_L', '_Arm_R': 'Shoulder_R', '_Leg_L': 'Leg_L', '_Leg_R': 'Leg_R'}
def keep_arm(q, side):
    """avatar.js keepArms: the arm between 30° below level and 5° above (0.6° lower for each degree forward), within
    20° of straight out."""
    dd = q @ Vector((side, 0, 0))
    rnd = math.atan2(-dd.y, dd.x * side); r = min(ROUND, max(-ROUND, rnd))
    z = min(math.sin(math.radians(5 - 0.6 * max(0.0, math.degrees(r)))), max(BAND[0], dd.z))
    if z == dd.z and r == rnd: return q
    c = math.sqrt(1 - z * z)
    return dd.rotation_difference(Vector((side * math.cos(r) * c, -math.sin(r) * c, z))) @ q
def swim_pose(kind, ph):
    for side, key in ((-1, 'Shoulder_L'), (1, 'Shoulder_R')):
        loc, q0 = _rest('Sendling_' + key)
        if kind == 2: a = ph if side < 0 else ph + math.pi; d = b3(side * 0.8, math.cos(a), math.sin(a))
        elif kind == 3: u = (0.5 - 0.5 * math.cos(ph)) * 1.7; d = b3(side * math.sin(u), math.cos(u), 0.35 * math.sin(u))
        else: d = b3(side, -0.45 + 0.15 * math.sin(ph * 2), 0.45 * math.sin(ph * 2 + side))
        d.normalize()
        rest = q0 @ Vector((side, 0, 0))
        q = rest.rotation_difference(d) @ q0
        q = keep_arm(q, side)
        by['Sendling_' + key].matrix_basis = Matrix.Translation(loc) @ q.to_matrix().to_4x4()
    for side, key in ((-1, 'Leg_L'), (1, 'Leg_R')):
        loc, q0 = _rest('Sendling_' + key)
        kick = (math.sin(ph * 3 + (0 if side < 0 else math.pi)) * 0.5 if kind == 2 else 0.6 * max(0, math.sin(ph + 0.6)) if kind == 3 else math.sin(ph * 2 + side) * 0.3) * 0.5
        q = Quaternion((1, 0, 0), -kick)
        if kind == 3: q = q @ Quaternion((0, -1, 0), side * 0.35 * max(0, math.sin(ph + 0.6)))
        by['Sendling_' + key].matrix_basis = Matrix.Translation(loc) @ (q @ q0).to_matrix().to_4x4()
poses = []   # (clip, {limb: (tree, vs, fs, pivot)}, {hand attach: M})
def grab(c):
    bpy.context.view_layer.update()
    for side, key in ((-1, 'Sendling_Shoulder_L'), (1, 'Sendling_Shoulder_R')):
        o = by[key]; loc, rot, sc_ = o.matrix_basis.decompose()
        o.matrix_basis = Matrix.Translation(loc) @ keep_arm(rot, side).to_matrix().to_4x4() @ Matrix.Diagonal(sc_.to_4d())
    bpy.context.view_layer.update(); binv = body.matrix_world.inverted(); L = {}
    for k, parts in LIMBS.items():
        vs, fs = tris([by[p] for p in parts], binv); piv = binv @ by[PIVOT[k]].matrix_world.to_translation()
        ax = ((binv @ by[parts[0]].matrix_world.to_translation()) - piv).normalized()
        if k.startswith('leg'):
            up = ((binv @ by[PIVOT[k]].matrix_world).to_3x3() @ Vector((0, 0, 1))).normalized()
        else:   # the arm's top side (perpendicular to it, up at rest): a sleeve's slanted end is short there
            sx_ = 1 if k == 'arm_R' else -1
            rest_q = _rest('Sendling_Shoulder_' + k[-1])[1]
            cur_q = (binv @ by[PIVOT[k]].matrix_world).to_quaternion()
            up = (cur_q @ rest_q.inverted()) @ Vector((sx_ * 0.643, 0, 0.766))
        L[k] = (tree(vs, fs), vs, fs, piv, ax, up)
    LM = {k: (binv @ by['Sendling_' + k].matrix_world) @ REST_LIMB[k].inverted() for k in REST_LIMB}
    # a held piece keeps the turn it has with the arm at rest (avatar.js holdSteady); only its place follows the hand
    H = {}
    for a, sh in (('Attach_Hand_L', 'Sendling_Shoulder_L'), ('Attach_Hand_R', 'Sendling_Shoulder_R')):
        cur = binv @ by[a].matrix_world
        loc, q0 = _rest(sh)
        rel = by[sh].matrix_world.inverted() @ by[a].matrix_world
        rest = (Matrix.Translation(loc) @ q0.to_matrix().to_4x4()) @ rel
        H[a] = Matrix.Translation(cur.to_translation()) @ rest.to_3x3().normalized().to_4x4()
    poses.append((c, L, H, LM))
for c in clips:
    setc(c); acts = [a for a in bpy.data.actions if a.name.startswith(c + '_Sendling')]; end = max(a.frame_range[1] for a in acts)
    for k in range(12):
        f = end * k / 12; sc.frame_set(int(f), subframe=f - int(f)); grab(c)
setc('Idle'); sc.frame_set(0)
for o in S:
    if o.animation_data: o.animation_data.action = None
for kind in (1, 2, 3):
    for i in range(8):
        swim_pose(kind, i / 8 * 2 * math.pi); grab('Swim')
bpy.context.view_layer.update(); binv = body.matrix_world.inverted()
ATT = {n: binv @ by[n].matrix_world for n in by if n.startswith('Attach_')}
bvs, bfs = tris([body], binv); BODY = tree(bvs, bfs)
print('POSES', len(poses)); print('PIVOTS', {k: [round(x, 3) for x in poses[0][1][k][3]] for k in LIMBS})

EL_DIR = os.environ.get('ELEMENT_MESHES')
EL_ONLY = bool(os.environ.get('ELEMENT_ONLY')) and bool(EL_DIR)
ELEMENT, GROUP = set(), {}
def items():
    wm = json.load(open(os.path.join(PUB, 'models/wardrobe/manifest.json')))
    for k, it in wm['items'].items():
        if it.get('file'): yield 'w' + k, it['slot'], it['attach'], os.path.join(PUB, it['file'])   # (a Vehicle wrap has none)
    mm = json.load(open(os.path.join(PUB, 'models/meta/manifest.json')))
    for k, it in mm['items'].items():
        if it.get('file') and it.get('attach'): yield 's:' + k, it['slot'], it['attach'], os.path.join(PUB, 'models/meta', it['file'])
    if EL_DIR:
        for k, it in json.load(open(os.path.join(EL_DIR, 'index.json'))).items():
            ELEMENT.add('w' + k); GROUP['w' + k] = it['group']
            yield 'w' + k, it['slot'], it['attach'], os.path.join(EL_DIR, it['file'])
res, GEO, RIDES, UNSEATED = {}, {}, {}, {}
def crossings(ta, va, fa, tb, vb, fb, piv=None, jr=0, ax=None, sleeve=0, up=None, legspan=None):
    n, where = 0, None
    far = 0
    for i, j in ta.overlap(tb):
        p = centre(vb, fb, j)
        d = (p - piv).length if piv is not None else 0
        if piv is not None and d < jr: continue
        if sleeve:   # inside the piece's own sleeve (it rides the arm; its end slants: SLEEVE_TOP on top, SLEEVE under)
            sa = (p - piv).dot(ax); rad = (p - piv) - ax * sa
            u = rad.normalized().dot(up) if rad.length > 1e-6 else 0.0
            if sa < (SLEEVE + SLEEVE_TOP) / 2 - (SLEEVE - SLEEVE_TOP) / 2 * u: continue
        if legspan is not None and (p - piv).dot(up) > legspan: continue   # inside its own trouser leg (rides the leg)
        n += 1
        if where is None or d > far: far, where = d, [round(x, 3) for x in p] + [round(d, 3)]
    return n, where
for key, slot, attach, path in items():
    if ONLY and key not in ONLY: continue
    objs = imp(path)
    meshes = [o for o in objs if o.type == 'MESH' and not o.name.split('.')[0].endswith(('_Leg_L', '_Leg_R', '_Arm_L', '_Arm_R'))]
    # a body piece's seat covers the hull's underside: the legs come out of the hull through it, as out of a sleeve
    # (t_body.py seat()), so the limbs are checked against the rest of it
    limbed = [o for o in meshes if not o.name.split('.')[0].endswith('_Seat')]
    rides = {}
    for o in objs:
        nm_ = o.name.split('.')[0]
        if o.type == 'MESH' and nm_[-6:] in LIMB_OF and attach in ATT:
            v_, f_ = tris([o], ATT[attach]); rides[LIMB_OF[nm_[-6:]]] = (v_, f_)
    RIDES[key] = rides
    sleeved = any(o.name.split('.')[0].endswith('_Arm_L') for o in objs)
    legged = [min(v.co.z for v in o.data.vertices) for o in objs if o.type == 'MESH' and o.name.split('.')[0].endswith('_Leg_L')]
    legspan = min(legged) - 0.005 if legged else None   # a trouser leg's bottom (its cuff), below the hip pivot
    lvs, lfs = tris(meshes)   # in its attach's frame
    llv, llf = tris(limbed)
    if not lfs:   # (shoes: every part rides a leg) a speck far below the world, which crosses nothing
        lvs, lfs = [Vector((0, 0, -100)), Vector((0.001, 0, -100)), Vector((0, 0.001, -100))], [[0, 1, 2]]
        llv, llf = lvs, lfs
    for o in objs: bpy.data.objects.remove(o, do_unlink=True)
    hit = {}
    if attach in ('Attach_Hand_L', 'Attach_Hand_R'):
        other = 'arm_L' if attach == 'Attach_Hand_R' else 'arm_R'
        out = 1 if attach == 'Attach_Hand_R' else -1
        def sweep(lv, stop=False):
            hit = {}
            for c, L, H, LM in poses:
                M = H[attach]; vs = [M @ v for v in lv]; t = tree(vs, lfs)
                for nm, (tb, vb, fb) in [('body', (BODY, bvs, bfs))] + [(k, L[k][:3]) for k in ('leg_L', 'leg_R', other)]:  # noqa
                    n, w = crossings(t, vs, lfs, tb, vb, fb)
                    if n:
                        if stop: return True
                        h = hit.setdefault(nm, {}); h[c] = h.get(c, 0) + n; hit.setdefault('at', {}).setdefault(nm, w)
            return hit
        hit = sweep(lvs)
        if hit and os.environ.get('HOLD_SEARCH'):
            # the smallest move out from the body that clears every pose (recipes.py `out=`: it is built that far out)
            for k in range(1, 13):
                dx = 0.02 * k
                if not sweep([v + Vector((out * dx, 0, 0)) for v in lvs], stop=True):
                    hit['hold'] = round(dx, 2); break
            else: hit['hold'] = None
        GEO[key] = ('held', attach, lvs, lfs)
    else:
        M = ATT[attach]; vs = [M @ v for v in lvs]; t = tree(vs, lfs)
        GEO[key] = ('worn', attach, vs, lfs, t)
        lv = [M @ v for v in llv]; lt = tree(lv, llf)
        UNSEATED[key] = (lt, lv, llf)
        for c, L, H, LM in (poses if not EL_ONLY or key in ELEMENT else []):
            for k, (tb, vb, fb, piv, ax, up) in L.items():
                n, w = crossings(lt, lv, llf, tb, vb, fb, piv, JOINT[k], ax, SLEEVE if sleeved and k.startswith('arm') else 0, up, legspan if k.startswith('leg') else None)
                if n: h = hit.setdefault(k, {}); h[c] = h.get(c, 0) + n; at = hit.setdefault('at', {}); at[k] = max(at.get(k, w), w, key=lambda q: q[3])
    res[key] = {'slot': slot, 'attach': attach, 'hit': hit}
print('ITEMS', len(res))
# --- fit: which pieces can't be worn together (they touch, standing or moving), and how far a back piece stands
# off each body piece. Writes fit.json for the game (models/wardrobe/fit.json): push[body] = how far out the back
# attach goes while that body piece is on (avatar.js), clash = pairs that never go on together (sendlings/fit.js).
def group(k):
    if k in GROUP: return GROUP[k]   # (an element cuff rides its forearm: it is the hand's)
    a = res[k]['attach']
    return 'handR' if a == 'Attach_Hand_R' else 'handL' if a == 'Attach_Hand_L' else res[k]['slot']
def wanted(a, b): return not EL_ONLY or a in ELEMENT or b in ELEMENT
keys = list(res)
rigid = [k for k in keys if GEO[k][0] == 'worn']
held = [k for k in keys if GEO[k][0] == 'held']
SWEEP = poses[::2]
def held_at(k, H):
    _, att, lvs, lfs = GEO[k]; vs = [H[att] @ v for v in lvs]; return tree(vs, lfs), vs, lfs
def rides_at(k, LM):
    out = []
    for limb, (v_, f_) in RIDES.get(k, {}).items():
        vs = [LM[limb] @ v for v in v_]; out.append((tree(vs, f_), vs, f_))
    return out
def touch(A, B):
    return bool(A[0].overlap(B[0]))
PUSH_MAX = 0.15
push, clash = {}, set()
back = [k for k in rigid if res[k]['slot'] == 'back']
bodies = [k for k in rigid if res[k]['slot'] == 'body']
for b_ in bodies:
    # each back piece's smallest push off this body piece (to PUSH_MAX); one it can't clear, clashes
    B = GEO[b_]
    for k in back:
        if not wanted(k, b_): continue
        A = GEO[k]
        for step in range(0, int(PUSH_MAX * 100) + 1):
            d = step / 100
            vs = [v + Vector((0, d, 0)) for v in A[2]]
            if not tree(vs, A[3]).overlap(B[4]):
                if d: push.setdefault(b_, {})[k] = round(d + 0.01, 2)
                break
        else:
            clash.add(tuple(sorted((k, b_))))
def shifted(k, b_):
    A = GEO[k]
    d = push.get(b_, {}).get(k, 0.0) if res[k]['slot'] == 'back' else 0.0
    if not d: return (A[4], A[2], A[3])
    vs = [v + Vector((0, d, 0)) for v in A[2]]; return (tree(vs, A[3]), vs, A[3])
order = ['head', 'face', 'eyes', 'body', 'back', 'pet', 'backdrop']
for i, a in enumerate(rigid):
    for b_ in rigid[i + 1:]:
        if group(a) == group(b_) or not wanted(a, b_): continue
        if tuple(sorted((a, b_))) in clash: continue
        body_ = a if group(a) == 'body' else b_ if group(b_) == 'body' else None
        A = shifted(a, body_) if body_ else (GEO[a][4], GEO[a][2], GEO[a][3])
        B = shifted(b_, body_) if body_ else (GEO[b_][4], GEO[b_][2], GEO[b_][3])
        if A[0].overlap(B[0]): clash.add(tuple(sorted((a, b_))))
print('FIT rigid', len(clash))
# moving parts: held pieces, sleeves and trouser legs, swept through the poses, against everything else
movers = held + [k for k in rigid if RIDES.get(k)]
for c, L, H, LM in SWEEP:
    cur = {}
    for k in held: cur[k] = [held_at(k, H)]
    for k in rigid:
        if RIDES.get(k): cur.setdefault(k, []); cur[k] = cur.get(k, []) + rides_at(k, LM)
    for m_ in movers:
        for o_ in keys:
            if o_ == m_ or group(o_) == group(m_) or tuple(sorted((m_, o_))) in clash or not wanted(m_, o_): continue
            if group(m_) in ('handR', 'handL') and group(o_) in ('handR', 'handL'): continue
            if GEO[o_][0] != 'worn': parts_o = []
            elif group(o_) == 'back' and group(m_) == 'body': parts_o = [shifted(o_, m_)]   # (it sits pushed out over it)
            elif group(m_) == 'feet': parts_o = [UNSEATED[o_]]   # (a body piece's seat lies on the hull: a shoe tucks up
                                                                 # under it mid-stride as the foot does, JOINT's rule)
            else: parts_o = [(GEO[o_][4], GEO[o_][2], GEO[o_][3])]
            parts_o += cur.get(o_, [])
            if any(touch(P, Q) for P in cur[m_] for Q in parts_o):
                clash.add(tuple(sorted((m_, o_))))
print('FIT all', len(clash))
pairs = [(a, b_, 1, None) for a, b_ in sorted(clash)]
print('PAIRS', len(pairs))
for b_ in list(push):   # (a pair that clashes anyway, moving, never goes on together: no push to keep)
    push[b_] = {k: d for k, d in push[b_].items() if tuple(sorted((k, b_))) not in clash}
    if not push[b_]: del push[b_]
fit = {'push': push, 'clash': sorted('|'.join(p) for p in clash)}
json.dump({'res': res, 'pairs': pairs, 'fit': fit}, open(OUT, 'w'))
if os.environ.get('FIT_OUT') and EL_ONLY:
    # the element pieces' entries into the table as it is: every other entry stays exactly as it was
    t = json.load(open(os.environ['FIT_OUT']))
    mine = lambda pair: any(k in ELEMENT for k in pair.split('|'))
    t['clash'] = sorted([p for p in t['clash'] if not mine(p)] + fit['clash'])
    for b_ in list(t['push']):
        t['push'][b_] = {k: d for k, d in t['push'][b_].items() if b_ not in ELEMENT and k not in ELEMENT}
        if not t['push'][b_]: del t['push'][b_]
    for b_, ks in push.items(): t['push'].setdefault(b_, {}).update(ks)
    t['elements'] = sorted(ELEMENT)   # (the element pieces this audit had: fit-pairs.test.mjs checks none is missing)
    json.dump(t, open(os.environ['FIT_OUT'], 'w'), separators=(',', ':'), sort_keys=True)
elif os.environ.get('FIT_OUT'):
    # the game's copy: which pieces can't go on together, and how far a back piece stands off a body piece
    json.dump({'version': 1, 'about': 'assets-src/blender/wardrobe/audit/clip.py: pieces that touch, standing or moving (clash: fitsearch.py fits them, `fit`); push[body][back] is how far out a back piece sits over that body piece',
               'push': push, 'clash': fit['clash'], **({'elements': sorted(ELEMENT)} if ELEMENT else {})}, open(os.environ['FIT_OUT'], 'w'), separators=(',', ':'), sort_keys=True)
