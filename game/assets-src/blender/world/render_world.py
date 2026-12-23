# Cards and contact sheets for the world set, on Sendy's video stage (scripts/sendy-3d.py in JustSendIt:
# ortho camera, key / fill / lime-rim / warm-rim area lights, view transform Standard), turned to a
# three-quarter view from the front right and a little above.
#
#   Blender -b --python render_world.py -- cards [--only id,id]          → public/img/meta/places/<id>.png (256 px, transparent)
#   Blender -b --python render_world.py -- sheet <region|props> <out.png>  → one picture: every landmark of the region at
#                                                                           one scale, a 1.8 m Sendy at each door, the turnaround still
import bpy, sys, os, json, math
import numpy as np
from mathutils import Vector, Matrix

HERE = os.path.dirname(os.path.abspath(__file__))
GAME = os.path.normpath(os.path.join(HERE, "..", "..", ".."))
MODELS = os.path.join(GAME, "public", "models", "meta")
CARDS = os.environ.get("WORLD_CARDS") or os.path.join(GAME, "public", "img", "meta", "places")
SENDY = os.path.expanduser("~/Desktop/Sendy3D/model/Sendy.glb")
STILL = os.path.expanduser("~/Desktop/Sendy3D/turnaround/three_quarter.png")
AZ, EL = float(os.environ.get("WORLD_AZ", 34.0)), 24.0            # the three-quarter view: degrees round to the right, and up
CARD_PX, CARD_RENDER = 256, 512
TILE_PX, SHEET_M = 400, 30.0   # a sheet tile: 400 px for 30 m (13.3 px a metre)


def stage(res):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene
    sc.render.engine = 'BLENDER_EEVEE_NEXT'
    sc.render.resolution_x = sc.render.resolution_y = res
    sc.render.resolution_percentage = 100
    sc.render.film_transparent = True
    sc.eevee.taa_render_samples = 24
    sc.view_settings.view_transform = 'Standard'; sc.view_settings.look = 'None'
    sc.view_settings.exposure = 0; sc.view_settings.gamma = 1
    sc.display_settings.display_device = 'sRGB'
    w = bpy.data.worlds.new('W'); sc.world = w; w.use_nodes = True
    bg = w.node_tree.nodes['Background']; bg.inputs[0].default_value = (0.03, 0.045, 0.02, 1); bg.inputs[1].default_value = 0.9
    R = Matrix.Rotation(math.radians(AZ), 4, 'Z') @ Matrix.Rotation(math.radians(-EL), 4, 'X')
    cd = bpy.data.cameras.new('Cam'); cd.type = 'ORTHO'; cd.ortho_scale = 8.0
    cd.clip_start = 0.1; cd.clip_end = 200
    cam = bpy.data.objects.new('Cam', cd); sc.collection.objects.link(cam); sc.camera = cam
    def aim(ob, loc):
        ob.location = loc
        ob.rotation_euler = (Vector((0, 0, 0)) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()
    aim(cam, R @ Vector((0, -40, 0)))
    for name, loc, energy, color, size in (('Key', (-4.5, -6, 5), 950, (1, 0.97, 0.9), 4), ('Fill', (5, -5, 0.5), 280, (0.75, 0.85, 1.0), 5),
                                           ('RimG', (3.5, 4.5, 3), 1000, (0.72, 1.0, 0.25), 3), ('RimL', (-4, 4, -1), 450, (1.0, 0.75, 0.35), 3)):
        ld = bpy.data.lights.new(name, 'AREA'); ld.energy = energy; ld.color = color; ld.size = size
        lo = bpy.data.objects.new(name, ld); sc.collection.objects.link(lo)
        aim(lo, R @ Vector(loc))
    return sc, cam


def load(path):
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=path)
    new = [o for o in bpy.data.objects if o not in before]
    roots = [o for o in new if o.parent is None]
    holder = bpy.data.objects.new("Holder", None); bpy.context.scene.collection.objects.link(holder)
    for r in roots:
        r.parent = holder
    return holder, new


def bounds(objs):
    bpy.context.view_layer.update()
    lo = Vector((1e9,) * 3); hi = Vector((-1e9,) * 3)
    for o in objs:
        if o.type != 'MESH': continue
        for c in o.bound_box:
            w = o.matrix_world @ Vector(c)
            lo = Vector(map(min, lo, w)); hi = Vector(map(max, hi, w))
    return lo, hi


def screen_extent(cam, objs):
    """The objects' extent across and up the camera's view, and their centre."""
    bpy.context.view_layer.update()
    inv = cam.matrix_world.inverted()
    xs, ys, pts = [], [], []
    for o in objs:
        if o.type != 'MESH': continue
        for c in o.bound_box:
            w = o.matrix_world @ Vector(c); v = inv @ w
            xs.append(v.x); ys.append(v.y); pts.append(w)
    return (min(xs), max(xs), min(ys), max(ys))


def render_px(path, sc):
    sc.render.image_settings.file_format = 'PNG'; sc.render.image_settings.color_mode = 'RGBA'
    sc.render.image_settings.color_depth = '16'
    sc.render.filepath = path
    bpy.ops.render.render(write_still=True)
    im = bpy.data.images.load(path, check_existing=False)
    w, h = im.size
    a = np.empty(w * h * 4, dtype=np.float32); im.pixels.foreach_get(a)
    bpy.data.images.remove(im)
    return a.reshape(h, w, 4)                      # bottom row first, linear, premultiplied


def to_srgb(c):
    c = np.clip(c, 0, 1)
    return np.where(c <= 0.0031308, c * 12.92, 1.055 * c ** (1 / 2.4) - 0.055)


def save(arr_lin_premul, path, sc):
    """Un-premultiply, to sRGB, 8-bit PNG (bottom row first as Blender keeps it)."""
    A = arr_lin_premul[..., 3:4]
    C = np.where(A > 1e-6, arr_lin_premul[..., :3] / np.maximum(A, 1e-6), 0)
    out = np.concatenate([to_srgb(C), np.clip(A, 0, 1)], -1).astype(np.float32)
    h, w = out.shape[:2]
    im = bpy.data.images.new(os.path.basename(path), w, h, alpha=True)
    im.colorspace_settings.name = 'sRGB'
    im.pixels.foreach_set(np.ascontiguousarray(out).ravel())
    s = sc.render.image_settings; s.file_format = 'PNG'; s.color_mode = 'RGBA'; s.color_depth = '8'; s.compression = 100
    os.makedirs(os.path.dirname(path), exist_ok=True)
    im.save_render(path, scene=sc)
    bpy.data.images.remove(im)


def card(pid, tmp):
    sc, cam = stage(CARD_RENDER)
    holder, objs = load(os.path.join(MODELS, "place-%s.glb" % pid))
    lo, hi = bounds(objs)
    size = max(hi.x - lo.x, hi.y - lo.y, hi.z - lo.z)
    k = 5.2 / size
    holder.scale = (k, k, k)
    bpy.context.view_layer.update()
    lo, hi = bounds(objs)
    holder.location = -(lo + hi) / 2
    x0, x1, y0, y1 = screen_extent(cam, objs)
    cam.data.ortho_scale = max(x1 - x0, y1 - y0) * 1.06
    cam.location = cam.location + cam.matrix_world.to_3x3() @ Vector(((x0 + x1) / 2, (y0 + y1) / 2, 0))
    px = render_px(os.path.join(tmp, "card-%s.png" % pid), sc)
    n = CARD_RENDER // CARD_PX
    small = px.reshape(CARD_PX, n, CARD_PX, n, 4).mean((1, 3))
    save(small, os.path.join(CARDS, pid + ".png"), sc)


def tile_render(path, tmp, sendy_at=None, scale=1.0, label=None):
    """One sheet tile at the sheet's fixed scale: the model at the frame's centre bottom."""
    sc, cam = stage(TILE_PX)
    holder, objs = load(path)
    k = 6.0 / SHEET_M * scale
    holder.scale = (k, k, k)
    bpy.context.view_layer.update()
    if sendy_at is not None:
        sh, sobjs = load(SENDY)
        for o in sobjs:
            if o.animation_data: o.animation_data_clear()
        bpy.context.view_layer.update()
        slo, shi = bounds(sobjs)
        ks = 1.8 / (shi.z - slo.z) * k
        sh.scale = (ks, ks, ks)
        bpy.context.view_layer.update()
        slo, shi = bounds(sobjs)
        dx, dz = sendy_at
        target = Vector((dx * k + 1.6 * k, -(dz * k) - 1.8 * k, 0.46 * k))
        sh.location = target - Vector(((slo.x + shi.x) / 2, (slo.y + shi.y) / 2, slo.z))
        objs = objs + sobjs
    cam.data.ortho_scale = 6.0
    # the ground point sits a fifth of the way up the frame
    cam.location = cam.location + cam.matrix_world.to_3x3() @ Vector((0, 6.0 * 0.3, 0))
    return render_px(os.path.join(tmp, "tile-%s.png" % os.path.basename(path)), sc), sc


def over(dst, src, x, y):
    """Premultiplied over, src placed with its bottom-left at (x, y) in dst (bottom row first)."""
    h, w = src.shape[:2]
    H, W = dst.shape[:2]
    if x >= W or y >= H: return
    w2, h2 = min(w, W - x), min(h, H - y)
    s = src[:h2, :w2]
    d = dst[y:y + h2, x:x + w2]
    d[...] = s + d * (1 - s[..., 3:4])


def sheet(region, out, tmp):
    man = json.load(open(os.path.join(MODELS, "manifest.world.json")))
    if region == "props":
        items = [(k, os.path.join(MODELS, v["file"]), None, 4.0) for k, v in man["props"].items()]
    else:
        items = [(k, os.path.join(MODELS, v["file"]), v["door"], 1.0) for k, v in man["landmarks"].items() if v.get("region") == region]
    cols = 6
    rows = (len(items) + cols - 1) // cols
    W = TILE_PX * (cols + 1); H = TILE_PX * rows
    canvas = np.zeros((H, W, 4), dtype=np.float32)
    bgc = np.array([0.0015, 0.001, 0.0043, 1.0], dtype=np.float32)   # #05030e, linear
    sc = None
    for i, (pid, path, door, scale) in enumerate(items):
        px, sc = tile_render(path, tmp, sendy_at=door, scale=scale)
        r, c = divmod(i, cols)
        over(canvas, px, TILE_PX * (c + 1), H - TILE_PX * (r + 1))
    # the turnaround still, top-left, for the style match
    im = bpy.data.images.load(STILL, check_existing=False)
    w, h = im.size
    a = np.empty(w * h * 4, dtype=np.float32); im.pixels.foreach_get(a); bpy.data.images.remove(im)
    a = a.reshape(h, w, 4)
    n = h // TILE_PX
    a = a[:n * TILE_PX, :n * TILE_PX].reshape(TILE_PX, n, TILE_PX, n, 4).mean((1, 3))
    a = np.concatenate([np.where(a[..., :3] <= 0.04045, a[..., :3] / 12.92, ((a[..., :3] + 0.055) / 1.055) ** 2.4) * a[..., 3:4], a[..., 3:4]], -1)
    over(canvas, a.astype(np.float32), 0, H - TILE_PX)
    full = canvas + bgc * (1 - canvas[..., 3:4])
    full[..., 3] = 1
    save(full, out, sc)
    print("SHEET", region, out, flush=True)


def montage(region, out):
    """The region's cards side by side on the night backdrop (a review aid)."""
    man = json.load(open(os.path.join(MODELS, "manifest.world.json")))
    ids = [k for k, v in man["landmarks"].items() if v.get("region") == region or region == "all"]
    cols = 6 if region != "all" else 12
    rows = (len(ids) + cols - 1) // cols
    canvas = np.zeros((rows * CARD_PX, cols * CARD_PX, 4), dtype=np.float32)
    for i, pid in enumerate(ids):
        im = bpy.data.images.load(os.path.join(CARDS, pid + ".png"), check_existing=False)
        a = np.empty(CARD_PX * CARD_PX * 4, dtype=np.float32); im.pixels.foreach_get(a); bpy.data.images.remove(im)
        a = a.reshape(CARD_PX, CARD_PX, 4)
        lin = np.where(a[..., :3] <= 0.04045, a[..., :3] / 12.92, ((a[..., :3] + 0.055) / 1.055) ** 2.4)
        a = np.concatenate([lin * a[..., 3:4], a[..., 3:4]], -1)
        r, c = divmod(i, cols)
        over(canvas, a, c * CARD_PX, (rows - 1 - r) * CARD_PX)
    bgc = np.array([0.006, 0.004, 0.016, 1.0], dtype=np.float32)
    full = canvas + bgc * (1 - canvas[..., 3:4]); full[..., 3] = 1
    sc = bpy.context.scene
    save(full, out, sc)
    print("MONTAGE", out, flush=True)


def main():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    tmp = os.path.join(os.environ.get("WORLD_TMP", "/tmp"), "world-render")
    os.makedirs(tmp, exist_ok=True)
    if argv[0] == "cards":
        man = json.load(open(os.path.join(MODELS, "manifest.world.json")))
        only = set(argv[argv.index("--only") + 1].split(",")) if "--only" in argv else None
        for pid in man["landmarks"]:
            if only and pid not in only: continue
            card(pid, tmp)
            print("CARD", pid, flush=True)
    elif argv[0] == "sheet":
        sheet(argv[1], argv[2], tmp)
    elif argv[0] == "montage":
        montage(argv[1], argv[2])


if __name__ == "__main__":
    main()
