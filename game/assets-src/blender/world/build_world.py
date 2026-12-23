# The world factory: every landmark and prop of Sendy's Universe, built from game/assets-src/landmarks.json.
#
#   /Applications/Blender.app/Contents/MacOS/Blender -b --python game/assets-src/blender/world/build_world.py -- [--only id,id] [--props-only] [--places-only]
#
# Writes game/public/models/meta/place-<id>.glb and prop-<id>.glb, the world half of the manifest
# (models/meta/manifest.world.json) and the build record (assets-src/world-stats.json: triangles and bytes).
# Deterministic: the same JSON gives the same files. A landmark over its triangle budget is rebuilt without its rich grain, then its fine
# trims, then with fewer segments, until it fits.
import bpy, sys, os, json, math
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import toy
from toy import Builder, F, g2b, Q
from parts_arch import PARTS, tile, PH
import parts_sig, parts_more  # noqa: F401  (they register the signature props)

GAME = os.path.normpath(os.path.join(HERE, "..", "..", ".."))
SRC = os.path.join(GAME, "assets-src", "landmarks.json")
OUT = os.path.join(GAME, "public", "models", "meta")
MANIFEST = os.path.join(OUT, "manifest.world.json")
STATS = os.path.join(GAME, "assets-src", "world-stats.json")
BUDGET = {"place": 25000, "prop": 3000}
RESERVED = {"p", "at", "rot", "pitch", "roll", "s", "anim", "name", "note", "mirror"}


# ---------------------------------------------------------------- JSON-side primitives
def _prim(fn, *names):
    def wrap(B, f, **kw):
        return fn(f, (0, 0, 0), *[kw.pop(n) for n in names], **kw)
    return wrap

PARTS.update({
    "box": _prim(toy.box, "size", "c"), "blk": _prim(toy.blk, "size", "c"), "cyl": _prim(toy.cyl, "r", "h", "c"),
    "sph": _prim(toy.sph, "r", "c"), "dome": _prim(toy.dome, "r", "c"), "tor": _prim(toy.tor, "R", "r", "c"),
    "lathe": _prim(toy.lathe, "prof", "c"), "shape": _prim(toy.ext, "pts", "depth", "c"),
    "gemp": _prim(toy.gem, "r", "h", "c"),
    "tube": lambda B, f, pts, r, c, **kw: toy.tube(f, [tuple(p) for p in pts], r, c, **kw),
})


def place_parts(B, f, parts):
    for spec in parts:
        spec = dict(spec)
        p = spec["p"]
        if p not in PARTS:
            raise SystemExit("unknown part %r in %s" % (p, B.pid))
        ats = spec.get("at", [0, 0, 0])
        ats = ats if ats and isinstance(ats[0], (list, tuple)) else [ats]
        rots = spec.get("rot", 0)
        rots = rots if isinstance(rots, list) else [rots] * len(ats)
        mirror = spec.get("mirror", False)
        kw = {k: v for k, v in spec.items() if k not in RESERVED}
        if "parts" in kw and p == "group":
            pass
        for at, rot in zip(ats, rots):
            for sx in ((1, -1) if mirror else (1,)):
                a = (at[0] * sx, at[1], at[2])
                g = f.sub(a, yaw=rot * sx, pitch=spec.get("pitch", 0), roll=spec.get("roll", 0) * sx, s=spec.get("s", 1))
                if "anim" in spec:
                    an = spec["anim"]
                    an = {"k": an} if isinstance(an, str) else dict(an)
                    g = B.pivot(g, spec.get("name", p[:1].upper() + p[1:]), an)
                PARTS[p](B, g, **{k: (tuple(v) if isinstance(v, list) and k in ("size", "sc") else v) for k, v in kw.items()})


def bbox_g(objs):
    """The evaluated bounds of the built objects, in glTF axes."""
    dg = bpy.context.evaluated_depsgraph_get()
    lo = [1e9] * 3; hi = [-1e9] * 3
    for ob in objs:
        ev = ob.evaluated_get(dg)
        me = ev.to_mesh()
        mw = ob.matrix_world
        for v in me.vertices:
            g = toy.b2g(mw @ v.co)
            for k in range(3):
                lo[k] = min(lo[k], g[k]); hi[k] = max(hi[k], g[k])
        ev.to_mesh_clear()
    return lo, hi


def build(pid, spec, kind, data):
    seg, fine, rich = 1.0, True, True
    while True:
        toy.reset()
        Q["seg"] = seg; Q["fine"] = fine; Q["rich"] = rich
        bpy.context.scene.render.fps = toy.FPS
        B = Builder(pid, kind)
        reg = spec.get("region")
        B.style = dict(data.get("styles", {}).get(reg, {}))
        B.style.update(spec.get("style", {}))
        B.region = reg
        B.walls = {}
        B.rings = []
        B.dress_bay = spec.get("dressBay", parts_more.BAY)   # (a building whose bays need to be narrower)
        base = B.f.sub((0, PH, 0)) if kind == "place" else B.f
        place_parts(B, base, spec["parts"])
        if kind == "place":
            if B.door is None:
                raise SystemExit("%s has no door" % pid)
            parts_more.cut_doorways(B)
            w, d = spec["footprint"]
            tile(B, B.f, w, d, reg, data["categories"][spec["category"]], B.door)
            parts_more.dress_bare(B)
            parts_more.bury_rings(B)
            parts_more.idle_kit(B, spec)
        path = os.path.join(OUT, ("place-" if kind == "place" else "prop-") + pid + ".glb")
        B._animate(); B._join()
        tri = B.tris()
        if tri <= BUDGET[kind] or seg <= 0.45:
            break
        print("BUDGET %s %d tris at seg %.2f%s%s: rebuilding" % (pid, tri, seg, "" if rich else " (no rich grain)", "" if fine else " (no fine trims)"), flush=True)
        if rich:
            rich = False               # first without the larger scale's grain: roof courses, architraves, quoins, brackets
        elif fine:
            fine = False               # then without the windows' sills and heads and the extra cornice steps
        else:
            seg, fine = round(seg - 0.15, 2), True
    lo, hi = bbox_g(B.objs)
    if kind == "place":
        parts_more.bake_ao(B)
    if B.door is not None: B.add_empty("Door", B.door)
    if B.emblem is not None: B.add_empty("Emblem", B.emblem)
    bpy.context.scene.name = "Idle"
    bpy.context.scene.frame_set(0)
    toy.export(path, bool(B.anims), B.doors)
    size = os.path.getsize(path)
    r3 = lambda v: round(v, 2)
    ent = {"file": os.path.basename(path), "height": r3(hi[1])}
    if kind == "place":
        ent = {"file": ent["file"], "footprint": spec["footprint"], "height": r3(hi[1]),
               "door": [r3(B.door[0]), r3(B.door[2])], "emblem": [r3(v) for v in B.emblem],
               "card": "img/meta/places/%s.png" % pid, "region": spec["region"], "category": spec["category"]}
        if B.doorway:
            ent["doorway"] = list(B.doorway)
    clips = (["Idle"] if B.anims else []) + (["DoorOpen"] if B.doors else [])
    if clips:
        ent["clips"] = clips
    stat = {"tris": tri, "bytes": size, "seg": seg, **({} if rich else {"rich": False}), **({} if fine else {"fine": False}), "bounds": [[r3(v) for v in lo], [r3(v) for v in hi]]}
    print("BUILT %s %s tris %d bytes %d h %.1f" % (kind, pid, tri, size, hi[1]), flush=True)
    return ent, stat


def main():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    only = None
    if "--only" in argv:
        only = set(argv[argv.index("--only") + 1].split(","))
    data = json.load(open(SRC))
    man = json.load(open(MANIFEST)) if os.path.exists(MANIFEST) else {"version": 1, "landmarks": {}, "props": {}}
    stats = json.load(open(STATS)) if os.path.exists(STATS) else {"landmarks": {}, "props": {}}
    os.makedirs(OUT, exist_ok=True)
    jobs = []
    if "--props-only" not in argv:
        jobs += [("place", k, v) for k, v in data["landmarks"].items()]
    if "--places-only" not in argv:
        jobs += [("prop", k, v) for k, v in data["props"].items()]
    for kind, pid, spec in jobs:
        if only and pid not in only:
            continue
        ent, stat = build(pid, spec, kind, data)
        key = "landmarks" if kind == "place" else "props"
        man[key][pid] = ent; stats[key][pid] = stat
    # keep the files in the JSON's order, and drop entries the JSON no longer has
    man = {"version": 1, "landmarks": {k: man["landmarks"][k] for k in data["landmarks"] if k in man["landmarks"]},
           "props": {k: man["props"][k] for k in data["props"] if k in man["props"]}}
    stats = {"landmarks": {k: stats["landmarks"][k] for k in data["landmarks"] if k in stats["landmarks"]},
             "props": {k: stats["props"][k] for k in data["props"] if k in stats["props"]}}
    for k in ("landmarks", "props"):
        stats[k + "Total"] = {"tris": sum(v["tris"] for v in stats[k].values()), "bytes": sum(v["bytes"] for v in stats[k].values()),
                              "maxTris": max([v["tris"] for v in stats[k].values()] or [0])}
    with open(MANIFEST, "w") as fh:
        json.dump(man, fh, indent=1); fh.write("\n")
    with open(STATS, "w") as fh:
        json.dump(stats, fh, indent=1); fh.write("\n")
    print("WORLD_OK", json.dumps({k: stats[k + "Total"] for k in ("landmarks", "props")}), flush=True)


if __name__ == "__main__":
    main()
