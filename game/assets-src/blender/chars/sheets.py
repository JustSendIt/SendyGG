# Contact sheets for looking at the characters' work (they are not shipped): the avatar's turnaround, clip
# poses and tints; the cast in a lineup at true scale with Sendy; every portrait; the Glitchlings; the items
# by week as icons and as worn. The worn sheets load the exported GLBs back (the round trip a client makes)
# and hang each item on the wearer's Attach_* empty with no offset of its own.
#   CHARS_SHEETS=<dir> (default <work>/sheets)
from toykit import *
import items as ITEMS
import npcs as NPCS
import glitchlings as GL

SHEETS = os.environ.get('CHARS_SHEETS') or os.path.join(WORK, 'sheets')
CAST = ['sendy'] + NPCS.CAST


class Loaded:
    """A GLB loaded back into Blender, posed at rest (enough of a Rig for card())."""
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


def wear(who, key, slot):
    it = Loaded(os.path.join(MODELS, f'item-{key}.glb'), key)
    at = who.find(ITEMS.ATTACH[slot])
    if at is None:
        raise SystemExit(f'{who.root.name} has no {ITEMS.ATTACH[slot]}')
    it.root.parent = at
    it.root.matrix_parent_inverse = Matrix.Identity(4)
    it.root.location, it.root.rotation_mode, it.root.rotation_quaternion, it.root.scale = (0, 0, 0), 'QUATERNION', (1, 0, 0, 0), (1, 1, 1)
    return it


def clear_scene():
    for o in list(bpy.data.objects):
        bpy.data.objects.remove(o)
    for coll in (bpy.data.meshes, bpy.data.materials, bpy.data.actions, bpy.data.cameras, bpy.data.lights, bpy.data.curves):
        for x in list(coll):
            coll.remove(x)
    toykit_reset_mats()


def toykit_reset_mats():
    import toykit
    toykit._M.clear()


def items_worn():
    cat = [it for it in ITEMS.catalog() if it['slot'] != 'trail' and it['idx'] != 255]
    out = []
    for week in range(1, 14):
        wk = {it['slot']: it['key'] for it in cat if it['week'] == week}
        for yaw, tag in ((28, 'front'), (152, 'back')):
            clear_scene()
            who = Loaded(os.path.join(MODELS, 'sendling.glb'), 'Sendling')
            for slot, key in wk.items():
                wear(who, key, slot)
            p = os.path.join(CARDS, 'worn', f'w{week:02d}-{tag}.png')
            card(who, p, yaw=yaw, span=2.6, label=f'week {week}')
            out.append(p)
    for key, name, _, _ in ITEMS.CROWNS:
        clear_scene()
        who = Loaded(os.path.join(MODELS, 'sendling.glb'), 'Sendling')
        wear(who, key, 'head')
        p = os.path.join(CARDS, 'worn', f'{key}.png')
        card(who, p, yaw=28, span=2.6, label=name)
        out.append(p)
    tile(out, 8, os.path.join(SHEETS, 'items-worn.png'))


def npc_fit():
    """Every NPC wearing one week's head, face and back items: the empties' places and scales at work."""
    cat = [it for it in ITEMS.catalog() if it['slot'] != 'trail' and it['idx'] != 255]
    out = []
    for i, npc in enumerate(CAST):
        week = [13, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 12, 8, 4, 6, 10][i % 18]
        wk = {it['slot']: it['key'] for it in cat if it['week'] == week}
        clear_scene()
        who = Loaded(os.path.join(MODELS, f'npc-{npc}.glb'), npc[0].upper() + npc[1:])
        for slot, key in wk.items():
            wear(who, key, slot)
        p = os.path.join(CARDS, 'fit', f'{npc}.png')
        card(who, p, yaw=28, span=3.6, label=f'{npc} w{week}')
        out.append(p)
    tile(out, 9, os.path.join(SHEETS, 'npc-fit.png'))


def build_all(only=()):
    os.makedirs(SHEETS, exist_ok=True)
    P = PORTRAITS
    av = [os.path.join(CARDS, 'avatar', f'turn-{y}.png') for y in (0, 35, 90, 155, 180, -35)]
    av += sorted(p for p in (os.path.join(CARDS, 'avatar', f) for f in os.listdir(os.path.join(CARDS, 'avatar'))) if '/clip-' in p)
    av += [os.path.join(CARDS, 'avatar', f'tint-{i}.png') for i in range(4)]
    av += [os.path.join(P, f'sendling-{e}.png') for e in ('neutral', 'happy', 'talk')]
    tile(av, 6, os.path.join(SHEETS, 'avatar.png'))
    tile([os.path.join(CARDS, 'npcs', f'{k}.png') for k in ['sendling'] + CAST], 10, os.path.join(SHEETS, 'npc-lineup.png'))
    tile([os.path.join(P, f'{k}-{e}.png') for k in CAST for e in ('neutral', 'happy', 'talk')], 9, os.path.join(SHEETS, 'npc-portraits.png'))
    gl = [k for k, _, _ in GL.SPECIES]
    tile([os.path.join(CARDS, 'glitch', f'{k}.png') for k in gl], 6, os.path.join(SHEETS, 'glitchlings.png'))
    tile([os.path.join(P, f'{k}-{e}.png') for k in gl for e in ('neutral', 'happy', 'talk')], 9, os.path.join(SHEETS, 'glitchling-portraits.png'))
    icons = []
    for week in range(1, 14):
        icons += [os.path.join(ICONS, f"{it['key']}.png") for it in ITEMS.catalog() if it['week'] == week and it['idx'] != 255]
    icons += [os.path.join(ICONS, f'{k}.png') for k, _, _, _ in ITEMS.CROWNS]
    tile(icons, 8, os.path.join(SHEETS, 'items-icons.png'))
    if not only or 'worn' in only:
        items_worn()
    if not only or 'fit' in only:
        npc_fit()
    print('SHEETS', SHEETS, sorted(os.listdir(SHEETS)), flush=True)
