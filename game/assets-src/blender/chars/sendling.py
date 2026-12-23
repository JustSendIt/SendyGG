# The Sendling: the player's avatar, Sendy's smaller cousin. Same family (a rocket-egg with Sendy's hull,
# big glossy eyes, brows, blush, a grin and mitten hands), chubbier and 1.8 tall, standing on two fin-legs
# with booted tips, a tail fin and a little thruster whose flame boosts when it runs and jumps.
# Tintable: Tint_Primary (hull, arms), Tint_Secondary (hands, legs, tail fin), Tint_Accent (nose cap,
# band, boots); the client recolours them per player.
from toykit import *

TINTS = {'Tint_Primary': '#9ee81f', 'Tint_Secondary': '#c6ff5e', 'Tint_Accent': '#14170f'}
Z0, HB, RB = 0.36, 1.44, 0.52          # the hull: bottom, height, waist radius
EYE_Z, EYE_DX, EYE_R = Z0 + 0.47 * HB, 0.245, 0.228
PROF = hull(HB, RB, tip=0.84, tipv=0.84, belly=0.62, waist=0.40, shoulder=0.64)
FRONT = lathe_surf(PROF, Z0)


def head_z(r):
    """The height on the upper hull where its radius is r (where a hat of that brim sits)."""
    z = HB
    while z > 0 and prof_r(PROF, z) < r:
        z -= 0.002
    return Z0 + z


# what every item is made to fit (items.py and the wardrobe read it). The wardrobe's slots added four empties
# (2026-11-03): Attach_Body on the hull's axis at the waist (the widest point, radius RB), Attach_Hand_L in the
# left mitten (Attach_Hand_R's mirror), and two on the root, outside the body's squash and lean: Attach_Pet, the
# ground spot a pet follows at (left of the Sendling, out of its swinging hand's way, a little behind), and
# Attach_Backdrop, the ground spot a
# backdrop stands on (behind it).
FIT = dict(head=(0.0, 0.0, head_z(0.30)), head_r=0.30, face_z=EYE_Z, eye_dx=EYE_DX, eye_r=EYE_R,
           face_y=FRONT(EYE_DX, EYE_Z) + EYE_R * 0.72 * (1 - 0.18) - EYE_R * 0.72, back_z=Z0 + 0.5 * HB,
           back_y=prof_r(PROF, 0.5 * HB) * 0.96, body_z=Z0 + 0.4 * HB, pet=(-1.25, 0.3, 0.0), backdrop=(0.0, 1.05, 0.0))


def hand_attach_left(rig):
    """Attach_Hand_L: toykit.hand_attach's mirror, in the left mitten, turned back upright at rest."""
    h = rig.n['Hand_L']
    q = rig.n['Shoulder_L'].matrix_basis.to_quaternion().inverted()
    e = empty('Attach_Hand_L', h, (0, 0, 0), q.to_euler(), (1, 1, 1), size=0.1)
    rig.attach['Attach_Hand_L'] = e
    return e


def build(cards=True):
    reset()
    rig = Rig('Sendling', 'avatar')
    s = std()
    P = M('Tint_Primary', TINTS['Tint_Primary'], rough=0.34)
    S = M('Tint_Secondary', TINTS['Tint_Secondary'], rough=0.36)
    A = M('Tint_Accent', TINTS['Tint_Accent'], rough=0.3)
    D = M('Sendling_Dark', '#2a1846', rough=0.45)
    Id = rig.Id

    # the hull: the lower part in the primary, the nose cap in the accent, a stage band round the belly
    lo, hi = split_prof(PROF, 0.86 * HB)
    mb = MB()
    mb.add(lathe(lo, 40, caps=False), P, loc=(0, 0, Z0))
    mb.add(lathe(hi, 40, caps=False), A, loc=(0, 0, Z0))
    zb = 0.2 * HB
    mb.add(torus(prof_r(PROF, zb) * 0.995, 0.032, 40, 8), A, loc=(0, 0, Z0 + zb))
    # the tail fin (Sendy's fin, smaller) and the thruster, back and under
    fin = [(0.0, 0.30), (0.0, -0.34), (0.74, -1.16), (0.92, -1.06)]
    mb.add(slab(fin, 0.16, bevel=0.035, smooth=True), S,
           M=Matrix.Translation((0, 0.3, Z0 + 0.42)) @ Matrix.Rotation(R(90), 4, 'Z') @ Matrix.Diagonal((0.36, 0.36, 0.36, 1)))
    mb.add(cyl(0.12, 0.12, 24, r2=0.155, z0=-0.12, bevel=0.02), D, loc=(0, 0.13, Z0 + 0.06), rot=(R(-35), 0, 0))
    face(rig, None, FRONT, EYE_Z, EYE_DX, EYE_R, dark='#2a1846', pop=0.18, brow_mat=D, mouth_w=0.95, mouth_h=0.85,
         mouth_carve=True)
    add_blush(mb, rig)
    body = mb.obj(f'{Id}_Body', rig.root)
    rig.add('Body', body)
    carve_mouth(rig, body)                          # the grin is a dent in the hull (and the band across it)
    for k in ('Eye_L', 'Eye_R', 'Brow_L', 'Brow_R', 'Mouth'):
        rig.n[k].parent = body

    flame(rig, body, Z0 + 0.0, scale=0.5, y=0.2)
    rig.n['Flame'].rotation_euler = (R(35), 0, 0)
    rig.n['Flame'].scale = (0.4, 0.4, 0.4)          # a pilot light at rest; clips scale it up to boost

    # fin-legs with booted tips, pivoting at the hip
    for side, sx in (('L', -1), ('R', 1)):
        lb = MB()
        leg = [(-0.07, 0.06), (0.13, 0.08), (0.16, -0.29), (-0.02, -0.29)]
        lb.add(slab([(sx * x, z) for x, z in leg], 0.15, bevel=0.05, smooth=True), S)
        lb.add(sphere(1.0, 20, 10), A, loc=(sx * 0.07, -0.05, -0.315), scale=(0.15, 0.2, 0.1))
        leg_ob = lb.obj(f'{Id}_Leg_{side}', body, (sx * 0.2, 0.0, 0.415))
        rig.add(f'Leg_{side}', leg_ob)
    rig.u['lift'] = 0.1

    zs = Z0 + 0.36 * HB
    arms(rig, body, prof_r(PROF, zs - Z0) * 0.84, zs, length=0.36, r_arm=0.075, r_hand=0.135, tilt=40,
         arm_mat=P, hand_mat=S, segs=14)
    hand_attach(rig)
    hand_attach_left(rig)
    attach(rig, 'Attach_Head', body, FIT['head'])
    attach(rig, 'Attach_Face', body, (0, FIT['face_y'], EYE_Z))
    attach(rig, 'Attach_Back', body, (0, FIT['back_y'], FIT['back_z']))
    attach(rig, 'Attach_Body', body, (0, 0, FIT['body_z']))
    attach(rig, 'Attach_Pet', rig.root, FIT['pet'])
    attach(rig, 'Attach_Backdrop', rig.root, FIT['backdrop'])
    rig.capture()
    clips_character(rig, dict(flame_idle=1.0))
    rec = finish(rig, 'sendling.glb', 'avatar', 'sendling', 12000,
                 dict(tints=list(TINTS), tintDefaults=TINTS, fit=FIT))
    ports = portraits(rig, 'sendling', flame=True)
    rec['portraits'] = ports
    record('avatar', 'sendling', rec)
    if cards:
        sendling_cards(rig)
    return rig


def sendling_cards(rig):
    card(rig, os.path.join(CARDS, 'npcs', 'sendling.png'), yaw=25, span=3.6, flame=True, label='sendling')
    out = []
    for yaw in (0, 35, 90, 155, 180, -35):
        p = os.path.join(CARDS, 'avatar', f'turn-{yaw}.png')
        card(rig, p, yaw=yaw, span=2.4, flame=True, label=f'{yaw} deg')
        out.append(p)
    for name, u in (('Idle', 0.0), ('Walk', 0.25), ('Walk', 0.75), ('Run', 0.25), ('Jump', 0.25), ('Jump', 1.0),
                    ('Fall', 0.3), ('Land', 0.18), ('Wave', 0.25), ('Talk', 0.3), ('Cheer', 0.25), ('Dance', 0.3)):
        p = os.path.join(CARDS, 'avatar', f'clip-{name}-{u}.png')
        card(rig, p, pose=pose_at(rig, name, u), yaw=25, span=2.4, flame=True, label=f'{name} {u}')
        out.append(p)
    # the tints at work: four players' colours
    sets = [('#00e5ff', '#9fe0ff', '#ffb340'), ('#ff7ab8', '#ffd0e6', '#a45cff'), ('#ffb340', '#fff3d6', '#1f9a8f'), ('#6a48c4', '#c6b6ff', '#c6f000')]
    for i, (a, b, c) in enumerate(sets):
        for nm, col in (('Tint_Primary', a), ('Tint_Secondary', b), ('Tint_Accent', c)):
            bpy.data.materials[nm].node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (*hexc(col), 1)
        p = os.path.join(CARDS, 'avatar', f'tint-{i}.png')
        card(rig, p, yaw=20, span=2.4, flame=True, label=f'tints {i + 1}')
        out.append(p)
    tile(out, 6, os.path.join(WORK, 'sheets', 'avatar.png'))
