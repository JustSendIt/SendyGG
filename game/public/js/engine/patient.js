// Nobody waits for a shader. The graphics chip takes 10 to 400 ms to make one, and three.js asks for it at the moment something
// new is drawn: the picture stands still until it's there. In a world that's still filling up that was one freeze after the
// other (6.4 s of a first visit's first 45). In a patient picture, what has no shader yet is left out, and what gets another
// one keeps the one it had, until the chip says it's done. And whatever joins the scene has its shader asked for ahead, a few
// at a time between two pictures, so by the time you look at it it's mostly there.
//
//   const P = patienceOf(renderer)     its own (made by engine/keepshaders.js, which asks it with every draw)
//   P.picture(paint)                   a picture that waits for nothing. All others wait, as ever: a photo, a stand-in drawn once
//   P.meet(o)                          something has joined the scene (engine/lean.js hears of it)
//   P.look(scene)                      all that has joined one that isn't drawn yet
//   P.ahead(scene, camera, target)     between two pictures
//   P.ask(some, scene, camera, target) the shaders of these at once, whether they're in the scene or not
//   await P.whole(ms)                  until a picture has come out with nothing left out, or that long

/**
 * What of a thing, besides its material, its shader is made by (getParameters()): from the third bit on what three.js looks
 * out for with every draw (setProgram()), in the first two what it only takes in when it asks anyway.
 */
export function kindOf(o, geo, m) {
  const { normal, tangent, color, uv } = geo.attributes, { position: p, normal: n, color: c } = geo.morphAttributes, most = p ?? n ?? c;
  let k = (normal ? 0 : 1) + (o.isPoints && uv ? 2 : 0);
  if (o.isInstancedMesh) k += 4 + (o.instanceColor !== null ? 8 : 0) + (o.morphTexture !== null ? 16 : 0);
  else if (o.isBatchedMesh) k += 32 + (o._colorsTexture !== null ? 64 : 0);
  else if (o.isSkinnedMesh) k += 128;
  if (color?.itemSize === 4 && m.vertexColors === true) k += 256;
  if (tangent && (m.normalMap || m.anisotropy > 0)) k += 512;
  return most ? k + (p ? 1024 : 0) + (n ? 2048 : 0) + (c ? 4096 : 0) + most.length * 32768 : k;
}
/** Thrown when a shader is asked for that isn't there yet, before three.js has touched anything. */
export const LATER = Symbol("its shader isn't there yet");
const MOST = 4; // ms of a picture for new shaders: asking for them, and taking in what the chip has done
const AT_ONCE = 8; // being made at a time, of those asked for ahead (what's in view goes first: it asks by itself)
const STUCK = 6000; // ms: a chip that hasn't said a word about one by then is waited for, as three.js would

const now = () => performance.now(), all = new WeakMap();
// (a renderer that isn't asked: whatever it draws waits, as ever)
const NONE = { on: false, left: 0, dark: 0, old: 0, pics: 0, missed: 0, eager: false, pending: 0, queued: 0, busy: 0, picture: (paint) => paint(), meet() {}, look() {}, ahead: () => 0, whole: async () => true };
export const patienceOf = (r) => all.get(r) ?? NONE;

/** The shaders these things are drawn with, onto `target`: asked for at once, and waited for (`ms` at most) while the page goes on. */
export async function shadersFor(r, things, camera, target = null, ms = 2500) {
  const was = r.getRenderTarget(), mats = new Set(things.flatMap((o) => o.material));
  r.setRenderTarget(target);
  r.compile({ traverse: (fn) => things.forEach(fn), traverseVisible() {} }, camera);
  r.setRenderTarget(was);
  const there = () => [...mats].every((m) => r.properties.get(m).currentProgram?.isReady() !== false);
  for (const end = now() + ms; !there() && now() < end; ) await new Promise((ok) => setTimeout(ok, 4));
}

/** A renderer's own, made once: by engine/keepshaders.js, which knows what to do when a shader isn't there. */
export function patience(r) {
  const waits = new Set(), queue = [], lights = new Set(), asked = new WeakMap(), pending = new Set(), met = new WeakSet();
  let list = null, pic = 0, spent = 0, most = MOST;

  /** Whether the chip has made it (asked once a picture: both eyes get the same answer). */
  function there(p) {
    if (p.pic === pic) return p.is;
    p.pic = pic;
    return (p.is = p.isReady() || now() - p.since > STUCK);
  }
  /** A shader just asked for: until it's used for the first time, whoever is patient doesn't get it before it's there. */
  function made(p) {
    if (p.late !== undefined) return;
    const takeIn = p.getUniforms;
    (p.late = true), (p.since = now()), (p.pic = -1), (p.is = false), pending.add(p);
    p.getUniforms = function () {
      if (P.on && !there(p)) throw LATER;
      (p.late = false), (p.getUniforms = takeIn), pending.delete(p);
      // (three.js would ask for its log each time, which takes as long again. Only one that didn't come out right has one to tell)
      const g = r.getContext(), bad = !r.debug.checkShaderErrors && g.getProgramParameter(p.program, g.LINK_STATUS) === false && !g.isContextLost();
      if (bad) r.debug.checkShaderErrors = true;
      try {
        return takeIn.call(p);
      } finally {
        if (bad) r.debug.checkShaderErrors = false;
      }
    };
  }
  /** Every shader three.js makes goes through its list of them (a new one when the chip has started again). */
  function listen() {
    if (list === r.info.programs || !r.info.programs) return;
    list = r.info.programs;
    pending.clear();
    for (const p of list) made(p);
    Object.defineProperty(list, "push", { configurable: true, writable: true, value: (...some) => (some.forEach(made), Array.prototype.push.apply(list, some)) });
  }
  const drawn = (o) => (o.isMesh || o.isLine || o.isPoints || o.isSprite) && o.material;
  const home = (o) => {
    while (o.parent) o = o.parent;
    return o.isScene === true;
  };
  const shines = (l) => {
    for (let o = l; o; o = o.parent) if (!o.visible) return false;
    return home(l);
  };
  /** Of a thing's materials, whether one hasn't been asked for yet, for its kind of thing. */
  function news(o) {
    let any = false;
    for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
      if (!m) continue;
      const kind = kindOf(o, o.geometry, m), kinds = asked.get(m), has = r.properties.get(m);
      if (kinds?.has(kind) || (has.kinds ? has.kinds.has(kind) : has.drew && has.of >> 2 === kind >> 2)) continue;
      (kinds ?? asked.set(m, new Set()).get(m)).add(kind), (any = true);
    }
    return any;
  }

  /** Shaders asked for. (three.js would go through the whole scene for its lights: here they're known) */
  function ask(some, scene, camera, target, draws = (fn) => fn()) {
    const lit = Object.create(scene, { traverseVisible: { value: (fn) => lights.forEach((l) => (home(l) ? shines(l) && fn(l) : lights.delete(l))) } });
    const was = r.getRenderTarget();
    listen();
    draws(() => {
      if (target) r.setRenderTarget(target);
      r.compile({ traverse: (fn) => some.forEach(fn), traverseVisible() {} }, camera, lit);
    });
    if (target) r.setRenderTarget(was);
  }

  const P = {
    /** In a patient picture right now. */
    on: false,
    /** Of the last picture: things left out (shadows on their own), and things drawn with the shader they had before. */
    left: 0, dark: 0, old: 0,
    /** How many patient pictures there have been; and what was left out of the last one aside. */
    pics: 0, missed: 0,
    /** This picture has had its share of new ones (one it always gets). */
    get full() {
      return spent > most;
    },
    /** A draw that may have brought a new one: how long it took. */
    took(ms) {
      spent += ms;
    },
    /** Left out of this picture. scene: null for a shadow. → false, for whoever draws more of the same (vr/thin.js) */
    leave(scene) {
      scene ? P.left++ : P.dark++;
      return false;
    },
    /** ms: for new shaders in it. aside: not the picture itself, but one that comes again by itself (the sky in the water). */
    picture(paint, { ms = P.eager ? 40 : MOST, aside = false } = {}) {
      if (P.on) return paint();
      const was = [P.left, P.dark, P.old];
      listen();
      pic++, (spent = 0), (most = ms), (P.on = true), (P.left = P.dark = P.old = 0);
      try {
        return paint();
      } finally {
        P.on = false;
        if (aside) (P.missed = P.left), ([P.left, P.dark, P.old] = was);
        else if ((P.pics++, !P.left && !P.dark)) for (const ok of [...waits]) ok(true);
      }
    },
    /** While nobody sees it yet (a loading screen is over it): more time for new shaders in each picture. */
    eager: true,
    meet(o) {
      met.add(o);
      if (o.isLight) lights.add(o);
      else if (drawn(o)) queue.push(o);
    },
    /** All that has joined a scene nobody draws yet (a place that's still going up). */
    look(scene) {
      scene.traverse((o) => met.has(o) || P.meet(o));
    },
    /**
     * A few of the shaders for what has joined since. target: what the scene is drawn onto (a shader is made for that).
     * draws(fn): how, where that isn't the plain way (a headset's: vr/draw.js).
     */
    ahead(scene, camera, target, draws) {
      if (!queue.length || P.on) return 0;
      listen();
      const busy = P.busy;
      if (busy >= AT_ONCE) return 0;
      const t = now(), some = [];
      // (what's gone again by now needs none. A tenth of a millisecond for the looking)
      while (queue.length && some.length < AT_ONCE - busy && now() - t < 1) {
        const o = queue.shift();
        if (home(o) && news(o)) some.push(o);
      }
      if (some.length) ask(some, scene, camera, target, draws);
      return some.length;
    },
    ask,
    whole(ms = 8000) {
      return new Promise((ok) => {
        const done = (is) => (waits.delete(done), clearTimeout(end), ok(is)), end = setTimeout(done, ms, false);
        waits.add(done);
      });
    },
    /** How many are being made. */
    get pending() {
      return pending.size;
    },
    get queued() {
      return queue.length;
    },
    /** How many of those the chip is still at. */
    get busy() {
      let n = 0;
      for (const p of pending) if (!(p.done ||= p.isReady())) n++;
      return n;
    },
  };
  listen(), all.set(r, P);
  return P;
}
