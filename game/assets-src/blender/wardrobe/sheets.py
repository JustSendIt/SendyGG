# Renders for looking at the wardrobe's work (not shipped): every icon on one sheet, the Sendling's looks (tint
# packs, eye shapes, eye colours) and Sendlings in full outfits. Everything is loaded back from the exported files
# and put together the way the client will: the looks from sendling-looks.json and the eye kit, each item's root
# hung on its Attach_* empty with an identity transform.
#   WARDROBE_SHEETS=<dir> (default <work>/sheets)
#   Blender -b --factory-startup --python build.py -- sheets [looks] [icons] [outfits]
import os, json
from wkit import *
import looks as LK

SHEETS = os.environ.get('WARDROBE_SHEETS') or os.path.join(WWORK, 'sheets')
CARDS_W = os.path.join(WWORK, 'cards')
SENDLING = os.path.join(GAME, 'public', 'models', 'meta', 'sendling.glb')


class Loaded:
    """A GLB loaded back into Blender at rest (enough of a Rig for card())."""
    def __init__(self, path, root_name):
        before = set(bpy.data.objects)
        bpy.ops.import_scene.gltf(filepath=path)
        self.objs = [o for o in bpy.data.objects if o not in before]
        for o in self.objs:
            o.animation_data_clear()
        self.root = next(o for o in self.objs if o.name.split('.')[0] == root_name)

    def find(self, name):
        return next((o for o in tree(self.root) if o.name.split('.')[0] == name), None)

    def apply(self, p):
        pass

    def rest(self):
        pass


def clear_scene():
    for o in list(bpy.data.objects):
        bpy.data.objects.remove(o)
    for coll in (bpy.data.meshes, bpy.data.materials, bpy.data.actions, bpy.data.cameras, bpy.data.lights, bpy.data.curves):
        for x in list(coll):
            coll.remove(x)
    TK._M.clear()


def hang(ob, parent):
    ob.parent = parent
    ob.matrix_parent_inverse = Matrix.Identity(4)
    ob.rotation_mode = 'QUATERNION'
    ob.location, ob.rotation_quaternion, ob.scale = (0, 0, 0), (1, 0, 0, 0), (1, 1, 1)


def set_col(mt, hx, emit=0.0, metal=None):
    b = mt.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (*hexc(hx), 1)
    if emit:
        b.inputs['Emission Color'].default_value = (*hexc(hx), 1)
        b.inputs['Emission Strength'].default_value = emit
    if metal is not None:
        b.inputs['Metallic'].default_value = metal


def apply_look(who, pack=None, shape=None, colour=None):
    """What the client does with sendling-looks.json: tints, then the eye kit's pupil, iris, lids and lashes."""
    data = LK.looks_data()
    if pack is not None:
        p = data['tintPacks'][pack]
        for mt in bpy.data.materials:
            base = mt.name.split('.')[0]
            if base in ('Tint_Primary', 'Tint_Secondary', 'Tint_Accent'):
                set_col(mt, p[base])
    if shape is None and colour is None:
        return
    kit = Loaded(LK.EYES_GLB, 'SendlingEyes')
    if pack is not None:
        for o in kit.objs:
            if o.type == 'MESH':
                for mt in o.data.materials:
                    if mt.name.split('.')[0] == 'Tint_Primary':
                        set_col(mt, data['tintPacks'][pack]['Tint_Primary'])
    used = set()
    if shape is not None:
        b = data['eyeShape']['bands'][shape]
        src = kit.find(b['pupil'])
        for side in ('L', 'R'):
            pu = who.find(f'Sendling_Pupil_{side}')
            mats = list(pu.data.materials)
            pu.data = src.data.copy()
            pu.data.materials.clear()
            for m in mats:
                pu.data.materials.append(m)
            for key in ('lids', 'lashes'):
                if b[key]:
                    k = kit.find(f'{b[key]}_{side}')
                    c = k.copy(); c.data = k.data.copy()
                    bpy.context.scene.collection.objects.link(c)
                    hang(c, who.find(f'Sendling_Eye_{side}'))
                    used.add(c)
    if colour is not None:
        b = data['eyeColour']['bands'][colour]
        if b['iris']:
            k = kit.find('Iris')
            for side in ('L', 'R'):
                c = k.copy(); c.data = k.data.copy()
                c.data.materials[0] = c.data.materials[0].copy()
                set_col(c.data.materials[0], b['iris'], emit=b['glow'], metal=b['metal'])
                bpy.context.scene.collection.objects.link(c)
                hang(c, who.find(f'Sendling_Pupil_{side}'))
    for o in kit.objs:
        bpy.data.objects.remove(o)


def wear(who, item_id, slot, left=False):
    it = Loaded(os.path.join(OUT_MODELS, f'{item_id}.glb'), f'Wardrobe_{item_id}')
    name = ATTACH[slot] if not (left and slot == 'hand') else 'Attach_Hand_L'
    at = who.find(name)
    if at is None:
        raise SystemExit(f'the Sendling has no {name}')
    hang(it.root, at)
    return it


def face_card(who, path, label, yaw=12):
    span = 1.25
    card(who, path, yaw=yaw, span=span, z0=1.04 - 0.44 * span, res=300, label=label)


def looks_sheets():
    out = []
    for i, row in enumerate(LK.EYE_SHAPES):
        clear_scene()
        who = Loaded(SENDLING, 'Sendling')
        apply_look(who, pack=None, shape=i, colour=3 if i % 2 else None)
        p = os.path.join(CARDS_W, 'looks', f'shape-{i:02d}.png')
        face_card(who, p, f'{row[2]} {row[0]}-{row[1]}')
        out.append(p)
    tile(out, 6, os.path.join(SHEETS, 'eye-shapes.png'))
    out = []
    for i, row in enumerate(LK.EYE_COLOURS):
        clear_scene()
        who = Loaded(SENDLING, 'Sendling')
        apply_look(who, pack=None, shape=5, colour=i)
        p = os.path.join(CARDS_W, 'looks', f'colour-{i:02d}.png')
        face_card(who, p, f'{row[2]} {row[0]}-{row[1]}')
        out.append(p)
    tile(out, 5, os.path.join(SHEETS, 'eye-colours.png'))
    out = []
    for i, row in enumerate(LK.TINT_PACKS):
        clear_scene()
        who = Loaded(SENDLING, 'Sendling')
        apply_look(who, pack=i, shape=(i * 5) % len(LK.EYE_SHAPES), colour=(i * 4) % len(LK.EYE_COLOURS))
        p = os.path.join(CARDS_W, 'looks', f'pack-{i:02d}.png')
        card(who, p, yaw=24, span=2.3, res=300, label=row[1])
        out.append(p)
    tile(out, 7, os.path.join(SHEETS, 'tint-packs.png'))


def icons_sheet():
    cat = catalogue()
    order = sorted(cat, key=lambda it: (['head', 'eyes', 'face', 'body', 'hand', 'handLeft', 'pet', 'backdrop'].index(it['slot']), it['tier'], it['id']))
    paths = [os.path.join(OUT_ICONS, f"{it['id']}.png") for it in order]
    tile(paths, 20, os.path.join(SHEETS, 'icons.png'))


def build_all(extra=()):
    os.makedirs(SHEETS, exist_ok=True)
    what = {a.split('=', 1)[1] for a in extra if a.startswith('what=')} or {'looks', 'icons', 'outfits'}
    if 'looks' in what:
        looks_sheets()
    if 'icons' in what:
        icons_sheet()
    if 'outfits' in what:
        import outfits
        outfits.build_all(SHEETS)
    print('SHEETS', SHEETS, sorted(os.listdir(SHEETS)), flush=True)
