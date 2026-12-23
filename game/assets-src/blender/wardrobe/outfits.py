# Sendlings in full outfits (for looking at, not shipped): the shipped sendling.glb with a tint pack, an eye
# shape and an eye colour applied from sendling-looks.json and the eye kit, and one item in every slot hung on its
# empty, rendered front and three-quarter on Sendy's stage. Everything is loaded back from the exported files.
from wkit import *
import looks as LK
from sheets import Loaded, clear_scene, apply_look, wear, SENDLING, CARDS_W

# name, tint pack, eye shape band, eye colour band, {slot: item id}
OUTFITS = [
    ('Captain Send', 10, 5, 3, dict(head=21, body=22, hand=23, face=18, handLeft=76, pet=147, backdrop=170)),
    ('Sky Sage', 5, 7, 0, dict(head=63, face=13, body=218, hand=267, handLeft=44, pet=152)),
    ('Picnic Day', 9, 4, 5, dict(head=67, eyes=117, face=287, body=15, hand=120, handLeft=273, pet=196)),
    ('Moon Walk', 7, 1, 8, dict(head=215, body=216, hand=113, handLeft=214, pet=221)),
    ('Toy Samurai', 2, 8, 1, dict(head=245, body=246, hand=247, eyes=14, pet=237)),
    ('Paper Pirate', 8, 2, 2, dict(head=181, eyes=184, face=169, body=182, hand=183, handLeft=38, pet=40)),
    ('Spiky Rocker', 3, 6, 6, dict(head=27, eyes=289, face=282, body=28, hand=217, handLeft=29, pet=297)),
    ('Snow Fort', 0, 10, 4, dict(head=4, body=5, hand=6, face=200, handLeft=130, pet=251)),
]


def build_all(sheets_dir):
    out = []
    for i, (name, pack, shape, colour, slots) in enumerate(OUTFITS):
        for yaw, tag in ((0, 'front'), (35, 'three-quarter')):
            clear_scene()
            who = Loaded(SENDLING, 'Sendling')
            for slot, iid in slots.items():
                wear(who, iid, slot)
            apply_look(who, pack=pack, shape=shape, colour=colour)
            label = f'{name} ({LK.TINT_PACKS[pack][1]}, {LK.EYE_SHAPES[shape][2]}, {LK.EYE_COLOURS[colour][2]})'
            p = os.path.join(CARDS_W, 'outfits', f'{i:02d}-{tag}.png')
            card(who, p, yaw=yaw, span=3.0, res=560, label=label if yaw else None)
            out.append(p)
    tile(out, 4, os.path.join(sheets_dir, 'outfits.png'))
    # one back view: what a third-person camera sees
    back = []
    for i in (0, 2, 5, 6):
        name, pack, shape, colour, slots = OUTFITS[i]
        clear_scene()
        who = Loaded(SENDLING, 'Sendling')
        for slot, iid in slots.items():
            wear(who, iid, slot)
        apply_look(who, pack=pack, shape=shape, colour=colour)
        p = os.path.join(CARDS_W, 'outfits', f'{i:02d}-back.png')
        card(who, p, yaw=160, span=3.0, res=560, label=f'{name} from behind')
        back.append(p)
    tile(back, 4, os.path.join(sheets_dir, 'outfits-back.png'))
