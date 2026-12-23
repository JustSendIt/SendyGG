# The meme cast (UNIVERSE.md §7): seventeen original toys of meme archetypes, built the way Sendy is built
# (an egg or block body, big glossy eyes, brows, blush, mitten hands) with the synthwave neon as accents, each
# with a silhouette of its own: you can tell them apart at 40 px. sendy_npc.py makes the eighteenth, Sendy.
# No real people and none of the banned designs (UNIVERSE §1.6): every one is drawn from scratch here.
from toykit import *
import sendling
from sendy_npc import lineup_card

FIT = sendling.FIT
S_BACK_R = sendling.FIT['back_y']


def start(key):
    reset()
    return Rig(key[0].upper() + key[1:], 'npc'), std()


def head_at(prof, z0, r):
    """Where a brim of radius r sits on the top of a lathe hull."""
    top = max(z for _, z in prof)
    z = top
    while z > 0 and prof_r(prof, z) < r:
        z -= 0.002
    return z0 + z


def attach_set(rig, body, head, head_r, face_y, face_z, eye_dx, back_y, back_z, back_r=None):
    """The four attachment empties, scaled so the Sendling's items fit this head, face and back."""
    attach(rig, 'Attach_Head', body, head, scale=round(head_r / FIT['head_r'], 3))
    attach(rig, 'Attach_Face', body, (0, face_y, face_z), scale=round(eye_dx / FIT['eye_dx'], 3))
    attach(rig, 'Attach_Back', body, (0, back_y, back_z), scale=round((back_r or back_y) / S_BACK_R, 3))


def eye_front_y(front, eye_dx, eye_z, eye_r, pop=0.18):
    return front(eye_dx, eye_z) + eye_r * 0.72 * (1 - pop) - eye_r * 0.72


def done(rig, key, *, flame=False, walk=0.9, hop=0.05, sway=1.0, hand_scale=1.0, expr=None, budget=15000, fi=1.0):
    if 'Hand_R' in rig.n and 'Attach_Hand_R' not in rig.attach:
        hand_attach(rig, hand_scale)
    rig.capture()
    clips_npc(rig, fi=fi, walk_dur=walk, hop=hop, sway=sway)
    rec = finish(rig, f'npc-{key}.glb', 'npc', key, budget)
    rec['portraits'] = portraits(rig, key, flame=flame, exprs=expr)
    record('npc', key, rec)
    lineup_card(rig, key, flame=flame)
    return rig


def wag(name, axis, amp, k=1, clip_amp=None):
    """A hook: node name swings about axis (a unit vector) by amp degrees, k times a clip (more in some clips)."""
    def h(rig, p, g):
        ob = rig.n.get(name)
        if ob is None:
            return
        a = amp * (clip_amp or {}).get(p.get('_clip'), 1.0)
        l, q, s = rig.base[name]
        ob.rotation_quaternion = Quaternion(axis, R(a * wave(p.get('_u', 0.0), k))) @ q
    return h


# ---------------------------------------------------------------- 2 Ribbit, a chill philosopher frog
def ribbit():
    rig, s = start('ribbit')
    skin, belly, dark = '#3ddc97', '#e9ffd2', '#1d6b4a'
    SK = M('Ribbit_Skin', skin, rough=0.32); BE = M('Ribbit_Belly', belly, rough=0.4)
    z0, h, r = 0.1, 1.12, 0.64
    prof = hull(h, r, tip=1.0, tipv=0.9, belly=0.8, waist=0.36, shoulder=0.7)
    hf = lathe_surf(prof, z0)
    bx, bz, br = 0.28, z0 + 0.96, 0.25
    by = hf(bx, bz) * 0.45

    def front(x, z):
        y = hf(x, z)
        for sx in (-1, 1):
            d = br * br - (x - sx * bx) ** 2 - (z - bz) ** 2
            if d > 0:
                y = min(y, by - math.sqrt(d))
        return y
    mb = MB().add(hull_part(prof, 40, z0=z0), SK)
    for sx in (-1, 1):
        mb.add(sphere(br, 24, 12), SK, loc=(sx * bx, by, bz))
    mb.add(sphere(1, 28, 14), BE, loc=(0, hf(0, z0 + 0.32) + 0.2, z0 + 0.32), scale=(0.46, 0.25, 0.3))
    # the lily-pad hat: a pad with its notch, a cyan neon rim, and a lotus on top
    pad = [(0.4 * math.cos(a), 0.4 * math.sin(a)) for a in [R(-70 + 330 * k / 30) for k in range(31)]] + [(0.0, 0.0)]
    hat = Matrix.Translation((0, 0.16, z0 + h + 0.16)) @ Matrix.Rotation(R(22), 4, 'X') @ Matrix.Rotation(R(90), 4, 'X')
    mb.add(slab(pad, 0.06, bevel=0.022, smooth=True), M('Ribbit_Pad', '#2f9e4f', rough=0.5), M=hat)
    mb.add(torus(0.4, 0.016, 40, 6, arc=R(330), a0=R(-70)), neon('Cyan', 'cyan'), M=hat @ Matrix.Rotation(R(-90), 4, 'X'))
    petal = M('Ribbit_Lotus', '#ff9ad5', rough=0.4)
    flower = hat @ Matrix.Rotation(R(-90), 4, 'X') @ Matrix.Translation((0.14, -0.04, 0.03))
    for k in range(7):
        a = 2 * math.pi * k / 7
        mb.add(sphere(1, 12, 6), petal, M=flower @ Matrix.Rotation(a, 4, 'Z') @ Matrix.Translation((0.09, 0, 0.05)) @ Matrix.Rotation(R(-40), 4, 'Y') @ Matrix.Diagonal((0.11, 0.05, 0.03, 1)))
    mb.add(sphere(0.055, 12, 6), M('Ribbit_Gold', 'gold', rough=0.3), M=flower @ Matrix.Translation((0, 0, 0.07)))
    face(rig, None, front, bz + 0.02, bx, 0.19, dark=dark, pop=0.3, brow_dz=1.25, brow_tilt=-2,
         mouth_z=z0 + 0.66, mouth_w=2.3, mouth_h=0.45, mouth_d=0.5, blush_dx=1.85, blush_dz=-1.4)
    body = make_body(rig, mb)
    arms(rig, body, prof_r(prof, 0.45) * 0.86, z0 + 0.45, length=0.4, r_arm=0.08, r_hand=0.13, tilt=42,
         arm_mat=SK, hand_mat=BE)
    feet(rig, body, 0.3, 0.12, foot=(0.2, 0.24, 0.07), mat=M('Ribbit_Feet', '#2fb57a', rough=0.4), toe=0.1, splay=12)
    ef = eye_front_y(front, bx, bz, 0.19, 0.3)
    attach_set(rig, body, (0, 0.16, z0 + h + 0.2), 0.42, ef, bz + 0.02, bx, prof_r(prof, 0.5) * 0.95, z0 + 0.55)
    expr = dict(EXPR)
    expr['neutral'] = dict(shut=0.3, brow=-2)            # chill: lids half down
    rig.extra['rest_shut'] = 0.3
    return done(rig, 'ribbit', expr=expr, walk=1.0, hop=0.08)


# ---------------------------------------------------------------- 3 Shibe, a Shiba who speaks in "such send, very wow"
def shibe():
    rig, s = start('shibe')
    fur, cream, dark = '#f39a3d', '#fff1d9', '#7a3c10'
    FU = M('Shibe_Fur', fur, rough=0.4); CR = M('Shibe_Cream', cream, rough=0.45)
    z0, h, r = 0.14, 1.38, 0.56
    prof = hull(h, r, tip=0.95, tipv=0.86, belly=0.65, waist=0.38, shoulder=0.66)
    hf = lathe_surf(prof, z0)
    ez, edx, er = z0 + 0.82, 0.22, 0.19
    mz = z0 + 0.5
    mb = MB().add(hull_part(prof, 40, z0=z0), FU)
    # the white mask: cheeks and muzzle, the snout and its nose
    mb.add(sphere(1, 28, 14), CR, loc=(0, hf(0, mz + 0.05) + 0.16, mz + 0.05), scale=(0.4, 0.25, 0.27))
    mb.add(sphere(1, 28, 14), CR, loc=(0, hf(0, z0 + 0.3) + 0.2, z0 + 0.3), scale=(0.36, 0.25, 0.3))
    sn = (0, hf(0, mz + 0.14) - 0.06, mz + 0.14)
    mb.add(sphere(1, 20, 10), CR, loc=sn, scale=(0.15, 0.12, 0.1))
    mb.add(sphere(1, 16, 8), M('Shibe_Nose', '#1d1420', rough=0.2), loc=(0, sn[1] - 0.1, sn[2] + 0.04), scale=(0.06, 0.045, 0.045))
    # pointed ears, cream inside
    for sx in (-1, 1):
        E = Matrix.Translation((sx * 0.26, 0.02, z0 + h * 0.86)) @ Matrix.Rotation(R(sx * -24), 4, 'Y')
        mb.add(slab([(-0.15, 0.0), (0.15, 0.0), (0.0, 0.32)], 0.1, bevel=0.035, smooth=True), FU, M=E)
        mb.add(slab([(-0.08, 0.04), (0.08, 0.04), (0.0, 0.22)], 0.04, bevel=0.012, smooth=True), CR, M=E @ Matrix.Translation((0, -0.05, 0)))
    # the lime neckerchief
    nz = z0 + 0.3
    mb.add(torus(prof_r(prof, 0.3) * 1.0, 0.045, 40, 8), M('Shibe_Kerchief', 'lime2', rough=0.45), loc=(0, 0, nz + 0.0), scale=(1, 1, 0.8))
    mb.add(slab([(-0.18, 0.0), (0.18, 0.0), (0.0, -0.22)], 0.04, bevel=0.015, smooth=True), M('Shibe_Kerchief', 'lime2'),
           loc=(0, hf(0, nz) - 0.05, nz - 0.01), rot=(R(-12), 0, 0))
    mb.add(torus(prof_r(prof, 0.3) * 1.04, 0.012, 40, 6), neon('Lime', 'lime2'), loc=(0, 0, nz - 0.04))
    face(rig, None, lambda x, z: hf(x, z) - (0.05 if z < mz + 0.25 else 0), ez, edx, er, dark=dark, pop=0.22,
         brow=True, brow_mat=CR, brow_len=0.45, brow_th=0.32, brow_dz=1.45, brow_tilt=0,
         mouth_z=mz - 0.02, mouth_w=0.8, mouth_h=0.7, mouth_d=0.55, mouth_in=0.05, blush_dx=1.75, blush_dz=-1.0)
    body = make_body(rig, mb)
    # the curled tail, cream at the tip
    tb = MB()
    pts = []
    for k in range(16):
        t = k / 15
        a = R(-30 + 300 * t)
        rr = 0.17 * (1 - 0.45 * t)
        pts.append((rr * math.sin(a) * 0.6, 0.12 + 0.1 * t + rr * 0.3, 0.12 + rr * math.cos(a) + 0.2 * t))
    tb.add(tube(pts[:11], [0.085 - 0.002 * i for i in range(11)], 12), FU)
    tb.add(tube(pts[10:], [0.065 - 0.006 * i for i in range(6)], 12), CR)
    tail = tb.obj('Shibe_Tail', body, (0, prof_r(prof, 0.25) * 0.88, z0 + 0.25))
    rig.add('Tail', tail)
    rig.hooks.append(wag('Tail', (0, 1, 0), 14, 2, {'Walk': 1.4, 'Cheer': 2.0, 'Wave': 1.6}))
    arms(rig, body, prof_r(prof, 0.38) * 0.86, z0 + 0.38, length=0.42, r_arm=0.085, r_hand=0.14, tilt=40,
         arm_mat=FU, hand_mat=CR)
    feet(rig, body, 0.22, 0.14, foot=(0.13, 0.18, 0.08), mat=CR, toe=0.06,
         extra=lambda mb_, sx: mb_.add(sphere(1, 14, 7), FU, loc=(0, 0.02, -0.03), scale=(0.11, 0.12, 0.08)))
    ef = eye_front_y(hf, edx, ez, er, 0.22)
    attach_set(rig, body, (0, 0, head_at(prof, z0, 0.3) - 0.02), 0.3, ef, ez, edx, prof_r(prof, 0.6) * 0.95, z0 + 0.6)
    return done(rig, 'shibe', walk=0.8, hop=0.07)


# ---------------------------------------------------------------- 4 Diamond Ape, crystal hands, never sells
def ape():
    rig, s = start('ape')
    fur, tan, dark = '#4d2f78', '#eabb8c', '#24133d'
    FU = M('Ape_Fur', fur, rough=0.5); TA = M('Ape_Face', tan, rough=0.45)
    GEM = M('Gem_Diamond', 'dia', rough=0.08, emit='dia', emit_str=0.35)
    z0, h, r = 0.16, 1.7, 0.76
    prof = hull(h, r, tip=0.98, tipv=0.9, belly=0.7, waist=0.55, shoulder=0.8)
    hf = lathe_surf(prof, z0)
    ez, edx, er = z0 + 1.12, 0.25, 0.2
    mb = MB().add(hull_part(prof, 40, z0=z0), FU)
    # the face plate (a heart of two lobes) and the muzzle
    for sx in (-1, 1):
        mb.add(sphere(1, 24, 12), TA, loc=(sx * 0.22, hf(sx * 0.22, ez + 0.02) + 0.13, ez + 0.02), scale=(0.3, 0.16, 0.32))
    mz = z0 + 0.78
    mb.add(sphere(1, 28, 14), TA, loc=(0, hf(0, mz) + 0.16, mz), scale=(0.44, 0.3, 0.3))
    for sx in (-1, 1):
        mb.add(sphere(0.035, 10, 5), M('Ape_Dark', dark), loc=(sx * 0.07, hf(0, mz + 0.14) - 0.13, mz + 0.14))
        # ears
        mb.add(sphere(1, 20, 10), FU, loc=(sx * prof_r(prof, 0.68 * h) * 0.98, 0.04, z0 + 0.68 * h), scale=(0.17, 0.08, 0.2))
        mb.add(sphere(1, 16, 8), TA, loc=(sx * (prof_r(prof, 0.68 * h) * 0.98 + 0.02), -0.04, z0 + 0.68 * h), scale=(0.1, 0.04, 0.12))
    # a tuft, and the chest diamond (the only neon on him)
    for k, (x, a) in enumerate(((-0.08, -20), (0.0, 0), (0.08, 20))):
        mb.add(cone(0.07, 0.22, 10), FU, loc=(x, 0.02, z0 + h - 0.07), rot=(R(-15), R(a), 0))
    cz = z0 + 0.36
    mb.add(gem(0.16, 0.06, 0.16, 8), neon('Diamond', 'dia', 1.2), loc=(0, hf(0, cz) - 0.05, cz), rot=(R(90), 0, 0))
    face(rig, None, lambda x, z: hf(x, z) - 0.1, ez, edx, er, dark=dark, pop=0.25, brow_th=0.26, brow_len=0.95, brow_tilt=3,
         mouth_z=mz - 0.04, mouth_w=1.15, mouth_h=0.62, mouth_d=0.5, mouth_in=-0.55, blush_dx=1.6, blush_dz=-0.85)
    body = make_body(rig, mb)

    def crystal(rig_, side, sx, sh, hx):
        g = MB()
        g.add(gem(0.27, 0.12, 0.27, 8), GEM, rot=(0, R(90 * sx), 0), scale=(1.0, 1.0, 1.25))
        g.add(gem(0.12, 0.05, 0.12, 6), GEM, loc=(sx * 0.1, -0.18, 0.16), rot=(R(-60), R(30 * sx), 0))
        g.add(gem(0.11, 0.05, 0.11, 6), GEM, loc=(sx * 0.15, 0.16, 0.13), rot=(R(60), R(30 * sx), 0))
        return g.obj(f'Ape_Hand_{side}', sh, (hx * 1.05, 0, 0))
    arms(rig, body, prof_r(prof, 0.5 * h) * 0.86, z0 + 0.5 * h, length=0.66, r_arm=0.13, r_hand=0.22, tilt=46,
         arm_mat=FU, hand_mat=GEM, hand=crystal)
    feet(rig, body, 0.32, 0.16, foot=(0.17, 0.22, 0.1), mat=M('Ape_Feet', '#3a225e', rough=0.5), toe=0.06)
    ef = eye_front_y(lambda x, z: hf(x, z) - 0.1, edx, ez, er, 0.25)
    attach_set(rig, body, (0, 0, head_at(prof, z0, 0.42)), 0.42, ef, ez, edx, prof_r(prof, 0.55 * h) * 0.95, z0 + 0.55 * h)
    return done(rig, 'ape', walk=1.1, hop=0.04, hand_scale=1.2)


# ---------------------------------------------------------------- 5 Laser Bull, all hype
def bull():
    rig, s = start('bull')
    hide, snout, dark = '#e8344a', '#ffa3b4', '#5a0f1f'
    HI = M('Bull_Hide', hide, rough=0.38); SN = M('Bull_Snout', snout, rough=0.42)
    HORN = M('Bull_Horn', '#fff1d6', rough=0.35); GOLD = M('Bull_Gold', 'gold', rough=0.28, metal=0.35)
    LASER = neon('Laser', '#ff2b6a', 2.4)
    z0, h, r = 0.15, 1.6, 0.72
    prof = hull(h, r, tip=0.95, tipv=0.88, belly=0.65, waist=0.45, shoulder=0.72)
    hf = lathe_surf(prof, z0)
    ez, edx, er = z0 + 1.08, 0.24, 0.19
    mz = z0 + 0.66
    mb = MB().add(hull_part(prof, 40, z0=z0), HI)
    mb.add(sphere(1, 28, 14), SN, loc=(0, hf(0, mz) + 0.12, mz), scale=(0.46, 0.3, 0.27))
    for sx in (-1, 1):
        mb.add(sphere(1, 12, 6), M('Bull_Dark', dark), loc=(sx * 0.12, hf(0, mz + 0.1) - 0.15, mz + 0.1), scale=(0.05, 0.03, 0.035))
        # horns: out and up, gold tipped
        base = Vector((sx * prof_r(prof, 0.86 * h) * 0.9, 0.02, z0 + 0.86 * h))
        pts = [base + Vector((sx * 0.34 * t + sx * 0.08 * t * t, -0.05 * t, 0.06 * t + 0.32 * t ** 2.2)) for t in [k / 9 for k in range(10)]]
        mb.add(tube(pts[:8], [0.1 - 0.007 * k for k in range(8)], 12), HORN)
        mb.add(tube(pts[7:], [0.052, 0.04, 0.02], 12), GOLD)
        # ears
        mb.add(sphere(1, 14, 7), HI, loc=(sx * (prof_r(prof, 0.74 * h) + 0.06), 0.02, z0 + 0.74 * h), rot=(0, R(sx * 30), 0), scale=(0.15, 0.06, 0.08))
    mb.add(torus(0.08, 0.018, 24, 8), GOLD, loc=(0, hf(0, mz - 0.05) - 0.27, mz - 0.07), rot=(R(80), 0, 0))
    for k in range(4):
        mb.add(sphere(1, 12, 6), M('Bull_Tuft', '#a01c35', rough=0.5), loc=(-0.09 + 0.06 * k, 0.0, z0 + h - 0.04), scale=(0.07, 0.07, 0.11))
    # a champion's belt
    bz = z0 + 0.32
    mb.add(torus(prof_r(prof, 0.17) * 1.0, 0.055, 40, 8), GOLD, loc=(0, 0, bz), scale=(1, 1, 1.0))
    mb.add(cyl(0.12, 0.05, 20, bevel=0.015), GOLD, loc=(0, hf(0, bz) - 0.02, bz), rot=(R(90), 0, 0))
    mb.add(gem(0.06, 0.025, 0.06, 6), neon('Lime', 'lime2'), loc=(0, hf(0, bz) - 0.08, bz), rot=(R(90), 0, 0))
    face(rig, None, hf, ez, edx, er, dark=dark, pop=0.2, brow_tilt=-14, brow_th=0.22,
         mouth_z=mz - 0.05, mouth_w=1.0, mouth_h=0.6, mouth_d=0.5, mouth_in=-0.5, blush=False)
    body = make_body(rig, mb, blush=False)
    # the lasers: a beam from each eye, pulsing (Bull_Laser_L / _R)
    for side, sx in (('L', -1), ('R', 1)):
        lb = MB().add(cyl(0.035, 0.9, 12, r2=0.012), LASER, rot=(R(90), 0, 0))
        lb.add(sphere(0.06, 12, 6), LASER)
        y = hf(sx * edx, ez) - 0.1
        ob = lb.obj(f'Bull_Laser_{side}', body, (sx * edx, y, ez))
        ob.rotation_euler = (R(90 + 4), 0, R(-sx * 4))
        ob.rotation_euler = (0, 0, 0)
        rig.add(f'Laser_{side}', ob)

    def lasers(rig_, p, g):
        u = p.get('_u', 0.0)
        for side in ('L', 'R'):
            ob = rig_.n[f'Laser_{side}']
            l, q, sc_ = rig_.base[f'Laser_{side}']
            f = 1 + 0.18 * wave(u, 6) + (0.25 if p.get('_clip') == 'Cheer' else 0)
            shut = max(g('shut'), g('wink') if side == 'L' else 0)
            ob.scale = (sc_[0] * f * (1 - shut), sc_[1] * (1 + 0.1 * wave(u, 3)) * (1 - 0.8 * shut), sc_[2] * f * (1 - shut))
            ob.location = l + Vector((g('lookX') * rig_.u['look'], 0, g('lookY') * rig_.u['look']))
    rig.hooks.append(lasers)
    hoof = M('Bull_Hoof', '#3a1a2a', rough=0.4)
    arms(rig, body, prof_r(prof, 0.42 * h) * 0.86, z0 + 0.42 * h, length=0.5, r_arm=0.11, r_hand=0.17, tilt=42,
         arm_mat=HI, hand_mat=hoof, thumb=False)
    feet(rig, body, 0.3, 0.15, foot=(0.16, 0.2, 0.1), mat=hoof, toe=0.04)
    ef = eye_front_y(hf, edx, ez, er, 0.2)
    attach_set(rig, body, (0, 0, head_at(prof, z0, 0.36)), 0.36, ef, ez, edx, prof_r(prof, 0.55 * h) * 0.95, z0 + 0.55 * h)
    expr = dict(EXPR)
    expr['neutral'] = dict(brow=-4)
    return done(rig, 'bull', walk=0.8, hop=0.06, expr=expr)


# ---------------------------------------------------------------- 6 Grizz, the kindly doomer bear
def bear():
    rig, s = start('bear')
    fur, tan, dark = '#9a6644', '#e9c194', '#3d2314'
    FU = M('Bear_Fur', fur, rough=0.5); TA = M('Bear_Muzzle', tan, rough=0.5)
    z0, h, r = 0.15, 1.95, 0.82
    prof = hull(h, r, tip=1.0, tipv=0.94, belly=0.72, waist=0.42, shoulder=0.75)
    hf = lathe_surf(prof, z0)
    ez, edx, er = z0 + 1.32, 0.25, 0.2
    mz = z0 + 1.0
    mb = MB().add(hull_part(prof, 44, z0=z0), FU)
    mb.add(sphere(1, 28, 14), TA, loc=(0, hf(0, mz + 0.04) + 0.12, mz + 0.04), scale=(0.34, 0.24, 0.24))
    mb.add(sphere(1, 16, 8), M('Bear_Nose', '#2a1610', rough=0.2), loc=(0, hf(0, mz + 0.16) - 0.1, mz + 0.16), scale=(0.1, 0.06, 0.07))
    mb.add(sphere(1, 28, 14), TA, loc=(0, hf(0, z0 + 0.45) + 0.24, z0 + 0.45), scale=(0.55, 0.3, 0.42))
    for sx in (-1, 1):
        ex = sx * 0.42
        ez_ = z0 + h * 0.92
        mb.add(sphere(1, 20, 10), FU, loc=(ex, 0.0, ez_), scale=(0.2, 0.12, 0.2))
        mb.add(sphere(1, 16, 8), TA, loc=(ex * 1.02, -0.07, ez_ - 0.01), scale=(0.12, 0.05, 0.12))
    # the cozy scarf: knitted stripes of magenta and cyan, and a tail hanging over the chest
    sz = z0 + 0.86
    stripes = [M('Bear_ScarfM', 'magenta', rough=0.8), M('Bear_ScarfC', 'cyan', rough=0.8)]
    rr = prof_r(prof, 0.86) * 1.0
    for k in range(12):
        mb.add(torus(rr, 0.075, 4, 10, arc=2 * math.pi / 12, a0=2 * math.pi * k / 12), stripes[k % 2], loc=(0, 0, sz), scale=(1, 1, 0.9))
    for k in range(4):
        zz = sz - 0.12 - 0.13 * k
        mb.add(box(0.24, 0.07, 0.13, bevel=0.03), stripes[k % 2], loc=(0.3, hf(0.3, zz) - 0.05, zz), rot=(R(-10), 0, R(6)))
    face(rig, None, hf, ez, edx, er, dark=dark, pop=0.18, sc=(1.0, 0.72, 0.98), brow_tilt=-16, brow_th=0.2,
         mouth_z=mz - 0.12, mouth_w=0.7, mouth_h=0.55, mouth_d=0.5, mouth_in=-0.35, blush_dx=1.8, blush_dz=-0.8)
    body = make_body(rig, mb)
    arms(rig, body, prof_r(prof, 0.5 * h) * 0.88, z0 + 0.5 * h, length=0.55, r_arm=0.13, r_hand=0.2, tilt=48,
         arm_mat=FU, hand_mat=TA)
    feet(rig, body, 0.36, 0.16, foot=(0.19, 0.24, 0.1), mat=FU, toe=0.06,
         extra=lambda mb_, sx: mb_.add(sphere(1, 14, 7), TA, loc=(0, -0.2, -0.03), scale=(0.11, 0.06, 0.06)))
    ef = eye_front_y(hf, edx, ez, er, 0.18)
    attach_set(rig, body, (0, 0, head_at(prof, z0, 0.45)), 0.45, ef, ez, edx, prof_r(prof, 0.6 * h) * 0.95, z0 + 0.6 * h)
    expr = dict(EXPR)
    expr['happy'] = dict(EXPR['happy'], brow=18)
    return done(rig, 'bear', walk=1.1, hop=0.04, expr=expr, sway=0.7)


# ---------------------------------------------------------------- 7 Gm Rooster, the check-in herald
def rooster():
    rig, s = start('rooster')
    white, dark = '#fff4e0', '#5a3a1a'
    WH = M('Rooster_Feather', white, rough=0.45); RED = M('Rooster_Comb', '#ff3d4f', rough=0.38)
    BEAK = M('Rooster_Beak', '#ffb340', rough=0.32)
    z0, h, r = 0.22, 1.36, 0.56
    prof = hull(h, r, tip=0.92, tipv=0.86, belly=0.62, waist=0.38, shoulder=0.66)
    hf = lathe_surf(prof, z0)
    ez, edx, er = z0 + 0.9, 0.2, 0.18
    bz = z0 + 0.66
    mb = MB().add(hull_part(prof, 40, z0=z0), WH)
    for k, (y, zz, rr) in enumerate(((-0.12, 0.02, 0.12), (0.02, 0.07, 0.14), (0.16, 0.03, 0.12), (0.28, -0.04, 0.1))):
        mb.add(sphere(rr, 18, 9), RED, loc=(0, y, z0 + h - 0.03 + zz))
    by = hf(0, bz)
    mb.add(cone(0.11, 0.22, 16), BEAK, loc=(0, by + 0.04, bz + 0.02), rot=(R(90), 0, 0), scale=(1.1, 1, 0.75))
    mb.add(sphere(1, 16, 8), RED, loc=(0, by + 0.02, bz - 0.17), scale=(0.07, 0.05, 0.1))
    # the tail: five neon-tipped plumes fanning up behind
    cols = [M('Rooster_TailM', 'magenta', rough=0.4), M('Rooster_TailV', 'violet', rough=0.4), M('Rooster_TailC', 'cyan', rough=0.4)]
    for k in range(5):
        a = R(-40 + 20 * k)
        pts = [Vector((math.sin(a) * 0.5 * t, 0.4 + 0.42 * t - 0.2 * t * t, z0 + 0.45 + 1.25 * t - 0.25 * t ** 3)) for t in [i / 7 for i in range(8)]]
        mb.add(tube(pts, [0.05, 0.075, 0.09, 0.095, 0.09, 0.08, 0.06, 0.04], 10), cols[(k + 1) % 3])
        mb.add(sphere(0.045, 10, 5), neon('Magenta' if k % 2 else 'Cyan', 'magenta' if k % 2 else 'cyan'), loc=tuple(pts[-1]))
    face(rig, None, hf, ez, edx, er, dark=dark, pop=0.2, brow_tilt=8, mouth=None, blush_dx=1.9, blush_dz=-1.0)
    body = make_body(rig, mb)
    # the lower beak is his Mouth: it opens as he crows
    m = MB().add(cone(0.1, 0.17, 16), BEAK, rot=(R(90), 0, 0), scale=(1.0, 1, 0.5))
    mo = m.obj('Rooster_Mouth', body, (0, by + 0.04, bz - 0.06))
    rig.add('Mouth', mo)

    def wing(rig_, side, sx, sh, hx):
        w = MB().add(sphere(1, 18, 9), WH, scale=(0.2, 0.08, 0.15))
        for k in range(3):
            w.add(sphere(1, 12, 6), WH, loc=(sx * (0.12 + 0.03 * k), 0, -0.06 - 0.04 * k), scale=(0.1, 0.05, 0.06))
        if side == 'R':
            # the gm coffee mug: white, a lime band, steam
            w.add(cyl(0.11, 0.2, 20, bevel=0.02), M('Rooster_Mug', '#ffffff', rough=0.3), loc=(sx * 0.05, -0.12, -0.02), rot=(-R(sh.rotation_euler[1] * 0), R(-sx * 40), 0))
            w.add(torus(0.112, 0.018, 24, 6), M('Rooster_MugBand', 'lime2'), loc=(sx * 0.05 - sx * 0.07, -0.12, 0.04), rot=(0, R(-sx * 40), 0))
            w.add(torus(0.06, 0.018, 16, 6), M('Rooster_Mug', '#ffffff'), loc=(sx * 0.2, -0.12, 0.0), rot=(R(90), 0, R(90)))
        return w.obj(f'Rooster_Hand_{side}', sh, (hx, 0, 0))
    arms(rig, body, prof_r(prof, 0.4 * h) * 0.86, z0 + 0.4 * h, length=0.36, r_arm=0.08, r_hand=0.15, tilt=40,
         arm_mat=WH, hand_mat=WH, hand=wing)
    leg = M('Rooster_Legs', '#ffb340', rough=0.35)

    def toes(mb_, sx):
        for a in (-30, 0, 30):
            mb_.add(cyl(0.025, 0.16, 8, bevel=0.01), leg, loc=(0, 0, -0.19), rot=(R(90), 0, R(a)))
    feet(rig, body, 0.18, 0.22, foot=(0.07, 0.07, 0.03), mat=leg, toe=0.0, leg=0.035, extra=toes)
    ef = eye_front_y(hf, edx, ez, er, 0.2)
    attach_set(rig, body, (0, 0.06, z0 + h + 0.08), 0.3, ef, ez, edx, prof_r(prof, 0.55 * h) * 0.95, z0 + 0.55 * h)
    return done(rig, 'rooster', walk=0.7, hop=0.07)


# ---------------------------------------------------------------- 8 the WAGMI Wizard, who explains facets as spells
def wizard():
    rig, s = start('wizard')
    skin, robe, dark = '#ece0ff', '#5a3fd0', '#4a3a6a'
    SK = M('Wizard_Skin', skin, rough=0.4); RB = M('Wizard_Robe', robe, rough=0.5)
    GOLD = M('Wizard_Gold', 'gold', rough=0.3, metal=0.3); BEARD = M('Wizard_Beard', '#ffffff', rough=0.7)
    z0, h, r = 0.05, 1.5, 0.58
    prof = hull(h, r, tip=0.9, tipv=0.86, belly=0.6, waist=0.36, shoulder=0.66)
    hf = lathe_surf(prof, z0)
    ez, edx, er = z0 + 1.0, 0.2, 0.18
    mb = MB().add(hull_part(prof, 40, z0=z0), SK)
    # the robe: a bell from the chest to the ground, gold hem and stars
    robe_p = [(0.0, 0.0), (0.74, 0.0), (0.74, 0.06), (0.66, 0.3), (0.6, 0.62), (0.52, 0.76), (0.0, 0.8)]
    mb.add(lathe(robe_p, 40), RB)
    mb.add(torus(0.72, 0.035, 40, 8), GOLD, loc=(0, 0, 0.05))
    for k in range(6):
        a = 2 * math.pi * (k + 0.5) / 6
        zz = 0.2 + 0.25 * (k % 2)
        rr = 0.7 - 0.12 * (zz / 0.6)
        mb.add(slab(star_pts(5, 0.06, 0.025), 0.02), GOLD, loc=(rr * math.cos(a), rr * math.sin(a), zz), rot=(0, 0, a + R(90)))
    # the beard: a soft cloud under the smile
    for (x, z, rr) in ((0, -0.05, 0.2), (-0.15, 0.02, 0.15), (0.15, 0.02, 0.15), (-0.08, -0.2, 0.15), (0.08, -0.2, 0.15), (0, -0.32, 0.12)):
        mb.add(sphere(rr, 18, 9), BEARD, loc=(x, hf(0, ez - 0.45) + 0.06, ez - 0.5 + z), scale=(1, 0.7, 1))
    # the hat: a starry cone bending back, brim, a cyan neon band, a star at the tip
    hz = z0 + h * 0.86
    hat = MB()
    cone_bm = lathe([(0.36, 0), (0.3, 0.2), (0.2, 0.5), (0.1, 0.8), (0.0, 1.05)], 28)
    bend(cone_bm, -0.22)
    mb.add(cone_bm, RB, loc=(0, 0.02, hz))
    mb.add(cyl(0.62, 0.04, 40, bevel=0.015), RB, loc=(0, 0.02, hz - 0.02), scale=(1, 1, 1))
    mb.add(torus(0.355, 0.03, 40, 8), neon('Cyan', 'cyan'), loc=(0, 0.02, hz + 0.05))
    for k, (a, zz) in enumerate(((0.3, 0.28), (2.2, 0.42), (4.0, 0.3), (5.2, 0.62), (1.2, 0.7))):
        rr = 0.36 - 0.26 * zz
        mb.add(slab(star_pts(5, 0.06, 0.025), 0.02), GOLD, loc=(rr * math.cos(a), 0.02 + rr * math.sin(a) + 0.22 * zz * zz, hz + zz), rot=(0, 0, a + R(90)))
    mb.add(slab(star_pts(5, 0.1, 0.045), 0.04, bevel=0.01), neon('Gold', 'gold', 1.4), loc=(0, 0.02 + 0.22 * 1.05 ** 2 + 0.03, hz + 1.08))
    face(rig, None, hf, ez, edx, er, dark=dark, pop=0.18, brow_mat=BEARD, brow_th=0.3, brow_len=0.95, brow_dz=1.4, brow_tilt=10,
         mouth_z=ez - 0.25, mouth_w=0.7, mouth_h=0.5, mouth_d=0.45, mouth_in=0.05, blush_dx=1.8, blush_dz=-0.7)
    body = make_body(rig, mb)

    def staff_hand(rig_, side, sx, sh, hx):
        w = MB().add(sphere(0.13, 18, 9), SK)
        if side == 'R':
            up = sh.matrix_basis.to_quaternion().inverted().to_matrix().to_4x4()
            w.add(cyl(0.035, 1.68, 12, z0=-0.3, bevel=0.012), M('Wizard_Staff', '#8a5a34', rough=0.6), M=up)
            w.add(torus(0.05, 0.02, 16, 6), GOLD, M=up @ Matrix.Translation((0, 0, 1.18)))
            w.add(gem(0.1, 0.06, 0.16, 6), neon('Cyan', 'cyan'), M=up @ Matrix.Translation((0, 0, 1.4)) @ Matrix.Rotation(R(180), 4, 'X'))
            w.add(gem(0.1, 0.06, 0.12, 6), neon('Cyan', 'cyan'), M=up @ Matrix.Translation((0, 0, 1.38)))
        return w.obj(f'Wizard_Hand_{side}', sh, (hx, 0, 0))
    arms(rig, body, prof_r(prof, 0.45 * h) * 0.86, z0 + 0.45 * h, length=0.42, r_arm=0.1, r_hand=0.13, tilt=50,
         arm_mat=RB, hand_mat=SK, hand=staff_hand)
    ef = eye_front_y(hf, edx, ez, er, 0.18)
    attach_set(rig, body, (0, 0.02, hz + 0.06), 0.36, ef, ez, edx, prof_r(prof, 0.55 * h) * 0.95, z0 + 0.55 * h)
    return done(rig, 'wizard', walk=1.2, hop=0.03)


# ---------------------------------------------------------------- 9 Upbot, a number-go-up robot with a chart face
def upbot():
    rig, s = start('upbot')
    shell, dark = '#dfe6f5', '#1a1630'
    SH = M('Upbot_Shell', shell, rough=0.28, metal=0.35); SCR = M('Upbot_Screen', '#0d0b1e', rough=0.15)
    GREY = M('Upbot_Grey', '#7d87a3', rough=0.35, metal=0.3)
    LIME = neon('Lime', 'lime2', 2.0)
    z0 = 0.45
    W, D, H = 1.1, 0.82, 1.0
    mb = MB().add(box(W, D, H, bevel=0.2, segs=4, z0=z0), SH)
    fy = -D / 2
    sz = z0 + 0.58
    mb.add(slab([(x * 0.86, z * 0.56) for x, z in circle_pts(0.5, 28, 1.0, 1.0)], 0.04, bevel=0.015), SCR, loc=(0, fy - 0.005, sz))
    # the chart: an up-and-to-the-right line with an arrow head (it is the Mouth, so it bounces as he talks)
    face(rig, None, lambda x, z: fy - 0.02, sz + 0.1, 0.17, 0.12, dark=dark, sc=(1.0, 0.3, 1.2), pop=0.5, eye_mat=LIME,
         pupil=0.0, brow=True, brow_mat=LIME, brow_dz=1.7, brow_th=0.25, mouth=None, blush=False, look=0.5)
    mb.add(cyl(0.05, 0.3, 12, bevel=0.01), GREY, loc=(0, 0, z0 + H - 0.02))
    mb.add(sphere(0.08, 16, 8), neon('Magenta', 'magenta', 2.0), loc=(0, 0, z0 + H + 0.32))
    for sx in (-1, 1):
        mb.add(cyl(0.12, 0.08, 20, bevel=0.02), GREY, loc=(sx * (W / 2 + 0.02), 0, z0 + 0.62), rot=(0, R(90), 0))
        mb.add(torus(0.1, 0.02, 20, 6), neon('Cyan', 'cyan'), loc=(sx * (W / 2 + 0.07), 0, z0 + 0.62), rot=(0, R(90), 0))
    # chest bars: gold, lime, cyan, rising
    for k, (c, hh) in enumerate((('Gold', 0.08), ('Lime', 0.13), ('Cyan', 0.18))):
        mb.add(box(0.08, 0.03, hh, bevel=0.01, z0=z0 + 0.12), neon(c, {'Gold': 'gold', 'Lime': 'lime2', 'Cyan': 'cyan'}[c]),
               loc=(-0.12 + 0.12 * k, fy - 0.01, 0))
    # the hover base and its thruster
    mb.add(cyl(0.32, 0.12, 32, r2=0.4, z0=z0 - 0.1, bevel=0.03), GREY)
    mb.add(torus(0.36, 0.025, 32, 6), LIME, loc=(0, 0, z0 - 0.06))
    body = make_body(rig, mb)
    pts = [(-0.26, -0.12), (-0.12, -0.02), (-0.02, -0.08), (0.12, 0.06), (0.24, 0.12)]
    ch = MB()
    ch.add(tube([(x, 0, z) for x, z in pts], 0.022, 8), LIME)
    ch.add(slab([(0.2, 0.17), (0.31, 0.15), (0.24, 0.06)], 0.02), LIME)
    mo = ch.obj('Upbot_Mouth', body, (0, fy - 0.04, sz - 0.2))
    rig.add('Mouth', mo)
    flame(rig, body, z0 - 0.12, scale=0.24)
    arms(rig, body, W / 2 - 0.05, z0 + 0.45, length=0.42, r_arm=0.07, r_hand=0.16, tilt=45, arm_mat=GREY,
         hand_mat=M('Upbot_Mitt', '#3a3f5a', rough=0.4))
    attach_set(rig, body, (0, 0, z0 + H), 0.42, fy - 0.07, sz + 0.1, 0.17, D / 2 + 0.02, z0 + 0.55, back_r=0.5)
    return done(rig, 'upbot', flame=True, walk=1.0, hop=0.02, fi=0.8)


# ---------------------------------------------------------------- 10 Rug Raccoon, reformed, teaches scam safety
def raccoon():
    rig, s = start('raccoon')
    fur, white, mask, dark = '#9a97ad', '#f4f2ff', '#2b2838', '#1d1a28'
    FU = M('Raccoon_Fur', fur, rough=0.5); WH = M('Raccoon_White', white, rough=0.5); MK = M('Raccoon_Mask', mask, rough=0.4)
    z0, h, r = 0.14, 1.4, 0.58
    prof = hull(h, r, tip=0.95, tipv=0.88, belly=0.66, waist=0.4, shoulder=0.7)
    hf = lathe_surf(prof, z0)
    ez, edx, er = z0 + 0.92, 0.22, 0.18
    mz = z0 + 0.62
    mb = MB().add(hull_part(prof, 40, z0=z0), FU)
    # the bandit mask (now the mask of a reformed one), the white muzzle, the nose
    mb.add(sphere(1, 32, 16), MK, loc=(0, hf(0, ez) + 0.2, ez + 0.0), scale=(0.52, 0.26, 0.17))
    mb.add(sphere(1, 28, 14), WH, loc=(0, hf(0, mz) + 0.13, mz), scale=(0.3, 0.2, 0.2))
    mb.add(sphere(1, 16, 8), MK, loc=(0, hf(0, mz + 0.09) - 0.08, mz + 0.09), scale=(0.07, 0.05, 0.045))
    for sx in (-1, 1):
        E = Matrix.Translation((sx * 0.3, 0.02, z0 + h * 0.84)) @ Matrix.Rotation(R(sx * -18), 4, 'Y')
        mb.add(slab([(x * 1.0, z) for x, z in [(-0.14, 0), (0.14, 0), (0.1, 0.18), (0.0, 0.24), (-0.1, 0.18)]], 0.09, bevel=0.035, smooth=True), FU, M=E)
        mb.add(slab([(-0.07, 0.04), (0.07, 0.04), (0.0, 0.16)], 0.03, bevel=0.01, smooth=True), MK, M=E @ Matrix.Translation((0, -0.045, 0)))
        mb.add(sphere(1, 14, 7), WH, loc=(sx * 0.17, hf(sx * 0.17, ez + 0.22) + 0.02, ez + 0.24), scale=(0.08, 0.03, 0.035))
    # the badge: a gold shield with a lime tick
    bz = z0 + 0.4
    bx = -0.2
    shield = [(-0.11, 0.1), (0.11, 0.1), (0.11, 0.0), (0.0, -0.13), (-0.11, 0.0)]
    mb.add(slab(shield, 0.03, bevel=0.01), M('Raccoon_Gold', 'gold', rough=0.28, metal=0.35), loc=(bx, hf(bx, bz) - 0.01, bz), rot=(R(-8), 0, R(-15)))
    mb.add(tube([(-0.05, 0, 0.0), (-0.01, 0, -0.04), (0.06, 0, 0.05)], 0.016, 8), neon('Lime', 'lime2', 1.8), loc=(bx, hf(bx, bz) - 0.03, bz), rot=(R(-8), 0, R(-15)))
    face(rig, None, lambda x, z: hf(x, z) - (0.06 if abs(z - ez) < 0.16 else 0), ez, edx, er, dark=dark, pop=0.25,
         brow_mat=WH, brow_tilt=-6, mouth_z=mz - 0.08, mouth_w=0.75, mouth_h=0.55, mouth_d=0.45, mouth_in=-0.3, blush_dx=1.9, blush_dz=-1.05)
    body = make_body(rig, mb)
    # the ringed tail
    tb = MB()
    pts = [Vector((0.25 * math.sin(R(10 + 110 * t)), 0.1 + 0.32 * t, 0.05 + 0.75 * t ** 1.4)) for t in [k / 14 for k in range(15)]]
    for k in range(7):
        seg = pts[2 * k:2 * k + 3]
        tb.add(tube(seg, [0.13 - 0.01 * k] * len(seg), 12, caps='round'), FU if k % 2 == 0 else MK)
    tail = tb.obj('Raccoon_Tail', body, (0, prof_r(prof, 0.2) * 0.85, z0 + 0.2))
    rig.add('Tail', tail)
    rig.hooks.append(wag('Tail', (0, 1, 0), 10, 1, {'Walk': 1.5, 'Cheer': 2.0}))
    arms(rig, body, prof_r(prof, 0.4 * h) * 0.86, z0 + 0.4 * h, length=0.4, r_arm=0.085, r_hand=0.13, tilt=42,
         arm_mat=FU, hand_mat=MK)
    feet(rig, body, 0.22, 0.14, foot=(0.13, 0.18, 0.08), mat=MK, toe=0.05)
    ef = eye_front_y(lambda x, z: hf(x, z) - 0.06, edx, ez, er, 0.25)
    attach_set(rig, body, (0, 0, head_at(prof, z0, 0.32)), 0.32, ef, ez, edx, prof_r(prof, 0.55 * h) * 0.95, z0 + 0.55 * h)
    return done(rig, 'raccoon', walk=0.85, hop=0.06)


# ---------------------------------------------------------------- 11 Sir Whalesworth, a gentleman whale
def whale():
    rig, s = start('whale')
    blue, belly, dark = '#3d7ae0', '#d4e8ff', '#17306a'
    BL = M('Whale_Skin', blue, rough=0.3); BE = M('Whale_Belly', belly, rough=0.35)
    BLACK = M('Whale_Hat', '#1a1530', rough=0.35); GOLD = M('Whale_Gold', 'gold', rough=0.25, metal=0.4)
    z0, h, r = 0.08, 1.62, 0.86
    prof = hull(h, r, tip=1.0, tipv=0.95, belly=0.75, waist=0.42, shoulder=0.78)
    hf = lathe_surf(prof, z0)
    ez, edx, er = z0 + 1.08, 0.3, 0.2
    mz = z0 + 0.74
    mb = MB().add(hull_part(prof, 44, z0=z0), BL)
    mb.add(sphere(1, 32, 16), BE, loc=(0, hf(0, z0 + 0.42) + 0.3, z0 + 0.42), scale=(0.62, 0.36, 0.42))
    for k in range(3):
        zz = z0 + 0.3 + 0.12 * k
        mb.add(box(0.5 - 0.06 * abs(k - 1), 0.02, 0.022, bevel=0.009), M('Whale_Groove', '#a9c6ef'), loc=(0, hf(0, zz) - 0.035, zz), rot=(R(-20 + 10 * k), 0, 0))
    # the tail flukes curling up behind
    pts = [Vector((0, prof_r(prof, 0.15) * 0.8 + 0.4 * t, z0 + 0.1 + 0.55 * t * t)) for t in [k / 8 for k in range(9)]]
    mb.add(tube(pts, [0.2 - 0.016 * k for k in range(9)], 14), BL)
    tip = pts[-1]
    for sx in (-1, 1):
        mb.add(sphere(1, 18, 9), BL, loc=(tip.x + sx * 0.2, tip.y + 0.02, tip.z + 0.06), rot=(R(-30), R(sx * 20), 0), scale=(0.24, 0.07, 0.12))
    # the top hat with its magenta band, the monocle and its chain, the bow tie, the moustache
    hz = head_at(prof, z0, 0.42)
    mb.add(cyl(0.48, 0.035, 36, bevel=0.012), BLACK, loc=(0, 0.04, hz - 0.01))
    mb.add(cyl(0.3, 0.52, 32, r2=0.33, bevel=0.03), BLACK, loc=(0, 0.04, hz))
    mb.add(cyl(0.305, 0.08, 32, bevel=0.01), neon('Magenta', 'magenta'), loc=(0, 0.04, hz + 0.04))
    mx = edx
    my = hf(mx, ez) - 0.06 - 0.15
    mb.add(torus(0.17, 0.022, 32, 8), GOLD, loc=(mx, my, ez), rot=(R(90), 0, 0))
    mb.add(cyl(0.16, 0.01, 28), M('Glass_Monocle', '#cfeaff', rough=0.05, alpha=0.35), loc=(mx, my + 0.005, ez), rot=(R(90), 0, 0))
    chain = [Vector((mx + 0.12, my + 0.02, ez - 0.12)), Vector((mx + 0.22, my + 0.12, ez - 0.32)), Vector((mx + 0.28, hf(0.5, ez - 0.55) + 0.02, ez - 0.55))]
    mb.add(tube(chain, 0.01, 6), GOLD)
    tz = mz - 0.24
    for sx in (-1, 1):
        mb.add(sphere(1, 16, 8), M('Whale_Bow', 'magenta', rough=0.4), loc=(sx * 0.11, hf(0, tz) - 0.06, tz), rot=(0, R(sx * 15), 0), scale=(0.1, 0.05, 0.07))
        pts = [Vector((sx * (0.02 + 0.2 * t), hf(0, mz + 0.12) - 0.08 - 0.02 * t, mz + 0.1 + 0.1 * t * t - 0.04 * t)) for t in [k / 6 for k in range(7)]]
        mb.add(tube(pts, [0.035, 0.04, 0.04, 0.035, 0.03, 0.022, 0.015], 8), M('Whale_Stache', '#f4f0ff', rough=0.6))
    mb.add(sphere(0.045, 12, 6), M('Whale_Bow', 'magenta'), loc=(0, hf(0, tz) - 0.07, tz))
    face(rig, None, hf, ez, edx, er, dark=dark, pop=0.18, brow_tilt=12, mouth_z=mz - 0.02, mouth_w=1.0, mouth_h=0.5,
         mouth_d=0.45, mouth_in=0.05, blush_dx=1.75, blush_dz=-0.85)
    body = make_body(rig, mb)

    def flipper(rig_, side, sx, sh, hx):
        return MB().add(sphere(1, 18, 9), BL, rot=(0, R(sx * 20), 0), scale=(0.24, 0.07, 0.13)).obj(f'Whale_Hand_{side}', sh, (hx, 0, 0))
    arms(rig, body, prof_r(prof, 0.4 * h) * 0.9, z0 + 0.4 * h, length=0.32, r_arm=0.1, r_hand=0.16, tilt=40,
         arm_mat=BL, hand_mat=BL, hand=flipper)
    ef = eye_front_y(hf, edx, ez, er, 0.18)
    attach_set(rig, body, (0, 0.04, hz + 0.52), 0.33, ef, ez, edx, prof_r(prof, 0.55 * h) * 0.95, z0 + 0.55 * h)
    return done(rig, 'whale', walk=1.2, hop=0.06, sway=1.6)


# ---------------------------------------------------------------- 12 Hammy, a HODL hamster on a wheel
def hammy():
    rig, s = start('hammy')
    fur, cream, dark = '#f0b45a', '#fff1d6', '#6a3a10'
    FU = M('Hammy_Fur', fur, rough=0.45); CR = M('Hammy_Cream', cream, rough=0.5); PINK = M('Hammy_Pink', '#ff9ab8', rough=0.45)
    z0, h, r = 0.14, 0.92, 0.46
    prof = hull(h, r, tip=1.0, tipv=0.95, belly=0.72, waist=0.42, shoulder=0.78)
    hf = lathe_surf(prof, z0)
    ez, edx, er = z0 + 0.56, 0.17, 0.15
    mz = z0 + 0.36
    mb = MB().add(hull_part(prof, 36, z0=z0), FU)
    mb.add(sphere(1, 24, 12), CR, loc=(0, hf(0, z0 + 0.22) + 0.16, z0 + 0.22), scale=(0.32, 0.22, 0.2))
    for sx in (-1, 1):
        # the cheek pouches, full of seeds
        mb.add(sphere(1, 20, 10), CR, loc=(sx * 0.2, hf(sx * 0.2, mz) + 0.08, mz), scale=(0.15, 0.12, 0.13))
        mb.add(sphere(1, 14, 7), FU, loc=(sx * 0.27, 0.02, z0 + h * 0.86), scale=(0.1, 0.05, 0.1))
        mb.add(sphere(1, 12, 6), PINK, loc=(sx * 0.275, -0.025, z0 + h * 0.86), scale=(0.06, 0.02, 0.06))
    mb.add(sphere(1, 12, 6), PINK, loc=(0, hf(0, mz + 0.06) - 0.05, mz + 0.06), scale=(0.05, 0.035, 0.035))
    face(rig, None, lambda x, z: hf(x, z) - 0.03, ez, edx, er, dark=dark, pop=0.25, mouth_z=mz - 0.04, mouth_w=0.6, mouth_h=0.5,
         mouth_d=0.45, mouth_in=-0.2, tongue=False, blush_dx=1.6, blush_dz=-1.0)
    body = make_body(rig, mb)
    teeth = MB().add(box(0.035, 0.02, 0.05, bevel=0.008), M('Hammy_Teeth', '#ffffff', rough=0.2), loc=(-0.02, 0, -0.03))
    teeth.add(box(0.035, 0.02, 0.05, bevel=0.008), M('Hammy_Teeth', '#ffffff'), loc=(0.02, 0, -0.03))
    t = teeth.obj('Hammy_Teeth', rig.n['Mouth'], (0, -0.6, -0.05), scale=(1 / rig.n['Mouth'].scale[0], 1 / rig.n['Mouth'].scale[1], 1 / rig.n['Mouth'].scale[2]))
    arms(rig, body, prof_r(prof, 0.36) * 0.86, z0 + 0.36, length=0.24, r_arm=0.06, r_hand=0.1, tilt=40, arm_mat=FU, hand_mat=PINK)
    feet(rig, body, 0.16, 0.12, foot=(0.09, 0.12, 0.06), mat=PINK, toe=0.05)
    # the wheel (Hammy_Wheel, it spins) and its stand
    WR, wz = 0.84, 0.92
    wb = MB()
    for y, m in ((-0.34, neon('Lime', 'lime2', 1.8)), (0.34, M('Hammy_Rim', '#6a48c4', rough=0.3, metal=0.4))):
        wb.add(torus(WR, 0.045, 64, 8), m, loc=(0, y, 0), rot=(R(90), 0, 0))
    for k in range(16):
        a = 2 * math.pi * k / 16
        wb.add(cyl(0.022, 0.68, 8, z0=-0.34), M('Hammy_Rung', '#d9e0ec', rough=0.3, metal=0.3), loc=(WR * math.cos(a), 0, WR * math.sin(a)), rot=(R(90), 0, 0))
    for k in range(4):
        a = 2 * math.pi * k / 4 + R(45)
        wb.add(cyl(0.02, WR, 8), M('Hammy_Rim', '#6a48c4'), loc=(0, 0.34, 0), rot=(0, R(90) - a, 0))
    wb.add(cyl(0.08, 0.1, 16, bevel=0.02), neon('Magenta', 'magenta'), loc=(0, 0.3, 0), rot=(R(90), 0, 0))
    wheel = wb.obj('Hammy_Wheel', rig.root, (0, 0, wz))
    rig.add('Wheel', wheel)
    stand = MB()
    for sx in (-1, 1):
        stand.add(tube([(sx * 0.45, 0.5, 0.0), (0, 0.42, wz)], 0.04, 10), M('Hammy_Stand', '#3a2f5c', rough=0.4))
    stand.add(box(1.1, 0.24, 0.05, bevel=0.02, z0=0.0), M('Hammy_Stand', '#3a2f5c'), loc=(0, 0.5, 0))
    stand.obj('Hammy_Stand', rig.root)

    def spin(rig_, p, g):
        u = p.get('_u', 0.0)
        k = {'Walk': 2, 'Cheer': 2, 'Idle': 1}.get(p.get('_clip'), 0)
        l, q, s_ = rig_.base['Wheel']
        rig_.n['Wheel'].rotation_quaternion = Quaternion((0, 1, 0), 2 * math.pi * k * u) @ q
    rig.hooks.append(spin)
    ef = eye_front_y(lambda x, z: hf(x, z) - 0.03, edx, ez, er, 0.25)
    attach_set(rig, body, (0, 0, head_at(prof, z0, 0.24)), 0.24, ef, ez, edx, prof_r(prof, 0.5) * 0.95, z0 + 0.5)
    return done(rig, 'hammy', walk=0.6, hop=0.05, hand_scale=0.75)


# ---------------------------------------------------------------- 13 Gigabrain, the white-paper scholar
def gigabrain():
    rig, s = start('gigabrain')
    pink, dark = '#ff9cd0', '#7a2a5a'
    BR = M('Gigabrain_Brain', pink, rough=0.35, emit=pink, emit_str=0.35)
    GOLD = M('Gigabrain_Gold', 'gold', rough=0.25, metal=0.4)
    z0, h, r = 0.42, 1.12, 0.66
    prof = hull(h, r, tip=1.0, tipv=1.0, belly=0.85, waist=0.5, shoulder=0.85)
    bm = hull_part(prof, 64, z0=z0)
    zc = z0 + h * 0.55

    def folds(v):
        d = Vector((v.x, v.y, v.z - zc))
        if v.z < z0 + 0.42 * h and v.y < 0:
            return v                                     # the face stays smooth
        n = d.normalized()
        a = math.atan2(n.y, n.x); b = math.acos(max(-1, min(1, n.z)))
        f = 0.035 * math.sin(7 * a + 3 * math.sin(4 * b)) * math.sin(6 * b + 2 * math.cos(3 * a)) + 0.02 * math.sin(11 * b + 5 * a)
        groove = -0.06 * math.exp(-(v.x / 0.04) ** 2) if v.z > z0 + 0.55 * h else 0.0
        w = smoothstep(z0 + 0.38 * h, z0 + 0.55 * h, v.z) if v.y < 0 else 1.0
        return v + n * (f + groove) * w
    warp(bm, folds)
    mb = MB().add(bm, BR)
    hf = lathe_surf(prof, z0)
    ez, edx, er = z0 + 0.36, 0.22, 0.19
    face(rig, None, hf, ez, edx, er, dark=dark, pop=0.2, brow_dz=1.45, mouth_z=ez - 0.26, mouth_w=0.75, mouth_h=0.55,
         mouth_d=0.45, mouth_in=0.0, blush_dx=1.65, blush_dz=-0.7)
    # round scholar's spectacles, a hover ring and an orbiting halo of thought
    for sx in (-1, 1):
        y = eye_front_y(hf, edx, ez, er, 0.2) - 0.03
        mb.add(torus(0.205, 0.016, 32, 6), GOLD, loc=(sx * edx, y, ez), rot=(R(90), 0, 0))
    mb.add(tube([(-0.05, eye_front_y(hf, edx, ez, er, 0.2) - 0.03, ez + 0.03), (0.0, eye_front_y(hf, edx, ez, er, 0.2) - 0.05, ez + 0.06), (0.05, eye_front_y(hf, edx, ez, er, 0.2) - 0.03, ez + 0.03)], 0.014, 6), GOLD)
    mb.add(torus(0.95, 0.018, 64, 6), neon('Cyan', 'cyan'), loc=(0, 0, zc), rot=(R(14), R(-10), 0))
    for k in range(3):
        a = 2 * math.pi * k / 3 + 0.4
        mb.add(sphere(0.04, 10, 5), neon('Lime', 'lime2'), loc=(0.95 * math.cos(a), 0.95 * math.sin(a) * math.cos(R(14)), zc + 0.95 * math.sin(a) * math.sin(R(14))))
    body = make_body(rig, mb)
    pad = MB().add(cyl(0.42, 0.02, 40), neon('Magenta', 'magenta', 1.2), loc=(0, 0, 0.0))
    pad.add(torus(0.42, 0.02, 40, 6), neon('Cyan', 'cyan'), loc=(0, 0, 0.01))
    pad.obj('Gigabrain_Pad', rig.root)

    def book_hand(rig_, side, sx, sh, hx):
        w = MB().add(sphere(0.13, 18, 9), BR)
        if side == 'L':
            up = sh.matrix_basis.to_quaternion().inverted().to_matrix().to_4x4()
            w.add(box(0.26, 0.04, 0.32, bevel=0.01), M('Gigabrain_Book', '#5a3fd0', rough=0.5), M=up @ Matrix.Translation((sx * 0.1, -0.1, 0.05)) @ Matrix.Rotation(R(-30), 4, 'X'))
            w.add(box(0.22, 0.03, 0.28, bevel=0.005), M('Gigabrain_Pages', '#fff8e6', rough=0.7), M=up @ Matrix.Translation((sx * 0.1, -0.13, 0.05)) @ Matrix.Rotation(R(-30), 4, 'X'))
        return w.obj(f'Gigabrain_Hand_{side}', sh, (hx, 0, 0))
    arms(rig, body, prof_r(prof, 0.24 * h) * 0.86, z0 + 0.24 * h, length=0.32, r_arm=0.07, r_hand=0.13, tilt=45,
         arm_mat=BR, hand_mat=BR, hand=book_hand)
    ef = eye_front_y(hf, edx, ez, er, 0.2)
    attach_set(rig, body, (0, 0, head_at(prof, z0, 0.42)), 0.42, ef - 0.03, ez, edx, prof_r(prof, 0.5 * h) * 0.95, z0 + 0.5 * h)
    return done(rig, 'gigabrain', walk=1.4, hop=0.06, sway=1.2)


# ---------------------------------------------------------------- 14 Feels, a sad-happy blob, emotional support
def feels():
    rig, s = start('feels')
    blue, dark = '#8fd3ff', '#2a5a8a'
    BL = M('Feels_Skin', blue, rough=0.14)
    z0, h, r = 0.1, 1.4, 0.58
    prof = hull(h, r, tip=0.3, tipv=0.62, belly=0.82, waist=0.3, shoulder=0.48)
    hf = lathe_surf(prof, z0)
    bm = hull_part(prof, 40, z0=z0)
    # the tip of the drop curls over a little
    warp(bm, lambda v: v + Vector((0.18 * smoothstep(z0 + 0.7 * h, z0 + h, v.z) ** 2, 0.0, 0.0)))
    mb = MB().add(bm, BL)
    ez, edx, er = z0 + 0.5, 0.2, 0.2
    face(rig, None, hf, ez, edx, er, dark=dark, pop=0.28, sc=(1.0, 0.72, 1.18), shine=1.5, brow_tilt=-18, brow_dz=1.4,
         mouth_z=ez - 0.25, mouth_w=0.6, mouth_h=0.45, mouth_d=0.4, mouth_in=0.05, blush_dx=1.7, blush_dz=-0.75)
    # a tear on one cheek, catching the light
    tz = ez - 0.22
    tx = -edx - 0.04
    mb.add(sphere(1, 16, 8), M('Feels_Tear', '#e8fbff', rough=0.04, emit='#cff6ff', emit_str=0.4), loc=(tx, hf(tx, tz) - 0.02, tz), scale=(0.045, 0.03, 0.065))
    body = make_body(rig, mb)

    def heart_hand(rig_, side, sx, sh, hx):
        w = MB().add(sphere(0.11, 16, 8), BL)
        if side == 'R':
            up = sh.matrix_basis.to_quaternion().inverted().to_matrix().to_4x4()
            w.add(slab(heart_pts(0.36), 0.08, bevel=0.025, smooth=True), neon('Magenta', 'magenta', 1.6), M=up @ Matrix.Translation((-0.05, -0.12, 0.12)))
        return w.obj(f'Feels_Hand_{side}', sh, (hx, 0, 0))
    arms(rig, body, prof_r(prof, 0.3 * h) * 0.86, z0 + 0.3 * h, length=0.26, r_arm=0.06, r_hand=0.11, tilt=40,
         arm_mat=BL, hand_mat=BL, hand=heart_hand)
    feet(rig, body, 0.17, 0.1, foot=(0.1, 0.13, 0.06), mat=M('Feels_Feet', '#6cc0f5', rough=0.2), toe=0.04)
    ef = eye_front_y(hf, edx, ez, er, 0.28)
    attach_set(rig, body, (0.06, 0, head_at(prof, z0, 0.26)), 0.26, ef, ez, edx, prof_r(prof, 0.45 * h) * 0.95, z0 + 0.45 * h)
    expr = dict(EXPR)
    expr['neutral'] = dict(brow=4)
    expr['happy'] = dict(EXPR['happy'], brow=20)
    return done(rig, 'feels', walk=0.8, hop=0.08, expr=expr, hand_scale=0.75)


# ---------------------------------------------------------------- 15 Chad Block, a square-jawed coach
def chad():
    rig, s = start('chad')
    skin, dark = '#ffbe7a', '#3b2a1e'
    SK = M('Chad_Skin', skin, rough=0.4); HAIR = M('Chad_Hair', dark, rough=0.5)
    TOP = M('Chad_Top', 'lime2', rough=0.5)
    z0, W, D, H = 0.3, 1.2, 0.92, 1.72
    bm = box(1.0, D, H, bevel=0.24, segs=4, z0=z0)
    warp(bm, lambda v: Vector((v.x * (W * (0.82 + 0.18 * (v.z - z0) / H)), v.y, v.z)))
    mb = MB().add(bm, SK)
    fy = -D / 2
    front = lambda x, z: fy
    ez, edx, er = z0 + 1.2, 0.24, 0.18
    # the jaw, the flat-top, the headband, the tank top, the whistle
    mb.add(box(0.92, 0.3, 0.4, bevel=0.12, segs=3), SK, loc=(0, fy + 0.1, z0 + 0.82))
    mb.add(box(W * 1.0, D * 1.02, 0.22, bevel=0.08, segs=3), HAIR, loc=(0, 0.02, z0 + H - 0.04))
    mb.add(box(W * 1.01, D * 1.04, 0.09, bevel=0.03, segs=2), neon('Cyan', 'cyan'), loc=(0, 0, z0 + H - 0.2))
    tb = box(1.0, D * 1.04, 0.55, bevel=0.2, segs=3, z0=z0 - 0.02)
    warp(tb, lambda v: Vector((v.x * (W * (0.83 + 0.18 * (v.z - z0) / H)) * 1.02, v.y, v.z)))
    mb.add(tb, TOP)
    mb.add(box(0.9, 0.02, 0.06, bevel=0.01), M('Chad_Stripe', '#1f1238'), loc=(0, fy - 0.03, z0 + 0.3))
    cz = z0 + 0.6
    mb.add(torus(0.36, 0.014, 32, 6), M('Chad_Cord', 'magenta', rough=0.5), loc=(0, fy + 0.25, cz + 0.08), rot=(R(-62), 0, 0), scale=(1, 1, 1))
    mb.add(cyl(0.05, 0.13, 16, bevel=0.015), M('Chad_Gold', 'gold', rough=0.25, metal=0.4), loc=(0, fy - 0.08, cz - 0.08), rot=(R(90), 0, 0))
    face(rig, None, front, ez, edx, er, dark=dark, pop=0.4, brow_th=0.3, brow_len=1.0, brow_tilt=-10, brow_mat=HAIR,
         mouth_z=z0 + 0.88, mouth_w=1.25, mouth_h=0.5, mouth_d=0.4, mouth_in=-0.3, blush_dx=1.8, blush_dz=-1.1)
    body = make_body(rig, mb)
    teeth = MB().add(box(0.85, 0.12, 0.18, bevel=0.03), M('Chad_Teeth', '#ffffff', rough=0.25), loc=(0, -0.45, -0.14))
    teeth.obj('Chad_Teeth', rig.n['Mouth'])
    arms(rig, body, W * 0.47, z0 + 1.0, length=0.55, r_arm=0.14, r_hand=0.22, tilt=55, arm_mat=SK, hand_mat=SK)
    shoe = M('Chad_Shoe', '#ffffff', rough=0.35)
    feet(rig, body, 0.28, 0.3, foot=(0.16, 0.24, 0.09), mat=shoe, toe=0.07, leg=0.12, leg_mat=SK,
         extra=lambda mb_, sx: mb_.add(torus(0.13, 0.025, 20, 6), neon('Magenta', 'magenta'), loc=(0, -0.07, -0.18)))
    attach_set(rig, body, (0, 0.02, z0 + H + 0.06), 0.5, fy - 0.08, ez, edx, D / 2 + 0.02, z0 + 1.0, back_r=0.6)
    return done(rig, 'chad', walk=1.0, hop=0.04, hand_scale=1.3)


# ---------------------------------------------------------------- 16 Moon Kid, a tiny astronaut
def moonkid():
    rig, s = start('moonkid')
    suit, face_c, dark = '#f2f4ff', '#ffd9c2', '#4a2a2a'
    SU = M('Moonkid_Suit', suit, rough=0.35); FC = M('Moonkid_Face', face_c, rough=0.45)
    z0, h, r = 0.16, 1.02, 0.47
    prof = hull(h, r, tip=1.0, tipv=0.96, belly=0.68, waist=0.4, shoulder=0.78)
    hf = lathe_surf(prof, z0)
    ez, edx, er = z0 + 0.62, 0.15, 0.14
    mb = MB().add(hull_part(prof, 40, z0=z0), SU)
    # the face in the helmet's round opening, its gold rim
    fz = ez - 0.05
    fyy = hf(0, fz)
    mb.add(sphere(1, 32, 16), FC, loc=(0, fyy + 0.12, fz), scale=(0.34, 0.16, 0.3))
    mb.add(torus(0.34, 0.045, 40, 10), M('Moonkid_Rim', 'gold', rough=0.25, metal=0.35), loc=(0, fyy + 0.07, fz), rot=(R(90), 0, 0), scale=(1, 0.9, 1))
    # antenna, backpack with lights, chest panel, a gold crescent on the side
    mb.add(cyl(0.02, 0.24, 8), M('Moonkid_Grey', '#8d98ad', rough=0.4, metal=0.3), loc=(0.16, 0.05, z0 + h - 0.1))
    mb.add(sphere(0.06, 14, 7), neon('Lime', 'lime2', 2.0), loc=(0.16, 0.05, z0 + h + 0.16))
    mb.add(box(0.5, 0.26, 0.5, bevel=0.08, segs=3), M('Moonkid_Pack', 'lime2', rough=0.4), loc=(0, prof_r(prof, 0.4) + 0.06, z0 + 0.42))
    for sx in (-1, 1):
        mb.add(cyl(0.04, 0.03, 12), neon('Cyan', 'cyan'), loc=(sx * 0.12, prof_r(prof, 0.4) + 0.2, z0 + 0.52), rot=(R(-90), 0, 0))
    pz = z0 + 0.22
    mb.add(box(0.26, 0.05, 0.13, bevel=0.03), M('Moonkid_Panel', '#8d98ad', rough=0.4, metal=0.4), loc=(0, hf(0, pz) - 0.0, pz))
    for k, c in enumerate(('Magenta', 'Cyan', 'Gold')):
        mb.add(sphere(0.022, 10, 5), neon(c, {'Magenta': 'magenta', 'Cyan': 'cyan', 'Gold': 'gold'}[c]), loc=(-0.07 + 0.07 * k, hf(0, pz) - 0.03, pz))
    moon = [(0.09 * math.cos(a), 0.09 * math.sin(a)) for a in [R(60 + 240 * k / 16) for k in range(17)]]
    moon += [(0.06 * math.cos(a) + 0.03, 0.06 * math.sin(a)) for a in [R(300 - 240 * k / 16) for k in range(17)]]
    mb.add(slab(moon, 0.02), neon('Gold', 'gold', 1.2), loc=(-prof_r(prof, 0.75) - 0.005, 0.0, z0 + 0.75), rot=(0, 0, R(90)))
    face(rig, None, lambda x, z: fyy + 0.12 - 0.16 * math.sqrt(max(0, 1 - (x / 0.34) ** 2 - ((z - fz) / 0.3) ** 2)), ez, edx, er, dark=dark,
         pop=0.3, mouth_z=fz - 0.13, mouth_w=0.7, mouth_h=0.55, mouth_d=0.45, mouth_in=-0.1, blush_dx=1.75, blush_dz=-0.8)
    body = make_body(rig, mb)
    arms(rig, body, prof_r(prof, 0.3) * 0.86, z0 + 0.3, length=0.26, r_arm=0.07, r_hand=0.11, tilt=40, arm_mat=SU,
         hand_mat=M('Moonkid_Glove', '#8d98ad', rough=0.4))
    feet(rig, body, 0.15, 0.17, foot=(0.11, 0.14, 0.08), mat=M('Moonkid_Boot', '#8d98ad', rough=0.4), toe=0.03, leg=0.075, leg_mat=SU)
    ef = eye_front_y(lambda x, z: fyy - 0.04, edx, ez, er, 0.3)
    attach_set(rig, body, (0, 0, head_at(prof, z0, 0.26)), 0.26, fyy - 0.08, ez, edx, prof_r(prof, 0.5) + 0.2, z0 + 0.5)
    return done(rig, 'moonkid', walk=0.7, hop=0.08, hand_scale=0.75)


# ---------------------------------------------------------------- 17 Glitch Cat, a cat in a box, keeper of secrets
def glitchcat():
    rig, s = start('glitchcat')
    fur, dark = '#3d3456', '#120d1f'
    FU = M('Glitchcat_Fur', fur, rough=0.45); WH = M('Glitchcat_Muzzle', '#f4f2ff', rough=0.5)
    CB = M('Glitchcat_Box', '#c9955b', rough=0.9); CBD = M('Glitchcat_BoxIn', '#8a5f34', rough=0.9)
    BW, BD, BH = 1.0, 0.86, 0.62
    z0, h, r = 0.34, 0.98, 0.4
    prof = hull(h, r, tip=1.0, tipv=0.94, belly=0.7, waist=0.45, shoulder=0.8)
    hf = lathe_surf(prof, z0)
    ez, edx, er = z0 + 0.66, 0.16, 0.15
    mb = MB().add(hull_part(prof, 36, z0=z0), FU)
    mz = z0 + 0.47
    mb.add(sphere(1, 20, 10), WH, loc=(0, hf(0, mz) + 0.09, mz), scale=(0.2, 0.13, 0.13))
    mb.add(sphere(1, 12, 6), M('Glitchcat_Nose', '#ff7ab8'), loc=(0, hf(0, mz + 0.07) - 0.04, mz + 0.07), scale=(0.04, 0.025, 0.03))
    for sx in (-1, 1):
        E = Matrix.Translation((sx * 0.2, 0.02, z0 + h * 0.85)) @ Matrix.Rotation(R(sx * -20), 4, 'Y')
        mb.add(slab([(-0.13, 0), (0.13, 0), (0.02, 0.3)], 0.08, bevel=0.03, smooth=True), FU, M=E)
        mb.add(slab([(-0.07, 0.04), (0.07, 0.04), (0.01, 0.2)], 0.03, bevel=0.01, smooth=True), M('Glitchcat_Ear', '#ff9ad5'), M=E @ Matrix.Translation((0, -0.04, 0)))
        for k in (-1, 1):
            mb.add(tube([(sx * 0.12, 0, 0), (sx * 0.38, -0.02, k * 0.05)], 0.008, 4), WH, loc=(0, hf(0.12, mz) - 0.03, mz + 0.02))
    # the box: cardboard, flaps open, its edges doubled in glitchy magenta and cyan
    box_m = MB()
    shell = box(BW, BD, BH, bevel=0.02, segs=1, z0=0.0)
    box_m.add(shell, CB)
    box_m.add(box(BW - 0.08, BD - 0.08, 0.02, z0=BH - 0.03), CBD)
    for (cx, cy, rx, ry, ang) in ((0, -BD / 2, BW, 0.32, -1), (0, BD / 2, BW, 0.32, 1), (-BW / 2, 0, 0.32, BD, 1), (BW / 2, 0, 0.32, BD, -1)):
        if rx > ry:
            box_m.add(box(rx, 0.02, ry), CB, M=Matrix.Translation((cx, cy, BH)) @ Matrix.Rotation(R(ang * 40), 4, 'X') @ Matrix.Translation((0, 0, ry / 2)))
        else:
            box_m.add(box(0.02, ry, rx), CB, M=Matrix.Translation((cx, cy, BH)) @ Matrix.Rotation(R(-ang * 40), 4, 'Y') @ Matrix.Translation((0, 0, rx / 2)))
    mag, cyn = neon('Magenta', 'magenta', 2.0), neon('Cyan', 'cyan', 2.0)
    for m, (dx, dz) in ((mag, (-0.03, 0.02)), (cyn, (0.03, -0.02))):
        y = -BD / 2 - 0.03
        box_m.add(box(BW + 0.04, 0.012, 0.018), m, loc=(dx, y, BH + dz))
        box_m.add(box(0.018, 0.012, BH * 0.7), m, loc=(-BW / 2 + dx, y, BH * 0.45 + dz))
        box_m.add(box(0.018, 0.012, BH * 0.5), m, loc=(BW / 2 + dx, y, BH * 0.6 + dz))
        box_m.add(box(BW * 0.4, 0.012, 0.018), m, loc=(-0.2 + dx, y, 0.08 + dz))
    for k, (x, z, c) in enumerate(((0.62, 0.9, mag), (0.7, 0.7, cyn), (-0.64, 0.82, neon('Lime', 'lime2', 2.0)), (0.58, 1.12, cyn), (-0.7, 1.05, mag))):
        box_m.add(box(0.07, 0.07, 0.07), c, loc=(x, -0.1, z))
    face(rig, None, lambda x, z: hf(x, z) - 0.02, ez, edx, er, dark=dark, pop=0.22, pupil=1.2, brow_tilt=-4,
         mouth_z=mz - 0.08, mouth_w=0.6, mouth_h=0.45, mouth_d=0.4, mouth_in=-0.1, blush_dx=1.8, blush_dz=-0.9)
    body = make_body(rig, mb)
    boxob = box_m.obj('Glitchcat_Box', rig.root)
    # the tail, out of the back of the box
    tb = MB().add(tube([Vector((0.3 + 0.1 * t, 0.42 + 0.06 * t, 0.45 + 0.6 * t + 0.1 * math.sin(4 * t))) for t in [k / 8 for k in range(9)]], 0.055, 10), FU)
    tail = tb.obj('Glitchcat_Tail', boxob)
    rig.add('Tail', tail)
    rig.hooks.append(wag('Tail', (0, 1, 0), 12, 1, {'Cheer': 2.0}))
    # paws over the front edge of the box
    arms(rig, body, prof_r(prof, 0.3) * 0.8, z0 + 0.3, length=0.3, r_arm=0.065, r_hand=0.1, tilt=4, arm_mat=FU, hand_mat=WH)
    for side, sx in (('L', -1), ('R', 1)):
        rig.n['Shoulder_' + side].rotation_euler = (0, R(sx * 4), R(-sx * 66))
    ef = eye_front_y(hf, edx, ez, er, 0.22)
    attach_set(rig, body, (0, 0, head_at(prof, z0, 0.24)), 0.24, ef, ez, edx, prof_r(prof, 0.6) * 0.95, z0 + 0.6)
    return done(rig, 'glitchcat', walk=0.9, hop=0.05, hand_scale=0.75)


# ---------------------------------------------------------------- 18 Ser Knight, a knight who says "ser"
def ser():
    rig, s = start('ser')
    steel, face_c, dark = '#cfd8e8', '#ffd9c2', '#3a2a2a'
    ST = M('Ser_Armour', steel, rough=0.22, metal=0.4); FC = M('Ser_Face', face_c, rough=0.45)
    GOLD = M('Ser_Gold', 'gold', rough=0.25, metal=0.4)
    z0, h, r = 0.18, 1.5, 0.6
    prof = hull(h, r, tip=0.86, tipv=0.86, belly=0.64, waist=0.4, shoulder=0.68)
    hf = lathe_surf(prof, z0)
    ez, edx, er = z0 + 0.98, 0.19, 0.17
    fz = ez - 0.08
    fyy = hf(0, fz)
    mb = MB().add(hull_part(prof, 40, z0=z0), ST)
    mb.add(sphere(1, 32, 16), FC, loc=(0, fyy + 0.12, fz), scale=(0.37, 0.17, 0.33))
    mb.add(torus(0.37, 0.045, 40, 10), ST, loc=(0, fyy + 0.07, fz), rot=(R(90), 0, 0), scale=(1, 0.95, 1))
    mb.add(box(0.56, 0.12, 0.07, bevel=0.03), ST, loc=(0, fyy + 0.05, fz + 0.4), rot=(R(10), 0, 0))
    # the plume: a tall magenta crest sweeping back
    for k in range(5):
        pts = [Vector((-0.1 + 0.05 * k, 0.05 + 0.55 * t, z0 + h - 0.05 + 0.6 * t - 0.45 * t * t)) for t in [i / 7 for i in range(8)]]
        mb.add(tube(pts, [0.06, 0.09, 0.1, 0.095, 0.085, 0.07, 0.05, 0.02], 10), M('Ser_Plume', 'magenta', rough=0.6))
    mb.add(cyl(0.08, 0.08, 16, bevel=0.02), GOLD, loc=(0, 0.04, z0 + h - 0.08))
    # pauldrons, a gold chevron on the breastplate, a short cape
    for sx in (-1, 1):
        mb.add(dome(0.2, 0.14, 24, 6), ST, loc=(sx * prof_r(prof, 0.5 * h) * 0.9, 0, z0 + 0.5 * h + 0.03), rot=(0, R(sx * 50), 0))
    cz = z0 + 0.45
    mb.add(slab([(-0.15, 0.06), (0.0, -0.08), (0.15, 0.06), (0.15, 0.13), (0.0, -0.01), (-0.15, 0.13)], 0.03, bevel=0.008), GOLD, loc=(0, hf(0, cz) - 0.01, cz), rot=(R(-12), 0, 0))
    face(rig, None, lambda x, z: fyy + 0.12 - 0.17 * math.sqrt(max(0, 1 - (x / 0.37) ** 2 - ((z - fz) / 0.33) ** 2)), ez, edx, er,
         dark=dark, pop=0.3, brow_tilt=-6, mouth_z=fz - 0.13, mouth_w=0.7, mouth_h=0.5, mouth_d=0.4, mouth_in=-0.1, blush_dx=1.8, blush_dz=-0.85)
    body = make_body(rig, mb)

    def knight_hand(rig_, side, sx, sh, hx):
        w = MB().add(sphere(0.14, 18, 9), ST)
        up = sh.matrix_basis.to_quaternion().inverted().to_matrix().to_4x4()
        if side == 'R':
            w.add(cyl(0.03, 0.22, 10), GOLD, M=up @ Matrix.Translation((0, -0.02, -0.12)))
            w.add(box(0.3, 0.06, 0.05, bevel=0.015), GOLD, M=up @ Matrix.Translation((0, -0.02, 0.1)))
            w.add(slab([(-0.045, 0), (0.045, 0), (0.045, 0.8), (0.0, 0.9), (-0.045, 0.8)], 0.025, bevel=0.008), neon('Cyan', 'cyan', 1.8),
                  M=up @ Matrix.Translation((0, -0.02, 0.12)))
        else:
            sh_pts = [(-0.25, 0.22), (0.25, 0.22), (0.25, 0.0), (0.0, -0.32), (-0.25, 0.0)]
            w.add(slab(sh_pts, 0.06, bevel=0.02), M('Ser_Shield', '#3a2a8a', rough=0.35, metal=0.3), M=up @ Matrix.Translation((sx * 0.08, -0.16, 0)))
            w.add(slab([(x * 1.08, z * 1.08) for x, z in sh_pts], 0.04, bevel=0.01), GOLD, M=up @ Matrix.Translation((sx * 0.08, -0.13, 0)))
            w.add(slab([(-0.05, -0.08), (0.05, -0.08), (0.05, 0.06), (0.0, 0.14), (-0.05, 0.06)], 0.04, bevel=0.01), neon('Lime', 'lime2', 1.8),
                  M=up @ Matrix.Translation((sx * 0.08, -0.2, 0)))
        return w.obj(f'Ser_Hand_{side}', sh, (hx, 0, 0))
    arms(rig, body, prof_r(prof, 0.42 * h) * 0.86, z0 + 0.42 * h, length=0.42, r_arm=0.1, r_hand=0.14, tilt=45,
         arm_mat=ST, hand_mat=ST, hand=knight_hand)
    feet(rig, body, 0.22, 0.18, foot=(0.13, 0.19, 0.09), mat=ST, toe=0.05, leg=0.08, leg_mat=M('Ser_Mail', '#8d98ad', rough=0.4, metal=0.35))
    attach_set(rig, body, (0, 0, head_at(prof, z0, 0.32)), 0.32, fyy - 0.08, ez, edx, prof_r(prof, 0.55 * h) * 0.95, z0 + 0.55 * h)
    return done(rig, 'ser', walk=0.9, hop=0.05)


CAST = ['ribbit', 'shibe', 'ape', 'bull', 'bear', 'rooster', 'wizard', 'upbot', 'raccoon', 'whale', 'hammy', 'gigabrain',
        'feels', 'chad', 'moonkid', 'glitchcat', 'ser']


def build_all(only=()):
    bad = []
    for k in CAST:
        if only and k not in only:
            continue
        try:
            globals()[k]()
        except (Exception, SystemExit) as e:
            print('FAILED', k, e, flush=True)
            bad.append(k)
    if bad:
        raise SystemExit('npcs failed: ' + ', '.join(bad))
