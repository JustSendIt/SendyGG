# The Glitchlings (UNIVERSE.md §7): twelve original creatures for the catching mini game. Small, round and
# made like Sendy (glossy eyes with a shine, brows, blush, mitten nubs), each typed by its colour family:
# Pump is warm (red, orange, pink), Dump is cool (blue, violet), Hodl is green, teal and stone. The rare ones
# (Rocketoad, Bluboo, Vaultle) wear gold, gems and a glow. Clips: Idle, Hop, Hit, Faint, Happy.
from toykit import *

SPECIES = [
    # id, type, rare
    ('sparkfly', 'pump', False), ('rocketoad', 'pump', True), ('moonhop', 'pump', False), ('blazepup', 'pump', False),
    ('drizzlet', 'dump', False), ('dipduck', 'dump', False), ('slumpslug', 'dump', False), ('bluboo', 'dump', True),
    ('vaultle', 'hodl', True), ('gripcrab', 'hodl', False), ('pebblet', 'hodl', False), ('mossmole', 'hodl', False),
]
TYPE = {k: t for k, t, _ in SPECIES}
RARE = {k: r for k, _, r in SPECIES}


import toykit


def start(key):
    reset()
    toykit.DETAIL = 0.62           # creatures are small: fewer segments, the same shapes (budget 6k)
    return Rig(key[0].upper() + key[1:], 'creature'), std()


def done(rig, key, size, hop=0.25, flame=False):
    rig.extra['hop'] = hop
    rig.extra['size'] = size
    if 'Hand_R' in rig.n and 'Attach_Hand_R' not in rig.attach:
        pass                        # creatures hold nothing: no attachment empties
    rig.capture()
    clips_creature(rig)
    rec = finish(rig, f'glitch-{key}.glb', 'creature', key, 6000, dict(type=TYPE[key], rare=RARE[key]))
    rec['portraits'] = portraits(rig, key, flame=flame)
    record('creature', key, rec)
    card(rig, os.path.join(CARDS, 'glitch', f'{key}.png'), yaw=25, span=1.4, flame=flame, label=key)
    return rig


def flutter(names, axis, amp, k=8):
    def h(rig, p, g):
        u = p.get('_u', 0.0)
        kk = {'Faint': 0, 'Hit': 2}.get(p.get('_clip'), k)
        for nm, sgn in names:
            if nm not in rig.n:
                continue
            l, q, s = rig.base[nm]
            rig.n[nm].rotation_quaternion = Quaternion(axis, R(sgn * amp * (0.5 + 0.5 * wave(u, kk)))) @ q
    return h


def blob_body(prof, z0, mat, segs=26):
    return MB().add(hull_part(prof, segs, z0=z0), mat)


def nub_arms(rig, body, x, z, mat, hand_mat=None, length=0.1, r_arm=0.035, r_hand=0.06, tilt=40, hand=None):
    arms(rig, body, x, z, length=length, r_arm=r_arm, r_hand=r_hand, tilt=tilt, arm_mat=mat, hand_mat=hand_mat or mat,
         thumb=False, segs=10, hand=hand)


# ---------------------------------------------------------------- Pump
def sparkfly():
    rig, s = start('sparkfly')
    BODY = M('Sparkfly_Body', '#ff7a3d', rough=0.3); BELLY = M('Sparkfly_Belly', '#ffc2a8', rough=0.4)
    SPARK = neon('Spark', '#ffd23a', 2.2)
    WING = M('Glass_Wing', '#fff2b0', rough=0.1, alpha=0.5)
    z0, h, r = 0.14, 0.4, 0.21
    prof = hull(h, r, tip=1.0, tipv=0.95, belly=0.8, waist=0.45, shoulder=0.8)
    hf = lathe_surf(prof, z0)
    mb = blob_body(prof, z0, BODY)
    mb.add(sphere(1, 18, 9), BELLY, loc=(0, hf(0, z0 + 0.12) + 0.06, z0 + 0.12), scale=(0.13, 0.08, 0.09))
    for sx in (-1, 1):
        pts = [Vector((sx * (0.05 + 0.06 * t), -0.04 - 0.12 * t, z0 + h - 0.04 + 0.16 * t - 0.04 * t * t)) for t in [k / 5 for k in range(6)]]
        mb.add(tube(pts, 0.009, 6), M('Sparkfly_Dark', '#5a2010'))
        mb.add(sphere(0.035, 12, 6), SPARK, loc=tuple(pts[-1]))
    mb.add(sphere(0.06, 14, 7), SPARK, loc=(0, r * 0.9, z0 + 0.08))
    face(rig, None, hf, z0 + 0.22, 0.085, 0.075, dark='#5a2010', pop=0.25, mouth_z=z0 + 0.11, mouth_w=0.8, mouth_h=0.6,
         mouth_d=0.5, mouth_in=0.0, blush_dx=1.9, blush_dz=-0.8)
    body = make_body(rig, mb)
    for side, sx in (('L', -1), ('R', 1)):
        wb = MB()
        wb.add(sphere(1, 16, 8), WING, loc=(sx * 0.12, 0.0, 0.07), rot=(0, R(sx * -30), 0), scale=(0.15, 0.015, 0.08))
        wb.add(sphere(1, 16, 8), WING, loc=(sx * 0.09, 0.0, -0.03), rot=(0, R(sx * 20), 0), scale=(0.1, 0.015, 0.05))
        w = wb.obj(f'Sparkfly_Wing_{side}', body, (sx * 0.06, r * 0.75, z0 + 0.26), rot=(R(-20), 0, 0))
        rig.add(f'Wing_{side}', w)
    rig.hooks.append(flutter([('Wing_L', 1), ('Wing_R', -1)], (0, 1, 0), 40, 8))
    nub_arms(rig, body, r * 0.85, z0 + 0.13, BODY, length=0.07, r_arm=0.025, r_hand=0.04)
    return done(rig, 'sparkfly', 0.55, hop=0.2)


def rocketoad():
    rig, s = start('rocketoad')
    SKIN = M('Rocketoad_Skin', '#ff4a3d', rough=0.3); BELLY = M('Rocketoad_Belly', '#ffd27a', rough=0.35)
    GOLD = M('Rocketoad_Gold', 'gold', rough=0.22, metal=0.4)
    z0, h, r = 0.06, 0.52, 0.38
    prof = hull(h, r, tip=1.0, tipv=0.9, belly=0.85, waist=0.36, shoulder=0.7)
    hf0 = lathe_surf(prof, z0)
    bx, bz, br = 0.17, z0 + 0.46, 0.15
    by = hf0(bx, bz) * 0.45

    def front(x, z):
        y = hf0(x, z)
        for sx in (-1, 1):
            d = br * br - (x - sx * bx) ** 2 - (z - bz) ** 2
            if d > 0:
                y = min(y, by - math.sqrt(d))
        return y
    mb = blob_body(prof, z0, SKIN)
    for sx in (-1, 1):
        mb.add(sphere(br, 20, 10), SKIN, loc=(sx * bx, by, bz))
    mb.add(sphere(1, 24, 12), BELLY, loc=(0, hf0(0, z0 + 0.15) + 0.12, z0 + 0.15), scale=(0.28, 0.16, 0.14))
    for (x, z) in ((-0.3, 0.3), (0.28, 0.24), (-0.18, 0.42), (0.33, 0.38)):
        mb.add(sphere(0.025, 8, 4), M('Rocketoad_Wart', '#ff9a3d'), loc=(x, hf0(x, z0 + z) * 0.3 + 0.0, z0 + z))
    # the rocket on its back: a gold nozzle, two fins, a flame
    mb.add(cyl(0.11, 0.14, 20, r2=0.08, bevel=0.02), GOLD, loc=(0, r * 0.8, z0 + 0.28), rot=(R(-70), 0, 0))
    for sx in (-1, 1):
        mb.add(slab([(0, 0.0), (0.16, -0.08), (0.14, -0.16), (0.0, -0.1)], 0.03, bevel=0.01, smooth=True), GOLD,
               loc=(sx * 0.22, r * 0.55, z0 + 0.3), rot=(0, 0, R(90 - sx * 30)))
    # the crown-fin and its gem (it is rare)
    mb.add(slab([(-0.1, 0), (0.1, 0), (0.0, 0.16)], 0.03, bevel=0.01, smooth=True), GOLD, loc=(0, 0.0, z0 + h - 0.02))
    mb.add(gem(0.04, 0.02, 0.04, 6), neon('Gem', '#ff2b6a', 1.6), loc=(0, -0.02, z0 + h + 0.06), rot=(R(90), 0, 0))
    face(rig, None, front, bz + 0.01, bx, 0.12, dark='#6a1010', pop=0.3, brow_dz=1.25,
         mouth_z=z0 + 0.29, mouth_w=1.55, mouth_h=0.45, mouth_d=0.55, mouth_in=0.45, blush_dx=1.9, blush_dz=-1.3)
    body = make_body(rig, mb)
    flame(rig, body, z0 + 0.22, scale=0.2, y=r * 0.95)
    rig.n['Flame'].rotation_euler = (R(110), 0, 0)
    nub_arms(rig, body, r * 0.8, z0 + 0.18, SKIN, BELLY, length=0.09, r_arm=0.035, r_hand=0.055)
    feet(rig, body, 0.2, 0.06, foot=(0.12, 0.14, 0.045), mat=BELLY, toe=0.06, splay=14)
    return done(rig, 'rocketoad', 0.7, hop=0.3, flame=True)


def moonhop():
    rig, s = start('moonhop')
    FUR = M('Moonhop_Fur', '#ff7ab8', rough=0.4); CR = M('Moonhop_Cream', '#fff1f6', rough=0.45)
    z0, h, r = 0.08, 0.46, 0.25
    prof = hull(h, r, tip=1.0, tipv=0.95, belly=0.75, waist=0.42, shoulder=0.78)
    hf = lathe_surf(prof, z0)
    mb = blob_body(prof, z0, FUR)
    mb.add(sphere(1, 20, 10), CR, loc=(0, hf(0, z0 + 0.16) + 0.08, z0 + 0.16), scale=(0.16, 0.1, 0.12))
    mb.add(sphere(0.06, 12, 6), CR, loc=(0, r * 0.95, z0 + 0.1))
    for sx in (-1, 1):
        base = Vector((sx * 0.1, 0.02, z0 + h - 0.05))
        pts = [base + Vector((sx * 0.06 * t, 0.03 * t, 0.3 * t)) for t in [k / 5 for k in range(6)]]
        mb.add(tube(pts, [0.05, 0.06, 0.062, 0.06, 0.052, 0.04], 12), FUR)
        mb.add(tube([p + Vector((0, -0.03, 0)) for p in pts[1:5]], [0.025, 0.03, 0.028, 0.02], 8), M('Moonhop_Inner', '#ffc2dc'))
    moon = [(0.05 * math.cos(a), 0.05 * math.sin(a)) for a in [R(60 + 240 * k / 12) for k in range(13)]]
    moon += [(0.034 * math.cos(a) + 0.018, 0.034 * math.sin(a)) for a in [R(300 - 240 * k / 12) for k in range(13)]]
    mb.add(slab(moon, 0.015), neon('Gold', 'gold', 1.4), loc=(0, hf(0, z0 + 0.38) - 0.005, z0 + 0.38), rot=(0, 0, R(90)))
    face(rig, None, hf, z0 + 0.25, 0.09, 0.08, dark='#8a2a5a', pop=0.25, mouth_z=z0 + 0.15, mouth_w=0.7, mouth_h=0.6,
         mouth_d=0.5, mouth_in=0.0, blush_dx=1.8, blush_dz=-0.85)
    body = make_body(rig, mb)
    nub_arms(rig, body, r * 0.82, z0 + 0.15, FUR, CR, length=0.08, r_arm=0.03, r_hand=0.045)
    feet(rig, body, 0.12, 0.08, foot=(0.07, 0.13, 0.05), mat=CR, toe=0.05)
    return done(rig, 'moonhop', 0.75, hop=0.35)


def blazepup():
    rig, s = start('blazepup')
    FUR = M('Blazepup_Fur', '#ff6a2a', rough=0.4); CR = M('Blazepup_Cream', '#fff1d9', rough=0.45)
    EAR = M('Blazepup_Ear', '#c2401a', rough=0.45)
    z0, h, r = 0.08, 0.46, 0.27
    prof = hull(h, r, tip=1.0, tipv=0.95, belly=0.75, waist=0.42, shoulder=0.78)
    hf = lathe_surf(prof, z0)
    mb = blob_body(prof, z0, FUR)
    mz = z0 + 0.15
    mb.add(sphere(1, 20, 10), CR, loc=(0, hf(0, mz) + 0.07, mz), scale=(0.14, 0.09, 0.09))
    mb.add(sphere(1, 12, 6), M('Blazepup_Nose', '#2a1410', rough=0.2), loc=(0, hf(0, mz + 0.05) - 0.03, mz + 0.06), scale=(0.035, 0.025, 0.025))
    for sx in (-1, 1):
        mb.add(sphere(1, 16, 8), EAR, loc=(sx * 0.2, 0.0, z0 + h * 0.72), rot=(0, R(sx * -25), 0), scale=(0.06, 0.05, 0.13))

    def fire(at, k):
        fl, co = neon('Flame', '#ff5a05', 1.4), neon('FlameCore', '#ffb300', 1.8)
        for i, (dx, hh, rr) in enumerate(((0, 0.18, 0.07), (-0.05, 0.12, 0.045), (0.05, 0.13, 0.045))):
            mb.add(cone(rr * k, hh * k, 12), fl, loc=(at[0] + dx * k, at[1], at[2]))
            mb.add(cone(rr * 0.55 * k, hh * 0.6 * k, 10), co, loc=(at[0] + dx * k, at[1] - 0.02 * k, at[2]))
    fire((0, 0.0, z0 + h - 0.03), 0.9)
    face(rig, None, lambda x, z: hf(x, z) - (0.02 if z < mz + 0.08 else 0), z0 + 0.27, 0.09, 0.08, dark='#7a2010', pop=0.25,
         mouth_z=mz - 0.04, mouth_w=0.7, mouth_h=0.6, mouth_d=0.5, mouth_in=-0.4, blush_dx=1.8, blush_dz=-0.9)
    body = make_body(rig, mb)
    tb = MB()
    pts = [Vector((0, r * 0.85 + 0.1 * t, z0 + 0.1 + 0.16 * t)) for t in [k / 4 for k in range(5)]]
    tb.add(tube(pts, 0.03, 8), FUR)
    tb.add(cone(0.06, 0.16, 12), neon('Flame', '#ff5a05', 1.4), loc=tuple(pts[-1]), rot=(R(-20), 0, 0))
    tb.add(cone(0.035, 0.1, 10), neon('FlameCore', '#ffb300', 1.8), loc=tuple(pts[-1] + Vector((0, -0.01, 0.0))), rot=(R(-20), 0, 0))
    tail = tb.obj('Blazepup_Tail', body)
    rig.add('Tail', tail)
    rig.hooks.append(flutter([('Tail', 1)], (0, 1, 0), 30, 4))
    nub_arms(rig, body, r * 0.82, z0 + 0.15, FUR, CR, length=0.08, r_arm=0.03, r_hand=0.045)
    feet(rig, body, 0.12, 0.07, foot=(0.07, 0.1, 0.045), mat=CR, toe=0.04)
    return done(rig, 'blazepup', 0.7, hop=0.28)


# ---------------------------------------------------------------- Dump
def drizzlet():
    rig, s = start('drizzlet')
    CL = M('Drizzlet_Cloud', '#9db4ff', rough=0.5); UND = M('Drizzlet_Under', '#7a8fe8', rough=0.5)
    DROP = M('Drizzlet_Drop', '#5a8cff', rough=0.08, emit='#5a8cff', emit_str=0.3)
    z0, h, r = 0.22, 0.34, 0.24
    prof = hull(h, r, tip=1.0, tipv=0.95, belly=0.9, waist=0.45, shoulder=0.8)
    hf = lathe_surf(prof, z0)
    mb = blob_body(prof, z0, CL, 28)
    for (x, y, z, rr, m) in ((-0.2, 0.02, 0.14, 0.13, CL), (0.2, 0.02, 0.14, 0.13, CL), (-0.1, 0.03, 0.3, 0.13, CL), (0.11, 0.04, 0.32, 0.12, CL),
                             (0, 0.08, 0.34, 0.12, CL), (-0.12, 0.0, 0.04, 0.12, UND), (0.12, 0.0, 0.04, 0.12, UND), (0, 0.06, 0.02, 0.13, UND)):
        mb.add(sphere(rr, 18, 9), m, loc=(x, y, z0 + z))
    face(rig, None, hf, z0 + 0.18, 0.085, 0.075, dark='#2a3a8a', pop=0.3, brow_tilt=-10, mouth_z=z0 + 0.09, mouth_w=0.7,
         mouth_h=0.5, mouth_d=0.45, mouth_in=0.0, blush_dx=1.8, blush_dz=-0.8)
    body = make_body(rig, mb)
    db = MB()
    for (x, z, k) in ((-0.1, 0.1, 1.0), (0.06, 0.04, 0.8), (0.14, 0.12, 0.7)):
        db.add(sphere(1, 12, 6), DROP, loc=(x, 0.02, z), scale=(0.03 * k, 0.03 * k, 0.04 * k))
        db.add(cone(0.026 * k, 0.05 * k, 10), DROP, loc=(x, 0.02, z + 0.02 * k))
    drops = db.obj('Drizzlet_Drops', body)
    rig.add('Drops', drops)

    def rain(rig_, p, g):
        u = p.get('_u', 0.0)
        l, q, s_ = rig_.base['Drops']
        rig_.n['Drops'].location = l + Vector((0, 0, -0.06 * ((u * 2) % 1.0)))
    rig.hooks.append(rain)
    nub_arms(rig, body, r * 1.1, z0 + 0.12, CL, length=0.07, r_arm=0.03, r_hand=0.05)
    return done(rig, 'drizzlet', 0.6, hop=0.2)


def dipduck():
    rig, s = start('dipduck')
    BODY = M('Dipduck_Body', '#7b6cff', rough=0.35); BEAK = M('Dipduck_Beak', '#9fe0ff', rough=0.3)
    z0, h, r = 0.08, 0.48, 0.26
    prof = hull(h, r, tip=1.0, tipv=0.92, belly=0.78, waist=0.38, shoulder=0.74)
    hf = lathe_surf(prof, z0)
    mb = blob_body(prof, z0, BODY)
    mz = z0 + 0.2
    mb.add(sphere(1, 20, 10), BEAK, loc=(0, hf(0, mz + 0.03) - 0.03, mz + 0.03), scale=(0.11, 0.08, 0.035))
    for k, a in enumerate((-25, 0, 25)):
        mb.add(sphere(1, 10, 5), BODY, loc=(0.02 * (k - 1), 0.0, z0 + h + 0.01), rot=(0, R(a), 0), scale=(0.025, 0.025, 0.07))
    mb.add(torus(r * 1.05, 0.045, 32, 10), neon('Cyan', 'cyan', 1.4), loc=(0, 0, z0 + 0.1))
    mb.add(torus(r * 1.06, 0.046, 8, 10, arc=R(40), a0=R(-110)), M('Dipduck_RingW', '#ffffff'), loc=(0, 0, z0 + 0.1))
    mb.add(torus(r * 1.06, 0.046, 8, 10, arc=R(40), a0=R(70)), M('Dipduck_RingW', '#ffffff'), loc=(0, 0, z0 + 0.1))
    face(rig, None, hf, z0 + 0.3, 0.085, 0.075, dark='#2a206a', pop=0.25, brow_tilt=-12, mouth=None, blush_dx=1.9, blush_dz=-0.9)
    body = make_body(rig, mb)
    lower = MB().add(sphere(1, 16, 8), BEAK, scale=(0.09, 0.07, 0.025))
    rig.add('Mouth', lower.obj('Dipduck_Mouth', body, (0, hf(0, mz) - 0.02, mz - 0.01)))
    nub_arms(rig, body, r * 0.85, z0 + 0.2, BODY, length=0.07, r_arm=0.03, r_hand=0.05)
    feet(rig, body, 0.1, 0.05, foot=(0.07, 0.1, 0.03), mat=BEAK, toe=0.05, splay=10)
    return done(rig, 'dipduck', 0.65, hop=0.25)


def slumpslug():
    rig, s = start('slumpslug')
    BODY = M('Slumpslug_Body', '#8a6cd8', rough=0.25); BELLY = M('Slumpslug_Belly', '#c6b6ff', rough=0.35)
    pts = [Vector((0, -0.18 + 0.12 * t, 0.12 + 0.12 * math.exp(-((t - 0.15) / 0.25) ** 2) - 0.03 * t)) for t in [k / 10 for k in range(11)]]
    pts = [Vector((0, -0.2, 0.27)), Vector((0, -0.12, 0.24)), Vector((0, -0.02, 0.2)), Vector((0, 0.1, 0.17)), Vector((0, 0.22, 0.14)), Vector((0, 0.32, 0.1))]
    mb = MB().add(tube(pts, [0.15, 0.16, 0.15, 0.13, 0.1, 0.05], 20), BODY)
    mb.add(tube([p + Vector((0, 0, -0.05)) for p in pts[:5]], [0.13, 0.14, 0.13, 0.11, 0.07], 16), BELLY)
    for (x, y, z) in ((-0.08, 0.05, 0.22), (0.07, 0.12, 0.18), (0.0, -0.04, 0.27)):
        mb.add(sphere(0.03, 10, 5), M('Slumpslug_Spot', '#b39cff'), loc=(x, y, z))
    eyes = {}
    for sx in (-1, 1):
        tip = Vector((sx * 0.1, -0.28, 0.43))
        mb.add(tube([Vector((sx * 0.05, -0.18, 0.37)), Vector((sx * 0.08, -0.24, 0.43)), tip + Vector((0, 0.03, -0.02))], 0.022, 8), BODY)
        eyes[sx] = tip
    face(rig, None, lambda x, z: -0.28 if z > 0.37 else -0.34, 0.44, 0.1, 0.06, dark='#3a2a6a', pop=0.0, brow_tilt=-14, brow_dz=1.2,
         mouth_z=0.23, mouth_w=0.9, mouth_h=0.45, mouth_d=0.4, mouth_in=0.4, blush_dx=1.4, blush_dz=-2.4)
    body = make_body(rig, mb)
    nub_arms(rig, body, 0.13, 0.19, BODY, BELLY, length=0.05, r_arm=0.025, r_hand=0.04, tilt=50)
    expr = dict(EXPR)
    return done(rig, 'slumpslug', 0.5, hop=0.12)


def bluboo():
    rig, s = start('bluboo')
    BODY = M('Bluboo_Body', '#5a8cff', rough=0.2, emit='#5a8cff', emit_str=0.25)
    CRY = neon('Crystal', 'cyan', 1.6)
    z0, h, r = 0.2, 0.62, 0.3
    prof = hull(h, r, tip=0.95, tipv=0.85, belly=0.95, waist=0.25, shoulder=0.55)
    bm = hull_part(prof, 28, z0=z0)
    # a wavy hem: the bottom edge ripples like a sheet in the wind
    warp(bm, lambda v: v + Vector((0, 0, -0.06 * (1 - smoothstep(z0, z0 + 0.12, v.z)) * (0.5 + 0.5 * math.sin(6 * math.atan2(v.y, v.x))))))
    hf = lathe_surf(prof, z0)
    mb = MB().add(bm, BODY)
    # its crystal crown, and glowing wisps (it is rare)
    for k, (x, a, hh) in enumerate(((-0.09, -25, 0.1), (0.0, 0, 0.15), (0.09, 25, 0.1))):
        mb.add(gem(0.04, 0.02, hh, 6), CRY, loc=(x, 0.0, z0 + h - 0.01), rot=(R(180), R(a), 0))
    mb.add(torus(0.12, 0.012, 24, 6), M('Bluboo_Gold', 'gold', rough=0.25, metal=0.4), loc=(0, 0, z0 + h - 0.03))
    for k, (x, y, z, c) in enumerate(((-0.34, 0.0, 0.5, 'Cyan'), (0.36, 0.05, 0.36, 'Magenta'), (0.28, -0.1, 0.72, 'Cyan'))):
        mb.add(sphere(0.03, 10, 5), neon(c, c.lower()), loc=(x, y, z0 + z - 0.2))
    mb.add(torus(0.38, 0.01, 40, 6), neon('Cyan', 'cyan', 1.2), loc=(0, 0, z0 + 0.12), rot=(R(8), 0, 0))
    face(rig, None, hf, z0 + 0.36, 0.11, 0.1, dark='#1a2a7a', pop=0.25, mouth_z=z0 + 0.22, mouth_w=0.8, mouth_h=0.6,
         mouth_d=0.5, mouth_in=0.0, blush_dx=1.75, blush_dz=-0.8)
    body = make_body(rig, mb)
    nub_arms(rig, body, prof_r(prof, 0.25) * 0.85, z0 + 0.22, BODY, length=0.08, r_arm=0.03, r_hand=0.05)
    return done(rig, 'bluboo', 0.85, hop=0.22)


# ---------------------------------------------------------------- Hodl
def vaultle():
    rig, s = start('vaultle')
    SKIN = M('Vaultle_Skin', '#3fc6a0', rough=0.35); SHELL = M('Vaultle_Shell', '#8d9bb0', rough=0.3, metal=0.3)
    GOLD = M('Vaultle_Gold', 'gold', rough=0.22, metal=0.4)
    mb = MB()
    # the vault-door shell: a steel dome, a gold rim with gems, the door's dial and bolts on top
    sz = 0.18
    mb.add(dome(0.44, 0.34, 28, 7), SHELL, loc=(0, 0.1, sz))
    mb.add(torus(0.44, 0.04, 32, 6), GOLD, loc=(0, 0.1, sz))
    for k in range(6):
        a = 2 * math.pi * k / 6 + 0.3
        mb.add(gem(0.035, 0.015, 0.03, 6), neon('Gem', '#3fffd0', 1.4), loc=(0.45 * math.cos(a), 0.1 + 0.45 * math.sin(a), sz + 0.02), rot=(R(90), 0, a + R(90)))
    door = Matrix.Translation((0, 0.16, sz + 0.27)) @ Matrix.Rotation(R(28), 4, 'X')
    mb.add(cyl(0.24, 0.06, 32, bevel=0.015), M('Vaultle_Door', '#c3cede', rough=0.3, metal=0.3), M=door)
    mb.add(cyl(0.07, 0.07, 20, bevel=0.01, z0=0.05), GOLD, M=door)
    for k in range(4):
        a = math.pi / 2 * k
        mb.add(cyl(0.015, 0.14, 8, z0=0.0), GOLD, M=door @ Matrix.Translation((0, 0, 0.11)) @ Matrix.Rotation(a, 4, 'Z') @ Matrix.Rotation(R(90), 4, 'Y'))
    for k in range(8):
        a = 2 * math.pi * k / 8
        mb.add(sphere(0.022, 8, 4), GOLD, M=door @ Matrix.Translation((0.2 * math.cos(a), 0.2 * math.sin(a), 0.06)))
    mb.add(dome(0.38, 0.12, 32, 4), M('Vaultle_Belly', '#e8d79a', rough=0.4), loc=(0, 0.1, sz), rot=(R(180), 0, 0))
    # the head, out in front
    hz = 0.36
    hp = hull(0.36, 0.2, tip=1.0, tipv=0.95, belly=0.8, waist=0.45, shoulder=0.8)
    mb.add(hull_part(hp, 22, z0=0.0), SKIN, loc=(0, -0.28, hz - 0.17))
    hf = lathe_surf(hp, hz - 0.17)
    front = lambda x, z: hf(x, z) - 0.28
    face(rig, None, front, hz + 0.02, 0.085, 0.075, dark='#1d5a4a', pop=0.25, mouth_z=hz - 0.07, mouth_w=0.8, mouth_h=0.5,
         mouth_d=0.45, mouth_in=0.0, blush_dx=1.8, blush_dz=-0.8)
    for sx in (-1, 1):
        mb.add(sphere(1, 14, 7), SKIN, loc=(sx * 0.3, 0.38, 0.08), scale=(0.09, 0.11, 0.08))
    mb.add(cone(0.05, 0.12, 10), SKIN, loc=(0, 0.5, 0.12), rot=(R(-80), 0, 0))
    body = make_body(rig, mb)
    nub_arms(rig, body, 0.3, 0.2, SKIN, length=0.1, r_arm=0.045, r_hand=0.065, tilt=55)
    for side, sx in (('L', -1), ('R', 1)):
        rig.n['Shoulder_' + side].location = (sx * 0.32, -0.18, 0.18)
    feet(rig, body, 0.26, 0.09, foot=(0.09, 0.11, 0.06), mat=SKIN, toe=0.12)
    return done(rig, 'vaultle', 0.8, hop=0.15)


def gripcrab():
    rig, s = start('gripcrab')
    SHELL = M('Gripcrab_Shell', '#2fbfa8', rough=0.3); BELLY = M('Gripcrab_Belly', '#bff5e8', rough=0.4)
    z0 = 0.14
    mb = MB().add(sphere(1, 24, 12), SHELL, loc=(0, 0, z0 + 0.12), scale=(0.3, 0.22, 0.16))
    mb.add(sphere(1, 24, 12), BELLY, loc=(0, -0.04, z0 + 0.07), scale=(0.24, 0.17, 0.08))
    for sx in (-1, 1):
        mb.add(tube([Vector((sx * 0.08, -0.08, z0 + 0.22)), Vector((sx * 0.1, -0.12, z0 + 0.34))], 0.022, 8), SHELL)
        for k in range(3):
            a = R(-30 + 30 * k)
            p0 = Vector((sx * 0.22, 0.05 * (k - 1) * 2, z0 + 0.06))
            mb.add(tube([p0, p0 + Vector((sx * 0.12, 0.06 * (k - 1), 0.0)), p0 + Vector((sx * 0.18, 0.08 * (k - 1), -0.15))], 0.022, 8), SHELL)
    face(rig, None, lambda x, z: -0.21 if z > z0 + 0.3 else -0.2, z0 + 0.36, 0.1, 0.065, dark='#1a5a50', pop=0.0, brow_dz=1.3,
         mouth_z=z0 + 0.13, mouth_w=1.0, mouth_h=0.45, mouth_d=0.4, mouth_in=0.0, blush_dx=1.8, blush_dz=-2.6)
    body = make_body(rig, mb)

    def claw(rig_, side, sx, sh, hx):
        c = MB()
        c.add(sphere(1, 18, 9), SHELL, scale=(0.1, 0.08, 0.08))
        c.add(sphere(1, 14, 7), SHELL, loc=(sx * 0.1, 0, 0.04), rot=(0, R(sx * 20), 0), scale=(0.09, 0.05, 0.04))
        c.add(sphere(1, 14, 7), BELLY, loc=(sx * 0.09, 0, -0.035), rot=(0, R(-sx * 15), 0), scale=(0.08, 0.045, 0.03))
        return c.obj(f'Gripcrab_Hand_{side}', sh, (hx, 0, 0))
    arms(rig, body, 0.24, z0 + 0.14, length=0.12, r_arm=0.03, r_hand=0.08, tilt=-20, arm_mat=SHELL, hand_mat=SHELL, thumb=False, segs=10, hand=claw)
    return done(rig, 'gripcrab', 0.6, hop=0.2)


def pebblet():
    rig, s = start('pebblet')
    STONE = M('Pebblet_Stone', '#9a9aa8', rough=0.6); MOSS = M('Pebblet_Moss', '#5aa04a', rough=0.7)
    z0, h, r = 0.05, 0.4, 0.25
    prof = hull(h, r, tip=1.0, tipv=0.95, belly=0.85, waist=0.4, shoulder=0.75)
    bm = hull_part(prof, 26, z0=z0)
    # a river pebble: smooth, a little lopsided, flecked
    warp(bm, lambda v: Vector((v.x * (1 + 0.06 * math.sin(3 * v.z / 0.1)), v.y * (0.92 + 0.05 * math.cos(2 * v.x / 0.1)), v.z)))
    hf = lathe_surf(prof, z0)
    mb = MB().add(bm, STONE)
    for (x, z) in ((-0.17, 0.1), (0.16, 0.3), (-0.12, 0.33), (0.19, 0.12)):
        mb.add(sphere(0.018, 8, 4), M('Pebblet_Fleck', '#c9c9d6'), loc=(x, hf(x, z0 + z) + 0.008, z0 + z), scale=(1, 0.4, 1))
    for (x, y, rr) in ((0, 0.04, 0.14), (-0.09, 0.07, 0.1), (0.1, 0.06, 0.1), (0.02, 0.12, 0.11)):
        mb.add(dome(rr, rr * 0.6, 16, 4), MOSS, loc=(x, y, z0 + h - 0.06))
    leaf = M('Pebblet_Leaf', '#8fe060', rough=0.5)
    mb.add(cyl(0.01, 0.1, 6), leaf, loc=(0, 0.04, z0 + h + 0.02))
    for sx in (-1, 1):
        mb.add(sphere(1, 12, 6), leaf, loc=(sx * 0.05, 0.04, z0 + h + 0.12), rot=(0, R(sx * 40), 0), scale=(0.06, 0.02, 0.03))
    face(rig, None, lambda x, z: hf(x, z) - 0.01, z0 + 0.21, 0.085, 0.075, dark='#3a3a4a', pop=0.3, mouth_z=z0 + 0.11,
         mouth_w=0.7, mouth_h=0.5, mouth_d=0.45, mouth_in=0.0, blush_dx=1.8, blush_dz=-0.8)
    body = make_body(rig, mb)
    nub_arms(rig, body, r * 0.86, z0 + 0.14, STONE, length=0.06, r_arm=0.028, r_hand=0.045)
    feet(rig, body, 0.1, 0.05, foot=(0.065, 0.08, 0.035), mat=STONE, toe=0.03)
    return done(rig, 'pebblet', 0.5, hop=0.18)


def mossmole():
    rig, s = start('mossmole')
    FUR = M('Mossmole_Fur', '#4f7a44', rough=0.55); MOSS = M('Mossmole_Moss', '#7cc05a', rough=0.7)
    PINK = M('Mossmole_Pink', '#ff9ab8', rough=0.4)
    z0, h, r = 0.06, 0.52, 0.3
    prof = hull(h, r, tip=1.0, tipv=0.92, belly=0.78, waist=0.4, shoulder=0.76)
    hf = lathe_surf(prof, z0)
    mb = blob_body(prof, z0, FUR)
    for k in range(9):
        a = R(30 + 120 * (k % 3) / 2.0 + 10 * k)
        z = z0 + 0.25 + 0.08 * (k // 3)
        rr = prof_r(prof, z - z0) * 0.95
        mb.add(sphere(0.07 - 0.005 * (k // 3), 12, 6), MOSS, loc=(rr * math.cos(a), rr * math.sin(a), z))
    mz = z0 + 0.2
    mb.add(sphere(1, 16, 8), PINK, loc=(0, hf(0, mz + 0.06) - 0.03, mz + 0.06), scale=(0.07, 0.06, 0.05))
    flower = M('Mossmole_Flower', '#ffd23a', rough=0.4)
    for k in range(5):
        a = 2 * math.pi * k / 5
        mb.add(sphere(1, 10, 5), M('Mossmole_Petal', '#ffffff'), loc=(0.12 + 0.035 * math.cos(a), 0.02 + 0.035 * math.sin(a), z0 + h - 0.01), scale=(0.03, 0.03, 0.012))
    mb.add(sphere(0.02, 8, 4), flower, loc=(0.12, 0.02, z0 + h))
    face(rig, None, lambda x, z: hf(x, z) - 0.01, z0 + 0.32, 0.09, 0.07, dark='#1d3a1a', pop=0.25, mouth_z=mz - 0.04,
         mouth_w=0.7, mouth_h=0.5, mouth_d=0.45, mouth_in=-0.2, blush_dx=1.9, blush_dz=-0.9)
    body = make_body(rig, mb)

    def digger(rig_, side, sx, sh, hx):
        c = MB().add(sphere(1, 16, 8), PINK, scale=(0.07, 0.04, 0.08))
        for k in range(3):
            c.add(cone(0.015, 0.05, 6), M('Mossmole_Claw', '#fff1d6'), loc=(sx * 0.05, -0.01, -0.03 + 0.03 * k), rot=(0, R(sx * 90), 0))
        return c.obj(f'Mossmole_Hand_{side}', sh, (hx, 0, 0))
    arms(rig, body, r * 0.85, z0 + 0.17, length=0.09, r_arm=0.035, r_hand=0.07, tilt=35, arm_mat=FUR, hand_mat=PINK, thumb=False, segs=10, hand=digger)
    feet(rig, body, 0.13, 0.05, foot=(0.07, 0.09, 0.035), mat=PINK, toe=0.04)
    return done(rig, 'mossmole', 0.7, hop=0.2)


def build_all(only=()):
    bad = []
    for k, _, _ in SPECIES:
        if only and k not in only:
            continue
        try:
            globals()[k]()
        except (Exception, SystemExit) as e:
            print('FAILED', k, e, flush=True)
            bad.append(k)
    if bad:
        raise SystemExit('glitchlings failed: ' + ', '.join(bad))
