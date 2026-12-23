# The sea's four talkers (UNIVERSE.md §4 "The sea", §7): original toys of meme archetypes, built the way the
# rest of the cast is (npcs.py: an egg body, big glossy eyes, brows, blush, mitten hands or flippers) with the
# synthwave neon as accents, each with a silhouette of its own. No real people and no one else's characters.
#   fren   Fren, a lifeguard sea turtle ("fren", "touch grass", "gm")
#   wen    Wen, an anglerfish who answers every "wen?" with the real timetable
#   anon   Anon, a masked octopus who keeps secrets secret
#   rekt   Rekt, a hermit crab in a cracked, taped-up shell who got rekt and bounced back
# Built with `build.py -- sea [only=<id>,<id>]`; records go where the cast's do, so chars-manifest.mjs lists them
# among the NPCs (its SEA list).
from toykit import *
from npcs import start, head_at, attach_set, eye_front_y, done, wag

SEA = ['fren', 'wen', 'anon', 'rekt']


def on_surface(c, n):
    """A matrix that lays a part's local Z along the unit normal n at point c."""
    q = Vector((0, 0, 1)).rotation_difference(Vector(n).normalized())
    return Matrix.Translation(Vector(c)) @ q.to_matrix().to_4x4()


# ---------------------------------------------------------------- Fren, the lifeguard turtle
def fren():
    rig, s = start('fren')
    skin, belly, dark = '#3fc58a', '#fff1c8', '#1d5a3c'
    SK = M('Fren_Skin', skin, rough=0.34); BE = M('Fren_Belly', belly, rough=0.45)
    SH = M('Fren_Shell', '#2b8a58', rough=0.3); PL = M('Fren_Plate', 'lime2', rough=0.35)
    z0, h, r = 0.14, 1.32, 0.56
    prof = hull(h, r, tip=1.0, tipv=0.95, belly=0.75, waist=0.42, shoulder=0.76)
    hf = lathe_surf(prof, z0)
    ez, edx, er = z0 + 0.92, 0.2, 0.17
    mz = z0 + 0.66
    mb = MB().add(hull_part(prof, 40, z0=z0), SK)
    mb.add(sphere(1, 28, 14), BE, loc=(0, hf(0, z0 + 0.36) + 0.2, z0 + 0.36), scale=(0.4, 0.24, 0.34))
    # the shell on his back: a dome of lime plates with a magenta neon rim
    sz, sy = z0 + 0.5, prof_r(prof, 0.42 * h) * 0.5
    A = (0.6, 0.48, 0.62)
    mb.add(sphere(1, 36, 18), SH, loc=(0, sy, sz), scale=A)
    plates = [(0.0, 0.0)] + [(R(52), R(30 + 60 * k)) for k in range(6)]
    for th, ph in plates:
        n = Vector((math.sin(th) * math.cos(ph) / A[0], math.cos(th) / A[1], math.sin(th) * math.sin(ph) / A[2])).normalized()
        p = Vector((A[0] * math.sin(th) * math.cos(ph), sy + A[1] * math.cos(th), sz + A[2] * math.sin(th) * math.sin(ph)))
        mb.add(cyl(0.15, 0.05, 6, bevel=0.02), PL, M=on_surface(p - n * 0.015, n))
    mb.add(torus(0.6, 0.03, 48, 8), neon('Magenta', 'magenta', 1.6), loc=(0, sy - 0.02, sz), rot=(R(90), 0, 0), scale=(1, 1, 1.03))
    # the lifeguard ring round his middle, red and white
    lz = z0 + 0.3
    lr = prof_r(prof, 0.3) + 0.06
    RED = M('Fren_Ring', '#ff4d5e', rough=0.35); WH = M('Fren_RingWhite', '#fff8f0', rough=0.35)
    for k in range(8):
        mb.add(torus(lr, 0.075, 8, 10, arc=2 * math.pi / 8, a0=k * 2 * math.pi / 8, caps=False), RED if k % 2 == 0 else WH, loc=(0, 0, lz))
    # sunglasses pushed up on his head
    gz = z0 + h - 0.16
    GL = M('Fren_Shades', '#1a1530', rough=0.12)
    for sx in (-1, 1):
        mb.add(cyl(0.11, 0.035, 20, bevel=0.012), GL, loc=(sx * 0.13, hf(sx * 0.13, gz) + 0.01, gz), rot=(R(62), 0, 0))
        mb.add(cyl(0.085, 0.01, 20), neon('Cyan', 'cyan', 1.4), loc=(sx * 0.13, hf(sx * 0.13, gz) - 0.012, gz - 0.012), rot=(R(62), 0, 0))
    mb.add(box(0.07, 0.03, 0.03, bevel=0.01), GL, loc=(0, hf(0, gz) - 0.04, gz + 0.02))
    face(rig, None, hf, ez, edx, er, dark=dark, pop=0.22, brow_tilt=-7, brow_dz=1.35,
         mouth_z=mz, mouth_w=1.1, mouth_h=0.6, mouth_d=0.5, mouth_in=0.05, blush_dx=1.75, blush_dz=-0.8)
    body = make_body(rig, mb)

    def flipper(rig_, side, sx, sh, hx):
        return MB().add(sphere(1, 18, 9), SK, rot=(0, R(sx * 20), 0), scale=(0.2, 0.06, 0.12)).obj(f'Fren_Hand_{side}', sh, (hx, 0, 0))
    arms(rig, body, prof_r(prof, 0.42 * h) * 0.9, z0 + 0.42 * h, length=0.3, r_arm=0.075, r_hand=0.13, tilt=40,
         arm_mat=SK, hand_mat=SK, hand=flipper)
    feet(rig, body, 0.2, 0.12, foot=(0.15, 0.22, 0.06), mat=M('Fren_Feet', '#35b07a', rough=0.35), toe=0.08, splay=16)
    ef = eye_front_y(hf, edx, ez, er, 0.22)
    attach_set(rig, body, (0, 0.02, head_at(prof, z0, 0.3)), 0.3, ef, ez, edx, sy + A[1], sz)
    expr = dict(EXPR)
    expr['neutral'] = dict(brow=-3, shut=0.15)
    return done(rig, 'fren', walk=1.1, hop=0.04, sway=1.4, expr=expr)


# ---------------------------------------------------------------- Wen, the anglerfish who answers every "wen?"
def wen():
    rig, s = start('wen')
    skin, belly, dark = '#3b2a8a', '#c9b8ff', '#140a36'
    SK = M('Wen_Skin', skin, rough=0.3); BE = M('Wen_Belly', belly, rough=0.4)
    z0, h, r = 0.16, 1.08, 0.64
    prof = hull(h, r, tip=1.0, tipv=0.97, belly=0.72, waist=0.46, shoulder=0.86)
    hf = lathe_surf(prof, z0)
    ez, edx, er = z0 + 0.78, 0.24, 0.17
    mz = z0 + 0.44
    mb = MB().add(hull_part(prof, 44, z0=z0), SK)
    mb.add(sphere(1, 28, 14), BE, loc=(0, hf(0, z0 + 0.28) + 0.22, z0 + 0.28), scale=(0.5, 0.26, 0.3))
    # soft cream teeth along the top of her big grin
    TE = M('Wen_Teeth', '#fff4dc', rough=0.25)
    for k in range(-3, 4):
        x = k * 0.075
        tz = mz + 0.13 - 0.012 * k * k
        mb.add(cone(0.032, 0.08, 8), TE, loc=(x, hf(x, tz) - 0.012, tz - 0.02), rot=(R(180), 0, 0))
    # a ring of clock ticks round her sides and back (the front is her face)
    tz = z0 + 0.5
    rr = prof_r(prof, 0.5 - 0.0) + 0.005
    for k in range(12):
        a = R(55 + 250 * k / 11)
        x, y = rr * math.sin(a), -rr * math.cos(a)
        big = k % 3 == 0
        mb.add(box(0.035, 0.035, 0.16 if big else 0.09, bevel=0.012), M('Wen_Tick', '#e8e0ff', rough=0.3), loc=(x, y, tz), rot=(0, 0, -a))
    # a tail fin and a dorsal fin
    FN = M('Wen_Fin', '#6a48c4', rough=0.35)
    mb.add(slab([(-0.3, 0.0), (0.3, 0.0), (0.0, 0.42)], 0.07, bevel=0.03, smooth=True), FN, loc=(0, prof_r(prof, 0.35) + 0.05, z0 + 0.36), rot=(R(-90), 0, 0))
    mb.add(slab([(-0.16, 0.0), (0.16, 0.0), (0.04, 0.3)], 0.05, bevel=0.02, smooth=True), FN, loc=(0, 0.28, z0 + h - 0.12), rot=(R(-40), R(90), 0))
    face(rig, None, hf, ez, edx, er, dark=dark, pop=0.24, brow_tilt=10, brow_dz=1.4,
         mouth_z=mz, mouth_w=1.6, mouth_h=0.72, mouth_d=0.55, mouth_in=0.05, blush_dx=1.85, blush_dz=-0.9)
    body = make_body(rig, mb)
    # the lure: a stalk curling up and forward from her head, a lime light on its end (it sways, more as she talks)
    pts = [Vector((0, -0.05 - 0.38 * (u ** 1.6), 0.5 * math.sin(u * math.pi * 0.62))) for u in [k / 8 for k in range(9)]]
    lure = MB().add(tube(pts, [0.035 - 0.0025 * k for k in range(9)], 10), FN)
    tip = pts[-1]
    lure.add(sphere(0.085, 20, 10), neon('Lime', 'lime2', 2.2), loc=(tip.x, tip.y - 0.04, tip.z - 0.04))
    lure.add(sphere(0.13, 16, 8), M('Glass_WenLure', '#d6ffb0', rough=0.05, alpha=0.3), loc=(tip.x, tip.y - 0.04, tip.z - 0.04))
    lob = lure.obj('Wen_Lure', body, (0, -0.05, z0 + h - 0.05))
    rig.add('Lure', lob)
    rig.hooks.append(wag('Lure', (1, 0, 0), 9, 2, {'Talk': 1.6, 'Cheer': 2.2, 'Walk': 1.3}))

    def fin(rig_, side, sx, sh, hx):
        return MB().add(sphere(1, 16, 8), FN, rot=(0, R(sx * 25), 0), scale=(0.17, 0.05, 0.11)).obj(f'Wen_Hand_{side}', sh, (hx, 0, 0))
    arms(rig, body, prof_r(prof, 0.4) * 0.9, z0 + 0.4, length=0.24, r_arm=0.07, r_hand=0.12, tilt=36,
         arm_mat=SK, hand_mat=FN, hand=fin)
    feet(rig, body, 0.22, 0.16, foot=(0.14, 0.18, 0.06), mat=FN, toe=0.03, splay=20)
    ef = eye_front_y(hf, edx, ez, er, 0.24)
    attach_set(rig, body, (0, 0.06, head_at(prof, z0, 0.34)), 0.34, ef, ez, edx, prof_r(prof, 0.55) * 0.95, z0 + 0.55)
    return done(rig, 'wen', walk=1.0, hop=0.05, sway=1.2)


# ---------------------------------------------------------------- Anon, the masked octopus
def anon():
    rig, s = start('anon')
    skin, under, dark = '#8a4fff', '#ff9ad5', '#24104a'
    SK = M('Anon_Skin', skin, rough=0.28); UN = M('Anon_Under', under, rough=0.4)
    SU = M('Anon_Sucker', 'lime2', rough=0.35)
    z0, h, r = 0.42, 1.24, 0.58
    prof = hull(h, r, tip=1.0, tipv=0.96, belly=0.5, waist=0.52, shoulder=0.82)
    hf = lathe_surf(prof, z0)
    ez, edx, er = z0 + 0.6, 0.22, 0.18
    mz = z0 + 0.36
    mb = MB().add(hull_part(prof, 40, z0=z0), SK)
    # the domino mask: a band round the head at the eyes, its ties fluttering behind
    MK = M('Anon_Mask', '#16101f', rough=0.25)
    rz = ez - z0
    rr = prof_r(prof, rz)
    band = [(prof_r(prof, rz - 0.12) + 0.012, ez - 0.12), (rr + 0.028, ez), (prof_r(prof, rz + 0.12) + 0.012, ez + 0.12)]
    mb.add(lathe(band, 44, caps=False), MK)
    for sx in (-1, 1):
        mb.add(sphere(1, 12, 6), MK, loc=(sx * 0.08, rr + 0.04, ez), scale=(0.07, 0.05, 0.06))
        mb.add(slab([(0.0, -0.05), (0.26, -0.09), (0.24, 0.03), (0.0, 0.05)], 0.02, bevel=0.008), MK, loc=(sx * 0.06, rr + 0.06, ez - 0.02), rot=(R(-90), R(sx * 30 + (0 if sx > 0 else 180)), 0))
    # tentacles: six curling out from under the head, lime suckers underneath
    for k in range(6):
        a = R(30 + 60 * k)
        ca, sa = math.cos(a), math.sin(a)
        pts = [Vector((ca * rr * t, sa * rr * t, z)) for t, z in ((0.45, z0 + 0.1), (0.75, 0.24), (1.05, 0.08), (1.3, 0.07), (1.42, 0.2), (1.32, 0.3))]
        mb.add(tube(pts, [0.13, 0.11, 0.085, 0.06, 0.045, 0.03], 10), SK)
        for t, z in ((0.95, 0.03), (1.18, 0.02)):
            mb.add(sphere(0.026, 8, 4), SU, loc=(ca * rr * t, sa * rr * t, z))
    mb.add(sphere(1, 28, 12), UN, loc=(0, 0, z0 + 0.04), scale=(rr * 0.7, rr * 0.7, 0.12))
    # the ink-drop pendant on a cord
    pz = z0 + 0.12
    mb.add(torus(prof_r(prof, 0.12) * 0.98, 0.012, 36, 6), MK, loc=(0, 0, pz + 0.02))
    dy = hf(0, pz) - 0.05
    mb.add(sphere(0.06, 16, 8), neon('Cyan', 'cyan', 1.8), loc=(0, dy, pz - 0.06))
    mb.add(cone(0.055, 0.1, 16), neon('Cyan', 'cyan', 1.8), loc=(0, dy, pz))
    face(rig, None, hf, ez, edx, er, dark=dark, pop=0.32, brow_tilt=-14, brow_dz=1.5,
         mouth_z=mz, mouth_w=0.6, mouth_h=0.4, mouth_d=0.4, mouth_in=0.05, blush_dx=1.7, blush_dz=-0.85)
    body = make_body(rig, mb)

    def tip(rig_, side, sx, sh, hx):
        pts = [Vector((0, 0, 0)), Vector((sx * 0.08, -0.02, -0.04)), Vector((sx * 0.1, -0.05, 0.05)), Vector((sx * 0.04, -0.04, 0.08))]
        return MB().add(tube(pts, [0.07, 0.055, 0.04, 0.025], 10), SK).obj(f'Anon_Hand_{side}', sh, (hx, 0, 0))
    arms(rig, body, rr * 0.9, z0 + 0.24, length=0.42, r_arm=0.07, r_hand=0.08, tilt=34, arm_mat=SK, hand_mat=SK, hand=tip)
    ef = eye_front_y(hf, edx, ez, er, 0.32)
    attach_set(rig, body, (0, 0.04, head_at(prof, z0, 0.3)), 0.3, ef, ez, edx, prof_r(prof, 0.5) * 0.95, z0 + 0.5)
    expr = dict(EXPR)
    expr['neutral'] = dict(brow=-4, lookX=0.35)            # sly: a side glance
    rig.extra['rest_shut'] = 0.1
    return done(rig, 'anon', walk=1.2, hop=0.06, sway=1.5, expr=expr)


# ---------------------------------------------------------------- Rekt, the hermit crab who bounced back
def rekt():
    rig, s = start('rekt')
    skin, claw, dark = '#ff7a4d', '#fff0d6', '#4a160a'
    SK = M('Rekt_Skin', skin, rough=0.32); CL = M('Rekt_Claw', claw, rough=0.35)
    z0, h, r = 0.3, 0.72, 0.42
    prof = hull(h, r, tip=1.0, tipv=0.95, belly=0.72, waist=0.45, shoulder=0.8)
    hf = lathe_surf(prof, z0)
    top = z0 + h
    ez, edx, er = top + 0.3, 0.16, 0.13
    fy = hf(edx, top - 0.05) - 0.02                      # the eye stalks' tops stand over the body's front
    front = lambda x, z: hf(x, z) if z < top - 0.06 else fy
    mz = z0 + 0.42
    mb = MB().add(hull_part(prof, 36, z0=z0), SK)
    mb.add(sphere(1, 24, 12), CL, loc=(0, hf(0, z0 + 0.22) + 0.16, z0 + 0.22), scale=(0.3, 0.2, 0.2))
    # the eye stalks
    for sx in (-1, 1):
        pts = [Vector((sx * edx * 0.8, hf(sx * edx * 0.8, top - 0.12) * 0.5, top - 0.12)), Vector((sx * edx, fy + 0.1, top + 0.1)), Vector((sx * edx, fy + er * 0.6, ez - er * 0.7))]
        mb.add(tube(pts, [0.06, 0.05, 0.045], 10), SK)
    # the shell on his back: a magenta-and-lilac spiral, a crack held by lime tape
    ax = Vector((0, 0.42, 0.9)).normalized()
    base = Vector((0, prof_r(prof, 0.35) * 0.55, z0 + 0.12))
    Mx = Matrix.Translation(base) @ Vector((0, 0, 1)).rotation_difference(ax).to_matrix().to_4x4()
    shell = [(0.5, 0.0), (0.56, 0.14), (0.52, 0.32), (0.42, 0.5), (0.3, 0.66), (0.18, 0.8), (0.07, 0.9), (0.0, 0.94)]
    lo, hi = split_prof(shell, 0.32)
    mid, hi2 = split_prof(hi, 0.66)
    MG = M('Rekt_Shell', 'magenta', rough=0.3); LI = M('Rekt_ShellLilac', '#c9a6ff', rough=0.3)
    mb.add(lathe(lo, 40), MG, M=Mx)
    mb.add(lathe(mid, 40, caps=False), LI, M=Mx)
    mb.add(lathe(hi2, 40, caps=False), MG, M=Mx)
    spiral = []
    for k in range(40):
        u = k / 39
        z = 0.06 + 0.84 * u
        rad = prof_r(shell, z) + 0.012
        a = u * 2.6 * 2 * math.pi
        spiral.append(Vector((rad * math.cos(a), rad * math.sin(a), z)))
    mb.add(tube(spiral, 0.028, 8), LI, M=Mx)
    crack = []
    for k in range(9):
        z = 0.12 + 0.07 * k
        rad = prof_r(shell, z) + 0.01
        a = R(25) + (0.12 if k % 2 else -0.12)
        crack.append(Vector((rad * math.cos(a), rad * math.sin(a), z)))
    mb.add(tube(crack, 0.02, 6), neon('Lime', 'lime2', 1.8), M=Mx)
    for z in (0.24, 0.45):
        rad = prof_r(shell, z) + 0.03
        mb.add(box(0.2, 0.025, 0.07, bevel=0.01), M('Rekt_Tape', '#f2f7d8', rough=0.6), M=Mx @ Matrix.Translation((rad * math.cos(R(25)), rad * math.sin(R(25)), z)) @ Matrix.Rotation(R(25), 4, 'Z'))
    # four little walking legs on the sides
    for sx in (-1, 1):
        for k, dz in enumerate((0.0, 0.12)):
            pts = [Vector((sx * 0.3, 0.05 + 0.08 * k, z0 + 0.15 - dz)), Vector((sx * 0.5, 0.08 * k, z0 + 0.1 - dz)), Vector((sx * 0.58, 0.08 * k - 0.02, 0.02))]
            mb.add(tube(pts, [0.04, 0.032, 0.02], 8), SK)
    face(rig, None, front, ez, edx, er, dark=dark, pop=0.2, brow_tilt=-12, brow_dz=1.45, brow_len=0.9,
         mouth_z=mz, mouth_w=0.85, mouth_h=0.6, mouth_d=0.5, mouth_in=0.05, blush_dx=1.9, blush_dz=-2.4)
    body = make_body(rig, mb)

    def pincer(rig_, side, sx, sh, hx):
        p = MB().add(sphere(1, 18, 9), CL, loc=(sx * 0.02, 0, 0.06), scale=(0.2, 0.14, 0.12))
        p.add(sphere(1, 14, 7), CL, loc=(sx * 0.1, -0.02, -0.08), rot=(0, R(sx * 20), 0), scale=(0.15, 0.1, 0.07))
        p.add(cone(0.05, 0.12, 10), CL, loc=(sx * 0.2, 0, 0.1), rot=(0, R(sx * 70), 0))
        if side == 'L':
            p.add(box(0.06, 0.15, 0.1, bevel=0.02), M('Rekt_Bandage', '#ffffff', rough=0.7), loc=(sx * 0.03, 0, 0.0))
        return p.obj(f'Rekt_Hand_{side}', sh, (hx, 0, 0))
    arms(rig, body, prof_r(prof, 0.4) * 0.92, z0 + 0.36, length=0.34, r_arm=0.07, r_hand=0.15, tilt=30,
         arm_mat=SK, hand_mat=CL, hand=pincer)
    feet(rig, body, 0.18, 0.3, foot=(0.07, 0.1, 0.05), mat=SK, toe=0.02, leg=0.045, leg_mat=SK, splay=20)
    ef = front(edx, ez) - 0.01
    attach_set(rig, body, (0, fy + 0.1, ez + er + 0.08), 0.24, ef, ez, edx, prof_r(prof, 0.5) + 0.12, z0 + 0.45)
    expr = dict(EXPR)
    expr['neutral'] = dict(brow=-6, mouthW=1.05)          # determined
    return done(rig, 'rekt', walk=0.6, hop=0.05, sway=0.8, expr=expr)


def build_all(only=()):
    bad = []
    for k in SEA:
        if only and k not in only:
            continue
        try:
            globals()[k]()
        except (Exception, SystemExit) as e:
            import traceback
            traceback.print_exc()
            print('FAILED', k, e, flush=True)
            bad.append(k)
    if bad:
        raise SystemExit('sea folk failed: ' + ', '.join(bad))
