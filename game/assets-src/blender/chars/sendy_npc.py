# Sendy, the host (npc-sendy.glb): the real Sendy, appended from ~/Desktop/Sendy3D/model/Sendy.blend (the
# file itself is only read). Changes for the universe, nothing else:
#  - his small spheres (eyes, pupils, shines, blush, hands, the tongue) are remade at game resolution with the
#    same radius, place and material, and the subdivision comes off, so he fits the NPC budget (58k → ~14k);
#  - his grin is the dent build_sendy.py carves into Sendy.blend's body (Sendy_MouthInner walls), kept as it
#    is; Sendy_Mouth holds only the tongue, rooted on the dent's floor;
#  - his scale is baked to 0.56 and a new root sits at the ground under his flame tip, about 2.4 tall, with
#    Sendy_Body carrying the hover (the old root carried it);
#  - the flame materials are renamed Neon_Flame / Neon_FlameCore so the client's bloom picks them out;
#  - his Idle is re-keyed on the same rig with the same motion, and Walk, Talk, Wave and Cheer are added.
from toykit import *

K = 0.56            # Sendy.blend's 4.4 units (nose to flame tip) → about 2.4
GROUND = -2.9       # in Sendy.blend's units: just under his flame tip at rest
FLAME_REST = 0.8


def append_sendy():
    with bpy.data.libraries.load(SENDY_BLEND, link=False) as (src, dst):
        dst.objects = list(src.objects)
    for o in dst.objects:
        link(o)
        o.animation_data_clear()
    for a in list(bpy.data.actions):
        bpy.data.actions.remove(a)
    return {o.name: o for o in dst.objects}


def remake(ob, bm):
    """Swap a part's mesh for a game-resolution one (same object, place and material)."""
    mtl = ob.data.materials[0]
    old = ob.data
    me = bpy.data.meshes.new(ob.name + 'Mesh')
    bm.normal_update(); bm.to_mesh(me); bm.free()
    me.materials.append(mtl)
    ob.data = me
    bpy.data.meshes.remove(old)
    ob.modifiers.clear()


def bake_scale(objs, k):
    """Scale every part by k in place: meshes, local offsets and bevel widths (a uniform scale commutes with
    every rotation and scale above it)."""
    for o in objs:
        if o.type == 'MESH':
            o.data.transform(Matrix.Scale(k, 4))
            for m in o.modifiers:
                if m.type == 'BEVEL':
                    m.width *= k
        o.location = o.location * k


def build():
    reset()
    O = append_sendy()
    s = std()
    # game-resolution parts, build_sendy.py's radii
    for side in ('L', 'R'):
        remake(O[f'Sendy_Eye_{side}'], sphere(0.40, 28, 14))
        remake(O[f'Sendy_Pupil_{side}'], sphere(0.50, 20, 10))
        remake(O[f'Sendy_Shine_{side}'], sphere(0.50, 10, 5))
        remake(O[f'Sendy_Blush_{side}'], sphere(0.20, 20, 10))
        remake(O[f'Sendy_Hand_{side}'], sphere(0.25, 24, 12))
        for n in (f'Sendy_Arm_{side}',):
            O[n].modifiers.remove(O[n].modifiers['Subdivision'])
    tongue = sphere(0.55 * 0.5, 20, 10)                 # build_sendy.py's tongue, in the grin's 0.5 dome
    bmesh.ops.transform(tongue, verts=tongue.verts[:],
                        matrix=Matrix.Translation((0, 0, 0.55 * 0.45 * 0.5)) @ Matrix.Diagonal((0.95, 0.75, 0.45, 1)))
    remake(O['Sendy_Mouth'], tongue)
    O['Sendy_Nozzle'].modifiers.remove(O['Sendy_Nozzle'].modifiers['Subdivision'])
    # Sendy.blend's hull is lathed top to bottom, so its faces point inward (fine double-sided, wrong for a
    # culled glTF): every appended part gets outward normals
    for o in O.values():
        if o.type == 'MESH':
            bm = bmesh.new(); bm.from_mesh(o.data)
            bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
            bm.to_mesh(o.data); bm.free()
    for m in bpy.data.materials:
        m.use_backface_culling = m.name not in ('Sendy_Flame',)
    bpy.data.materials['Sendy_Flame'].name = 'Neon_Flame'
    bpy.data.materials['Sendy_FlameCore'].name = 'Neon_FlameCore'

    old_root = O['Sendy']
    body = O['Sendy_Body']
    parts = [o for o in O.values() if o is not old_root]
    old_root.name = 'Sendy_OldRoot'
    bake_scale(parts, K)
    rig = Rig('Sendy', 'npc')
    body.parent = rig.root
    body.location = (0, 0, -GROUND * K)
    body.rotation_euler = (0, 0, 0)
    bpy.data.objects.remove(old_root)

    for k in ('Body', 'Eye_L', 'Eye_R', 'Pupil_L', 'Pupil_R', 'Shine_L', 'Shine_R', 'Brow_L', 'Brow_R', 'Mouth',
              'Shoulder_L', 'Shoulder_R', 'Arm_L', 'Arm_R', 'Hand_L', 'Hand_R', 'Flame'):
        rig.add(k, bpy.data.objects['Sendy_' + k])
    for side, sx in (('L', -1), ('R', 1)):
        rig.n['Shoulder_' + side].rotation_euler = (0, R(sx * 38), 0)          # build_sendy.py's rest
        rig.n['Eye_' + side].scale = (1.0, 0.72, 1.12)
    rig.n['Flame'].scale = (1.0, 1.0, FLAME_REST)
    rig.u['look'] = 0.13 * K
    rig.u['brow'] = 0.14 * K

    # attachments: a hat sits where his nose cone is 0.27 wide, glasses in front of his eyes, a pack on his back
    prof = hull(2.9, 0.96)                       # build_sendy.py's hull, bottom at -1.4
    hs = 1.05
    z = 2.9
    while prof_r(prof, z) < 0.30 * hs / K:
        z -= 0.002
    attach(rig, 'Attach_Head', body, (0, 0, (z - 1.4) * K), scale=hs)
    attach(rig, 'Attach_Face', body, (0, -0.86 * K, 0.1 * K), scale=1.03 * 0.44 / 0.245 * K)
    attach(rig, 'Attach_Back', body, (0, 0.9 * K, -0.05 * K), scale=1.15)
    hand_attach(rig, 1.0)
    rig.capture()

    def idle(u):
        # his own Idle (build_sendy.py): bob, sway, arms drifting, flame flicker, a blink near the end
        a = 2 * math.pi * u
        return dict(bz=0.075 * K * math.sin(a), pitch=1.6 * math.sin(a + 0.7), yaw=2.4 * math.sin(a),
                    armL=-7 * math.sin(a + 1.1), armR=-7 * math.sin(a + 1.1), armLf=5 * math.sin(a), armRf=-5 * math.sin(a),
                    flame=1 + 0.28 * math.sin(a * 4), flameW=1 + 0.10 * math.sin(a * 5),
                    shut=0.92 * math.sin((u * 60 - 46) / 6 * math.pi) if 46 <= u * 60 <= 52 else 0.0)
    clip(rig, 'Idle', 2.0, idle)

    def walk(u):
        # he hovers: a forward lean, a stronger flame, arms trailing
        return dict(bz=0.05 * K * wave(u, 2), pitch=10 + 2 * wave(u, 2), roll=3 * wave(u), yaw=3 * wave(u, 1, 0.25),
                    armL=-10, armR=-10, armLs=-18 + 8 * wave(u), armRs=-18 - 8 * wave(u), flame=1.4 + 0.25 * wave(u, 4),
                    flameW=1.1, brow=6, browUp=0.4, lookY=-0.1)
    clip(rig, 'Walk', 1.0, walk)
    clips_social(rig, 1.0)

    rec = finish(rig, 'npc-sendy.glb', 'npc', 'sendy', 15000, dict(source='~/Desktop/Sendy3D/model/Sendy.blend'))
    rec['portraits'] = portraits(rig, 'sendy', flame=True)
    record('npc', 'sendy', rec)
    lineup_card(rig, 'sendy', flame=True)
    return rig


def lineup_card(rig, key, flame=False, label=None):
    card(rig, os.path.join(CARDS, 'npcs', f'{key}.png'), yaw=25, span=3.6, flame=flame, label=label or key)
