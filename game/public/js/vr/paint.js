// The page, painted. A headset can't show a web page inside a 3D world, so in VR the game's own HUD, menus and cards are
// read off the page (their boxes, colors, words, pictures) and drawn to canvases for the screen in front of you
// (screen.js) and the names over people (floats.js). Not a browser: the parts of CSS these pages use, in the order a
// browser stacks them, a few milliseconds at a time (scan() is a generator) so the headset never waits for it.
const CLEAR = /^(transparent|rgba\(\d+, \d+, \d+, 0\)|color\(srgb [^/]+\/ 0\))$/;
const num = (s) => parseFloat(s) || 0;
/** Splits at the commas (or spaces) that aren't inside brackets. */
export function split(s, sep = ",") {
  const out = [];
  let d = 0, a = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === "(") d++;
    else if (c === ")") d--;
    else if (c === sep && !d) out.push(s.slice(a, i).trim()), (a = i + 1);
  }
  out.push(s.slice(a).trim());
  return out.filter(Boolean);
}
const COLOR = /^(rgba?\([^)]*\)|color\([^)]*\)|#[0-9a-f]+|[a-z]+)/i;
/** "circle at 30% 20%, red 0, blue 40% 60%" → its color stops as [color, 0 … 1 or null], over a line `len` px long. */
export function stops(parts, len) {
  const out = [];
  for (const p of parts) {
    const c = p.match(COLOR)?.[0];
    if (!c) continue;
    const at = p.slice(c.length).trim().split(/\s+/).filter(Boolean).map((x) => (x.endsWith("%") ? num(x) / 100 : x.endsWith("deg") ? num(x) / 360 : x.endsWith("turn") ? num(x) : num(x) / (len || 1)));
    if (!at.length) out.push([c, null]);
    for (const k of at) out.push([c, k]);
  }
  if (!out.length) return out;
  if (out[0][1] == null) out[0][1] = 0;
  if (out.at(-1)[1] == null) out.at(-1)[1] = 1;
  for (let i = 1; i < out.length; i++) {
    if (out[i][1] != null) continue;
    let j = i;
    while (out[j][1] == null) j++;
    const a = out[i - 1][1], b = out[j][1];
    for (let k = i; k < j; k++) out[k][1] = a + ((b - a) * (k - i + 1)) / (j - i + 1);
  }
  for (let i = 1; i < out.length; i++) out[i][1] = Math.max(out[i][1], out[i - 1][1]);
  return out;
}
const SIDES = { "to top": 0, "to right": 90, "to bottom": 180, "to left": 270 };
const place = (s, of) => (s.endsWith("%") ? (num(s) / 100) * of : s === "center" ? of / 2 : s === "left" || s === "top" ? 0 : s === "right" || s === "bottom" ? of : num(s));

/** A CSS gradient over a w × h box at (x, y), as { style, tx }: what to fill with, and an ellipse's own transform. */
export function gradient(ctx, css, x, y, w, h) {
  const m = css.match(/^(repeating-)?(linear|radial|conic)-gradient\((.*)\)$/s);
  if (!m) return null;
  let parts = split(m[3]), g = null, tx = null, list;
  const add = (L) => {
    if (m[1] && L.length > 1) {
      const span = L.at(-1)[1] - L[0][1], base = L.slice();
      if (span > 0.004) for (let k = 1; k * span < 1 && k < 80; k++) for (const [c, at] of base) L.push([c, at + k * span]);
    }
    for (const [c, at] of L) if (at >= 0 && at <= 1) g.addColorStop(at, c);
    if (L.length && L[0][1] > 1) g.addColorStop(1, L[0][0]);
    return g;
  };
  if (m[2] === "linear") {
    let deg = 180;
    const head = parts[0];
    if (/deg$|turn$|rad$/.test(head)) (deg = head.endsWith("turn") ? num(head) * 360 : head.endsWith("rad") && !head.endsWith("grad") ? (num(head) * 180) / Math.PI : num(head)), (parts = parts.slice(1));
    else if (head.startsWith("to ")) {
      deg = SIDES[head] ?? (Math.atan2(head.includes("right") ? h : -h, head.includes("top") ? w : -w) * 180) / Math.PI;
      parts = parts.slice(1);
    }
    const a = (deg * Math.PI) / 180, s = Math.sin(a), c = -Math.cos(a), len = Math.abs(w * s) + Math.abs(h * c), cx = x + w / 2, cy = y + h / 2;
    g = ctx.createLinearGradient(cx - (s * len) / 2, cy - (c * len) / 2, cx + (s * len) / 2, cy + (c * len) / 2);
    list = stops(parts, len);
  } else if (m[2] === "radial") {
    let head = COLOR.test(parts[0]) && !/^(circle|ellipse|closest|farthest|at)\b/.test(parts[0]) && !/^[\d.]/.test(parts[0]) ? "" : parts[0];
    if (head) parts = parts.slice(1);
    const [shape, at] = head.split(/\bat\b/).map((q) => q.trim()), p = (at ?? "50% 50%").split(/\s+/);
    const cx = place(p[0], w), cy = place(p[1] ?? "50%", h), size = shape.replace(/circle|ellipse/g, "").trim();
    const fx = Math.max(cx, w - cx), fy = Math.max(cy, h - cy), nx = Math.min(cx, w - cx), ny = Math.min(cy, h - cy), round = /circle/.test(shape) || /^[\d.]+px$/.test(size);
    let rx, ry;
    if (/^[\d.]/.test(size)) {
      const q = size.split(/\s+/);
      (rx = place(q[0], w)), (ry = q[1] ? place(q[1], h) : rx);
    } else if (size === "closest-side") round ? (rx = ry = Math.min(nx, ny)) : ((rx = nx), (ry = ny));
    else if (size === "farthest-side") round ? (rx = ry = Math.max(fx, fy)) : ((rx = fx), (ry = fy));
    else round ? (rx = ry = Math.hypot(fx, fy)) : ((rx = fx * Math.SQRT2), (ry = fy * Math.SQRT2));
    (rx = Math.max(0.01, rx)), (ry = Math.max(0.01, ry));
    g = ctx.createRadialGradient(0, 0, 0, 0, 0, rx);
    tx = [1, 0, 0, ry / rx, x + cx, y + cy];
    list = stops(parts, rx);
  } else {
    let from = 0, cx = w / 2, cy = h / 2;
    if (/^(from|at)\b/.test(parts[0])) {
      const f = parts[0].match(/from\s+(-?[\d.]+)(deg|turn)/), p = parts[0].match(/at\s+(\S+)\s+(\S+)/);
      if (f) from = f[2] === "turn" ? +f[1] * 360 : +f[1];
      if (p) (cx = place(p[1], w)), (cy = place(p[2], h));
      parts = parts.slice(1);
    }
    g = ctx.createConicGradient(((from - 90) * Math.PI) / 180, x + cx, y + cy);
    list = stops(parts, 1);
  }
  return list.length ? { style: add(list), tx } : null;
}

/** "0px 4px 12px rgb(…)" or "rgb(…) 0px 4px 12px 2px inset" → [{ c, x, y, blur, spread, inset }]. */
export const shadows = (css) =>
  !css || css === "none"
    ? []
    : split(css).map((s) => {
        const c = split(s, " "), n = c.filter((q) => /^-?[\d.]+(px)?$/.test(q)).map(num);
        return { c: c.find((q) => !/^-?[\d.]+(px)?$/.test(q) && q !== "inset") ?? "#000", x: n[0] || 0, y: n[1] || 0, blur: n[2] || 0, spread: n[3] || 0, inset: c.includes("inset") };
      });

const hash = (s) => {
  let k = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) k = Math.imul(k ^ s.charCodeAt(i), 0x01000193);
  return k >>> 0;
};
const pics = new Map(); // address → Image
let news = 0; // (bumped as a picture lands)
const asked = new WeakSet(); // the page's own pictures we wait for
function pic(url) {
  let i = pics.get(url);
  if (!i) {
    i = new Image();
    i.decoding = "async";
    i.onload = () => news++;
    i.src = url;
    pics.set(url, i);
    if (pics.size > 240) pics.delete(pics.keys().next().value);
  }
  return i.complete && i.naturalWidth ? i : null;
}
const CASE = { uppercase: (s) => s.toUpperCase(), lowercase: (s) => s.toLowerCase(), capitalize: (s) => s.replace(/(^|\s)\S/g, (c) => c.toUpperCase()) };
/** Which side of a card a transform shows: 1, or -1 once it's turned past its edge (rotateY, rotateX). */
export const turned = (t) => {
  const m = /^matrix3d\(([^)]+)\)/.exec(t ?? "")?.[1].split(",").map(Number);
  return m && m[10] < 0 ? -1 : 1;
};
/** A pseudo element's content as words: its strings, and the attributes it reads. */
export const spoken = (content, attr) => (content.match(/"(?:[^"\\]|\\.)*"|attr\([^)]*\)/g) ?? []).map((p) => (p[0] === '"' ? p.slice(1, -1).replace(/\\(.)/g, "$1") : attr(p.slice(5, -1).trim().split(/[\s,]/)[0]))).join("");
let meter = null; // (measures a mark's words)
const lines = new WeakMap(); // text node → { key, list: [{ s, x, y, w, h } from its box's corner] }
const range = typeof document === "undefined" ? null : document.createRange();

/** A text node's words, line by line, where the page has them. */
function linesOf(node, box) {
  const text = node.data, key = `${text}|${box.width | 0}|${box.height | 0}`, had = lines.get(node);
  if (had?.key === key) return had.list;
  range.selectNodeContents(node);
  const rs = range.getClientRects(), list = [];
  const add = (s, r) => (s = s.replace(/\s+/g, " ")).trim() && r.width > 0 && list.push({ s: s.replace(/^ | $/g, ""), x: r.left - box.left, y: r.top - box.top, w: r.width, h: r.height });
  if (rs.length === 1) {
    // (a space in front of the words is in their box: they begin after it)
    const a = text.search(/\S/);
    if (a > 0) range.setStart(node, a);
    add(text, a > 0 ? range.getBoundingClientRect() : rs[0]);
  } else if (rs.length) {
    // more than one line: word by word, a new line where the words drop
    let a = -1, top = 0, last = null, l = 0, r = 0;
    const flush = (to) => a >= 0 && last && add(text.slice(a, to), { left: l, top, width: r - l, height: last.height });
    const re = /\S+/g;
    let m;
    while ((m = re.exec(text))) {
      range.setStart(node, m.index), range.setEnd(node, m.index + m[0].length);
      const q = range.getBoundingClientRect();
      if (a < 0 || Math.abs(q.top - top) > q.height * 0.5) flush(m.index), (a = m.index), (top = q.top), (l = q.left), (r = q.right);
      last = q;
      r = Math.max(r, q.right);
    }
    flush(text.length);
  }
  lines.set(node, { key, list });
  return list;
}

const GEO = { path: (e) => e.getAttribute("d"), circle: 1, ellipse: 1, rect: 1, line: 1, polyline: 1, polygon: 1 };
function shape(e) {
  const p = new Path2D(), n = (k) => num(e.getAttribute(k)), t = e.tagName.toLowerCase();
  if (t === "path") return new Path2D(e.getAttribute("d") ?? "");
  if (t === "circle") p.arc(n("cx"), n("cy"), n("r"), 0, 7);
  else if (t === "ellipse") p.ellipse(n("cx"), n("cy"), n("rx"), n("ry"), 0, 0, 7);
  else if (t === "rect") p.roundRect(n("x"), n("y"), n("width"), n("height"), n("rx"));
  else if (t === "line") p.moveTo(n("x1"), n("y1")), p.lineTo(n("x2"), n("y2"));
  else {
    const v = (e.getAttribute("points") ?? "").trim().split(/[\s,]+/).map(Number);
    for (let i = 0; i + 1 < v.length; i += 2) i ? p.lineTo(v[i], v[i + 1]) : p.moveTo(v[i], v[i + 1]);
    if (t === "polygon") p.closePath();
  }
  return p;
}

/**
 * A painter of a page or a part of it. scan(root, rules) is a generator that yields between elements (run it on until your
 * time is up); its value is the list of what to draw, in order, each { x, y, w, h, sig, draw(ctx) } (pad: how much of its
 * box is only its shadow's room): replay it on any canvas with paint(). rules: skip(el): left out, with all it holds;
 * clear(el): only what it holds is drawn, not its own box; solid: the root is as good as there, however far it has faded in.
 */
const PICTURE = /^(IMG|VIDEO|CANVAS)$/;
const never = () => false;
export function createPainter() {
  const art = new Map(); // the page's own canvases → { c: a copy, n: how many times it's been taken, t: when, every: ms }
  const layer = (z = 0) => ({ z, neg: [], flow: [], zero: [], pos: [] });
  const flat = (L, out) => {
    for (const k of L.neg.sort((a, b) => a.z - b.z)) flat(k, out);
    for (const o of L.flow) o.flow ? flat(o, out) : out.push(o);
    for (const k of L.zero) flat(k, out);
    for (const k of L.pos.sort((a, b) => a.z - b.z)) flat(k, out);
    return out;
  };

  function* walk(el, L, ctx, S) {
    const { rules } = S;
    if (rules.skip(el)) return;
    const cs = getComputedStyle(el);
    if (cs.display === "none") return;
    const op = S.a * (el === rules.solid ? 1 : num(cs.opacity === "" ? "1" : cs.opacity));
    if (op < 0.02) return;
    // (a card that turns over: only the side that faces you)
    const face = (S.face ?? 1) * turned(cs.transform);
    if (face < 0 && cs.backfaceVisibility === "hidden") return;
    const fixed = cs.position === "fixed", b = el.getBoundingClientRect(), W = innerWidth, H = innerHeight;
    let clip = fixed ? null : S.clip;
    const off = b.right < 0 || b.bottom < 0 || b.left > W || b.top > H || (clip && (b.right < clip.x || b.left > clip.x + clip.w || b.bottom < clip.y || b.top > clip.y + clip.h));
    const hides = cs.overflowX !== "visible" || cs.overflowY !== "visible";
    if ((off && (hides || !el.firstElementChild)) || (hides && (b.width < 1 || b.height < 1))) return;
    // its layer, as a browser stacks: a z-index is a layer of its own in the nearest one, the rest paint in turn
    const set = cs.position !== "static", z = cs.zIndex;
    let mine = L, home = ctx;
    if (set && z !== "auto") {
      mine = home = layer(num(z));
      (num(z) < 0 ? ctx.neg : num(z) > 0 ? ctx.pos : ctx.zero).push(mine);
    } else if (set || cs.transform !== "none" || (cs.opacity !== "1" && cs.opacity !== "")) {
      mine = layer();
      ctx.zero.push(mine);
      if (!set || cs.transform !== "none") home = mine;
    }
    const seen = cs.visibility === "visible", tag = el.tagName, k = el.offsetWidth ? b.width / el.offsetWidth : 1;
    const put = (o) => {
      o.a = op;
      o.clip = clip;
      o.filter = S.filter;
      o.sig = hash(`${o.sig}|${Math.round(o.x * 2)},${Math.round(o.y * 2)},${Math.round(o.w)},${Math.round(o.h)}|${op.toFixed(2)}|${clip ? `${clip.x | 0},${clip.y | 0},${clip.w | 0},${clip.h | 0}` : ""}|${S.filter}`);
      if (o.art) (o.base = o.sig), (o.sig = fresh(o));
      mine.flow.push(o);
    };
    const S2 = { a: op, clip, filter: S.filter, face, rules };
    if (cs.filter !== "none" && !/blur|url/.test(cs.filter)) S2.filter = S.filter === "none" ? cs.filter : `${S.filter} ${cs.filter}`;
    const masked = cs.maskImage && cs.maskImage !== "none" && b.width * b.height > W * H * 0.4; // (a wide veil with a hole: left out)
    if (seen && !masked && !off && b.width > 0.5 && b.height > 0.5) {
      // turned (an arrow, a dial): its own box and words, about its middle
      const M = cs.transform !== "none" ? cs.transform.match(/matrix\(([^)]+)\)/) : null, q = M ? M[1].split(",").map(Number) : null;
      const rot = q && Math.abs(q[1]) > 0.02 ? Math.atan2(q[1], q[0]) : 0;
      if (rot && el.offsetWidth) {
        const w = el.offsetWidth, h = el.offsetHeight, x = -w / 2, y = -h / 2, cx = (b.left + b.right) / 2, cy = (b.top + b.bottom) / 2, box = boxOf(cs, w, h, 1), text = el.childElementCount ? "" : el.textContent.trim();
        const font = text && fontOf(cs, 1), color = cs.color;
        put({ x: b.left, y: b.top, w: b.width, h: b.height, sig: `r${rot.toFixed(2)}${box?.sig}${text}${color}`, draw: (c) => {
          c.translate(cx, cy), c.rotate(rot);
          box?.draw(c, x, y, w, h);
          if (text) (c.font = font), (c.fillStyle = color), (c.textAlign = "center"), (c.textBaseline = "middle"), c.fillText(text, 0, 0);
        } });
        // (a picture that sways: the logo, a hat)
        if (PICTURE.test(tag)) own(el, tag, cs, { left: x, top: y, width: w, height: h }, 1, (o) => put({ ...o, x: b.left, y: b.top, w: b.width, h: b.height, sig: `${o.sig}r${rot.toFixed(2)}`, draw: (c) => (c.translate(cx, cy), c.rotate(rot), o.draw(c)) }));
        if (!el.childElementCount) return;
      } else {
        const box = rules.clear(el) || (cs.maskImage && cs.maskImage !== "none") ? null : boxOf(cs, b.width, b.height, k);
        if (box) put({ x: b.left - box.pad, y: b.top - box.pad, w: b.width + box.pad * 2, h: b.height + box.pad * 2, pad: box.pad, sig: box.sig, draw: (c) => box.draw(c, b.left, b.top, b.width, b.height) });
      }
      S2.filter !== S.filter && (S = { ...S, filter: S2.filter });
      own(el, tag, cs, b, k, put);
      for (const w of ["::before", "::after"]) pseudo(el, w, b, k, put, cs);
    }
    if (hides) {
      const r = num(cs.borderTopLeftRadius) * k, c = { x: b.left, y: b.top, w: b.width, h: b.height, r };
      if (clip) {
        const x = Math.max(c.x, clip.x), y = Math.max(c.y, clip.y);
        const n = { x, y, w: Math.max(0, Math.min(c.x + c.w, clip.x + clip.w) - x), h: Math.max(0, Math.min(c.y + c.h, clip.y + clip.h) - y), r: 0 };
        n.r = n.w === c.w && n.h === c.h ? r : n.w === clip.w && n.h === clip.h ? clip.r : 0;
        clip = n;
      } else clip = c;
      S2.clip = clip;
    }
    yield;
    if (tag === "SVG" || tag === "svg") return void (seen && !off && vector(el, put));
    if (tag === "SELECT" || tag === "TEXTAREA" || tag === "INPUT" || tag === "CANVAS" || tag === "IMG" || tag === "VIDEO") return;
    let kids = el.childNodes;
    if (tag === "DETAILS" && !el.open) kids = [...kids].filter((n) => n.tagName === "SUMMARY");
    let font = null;
    for (const n of kids) {
      if (n.nodeType === 1) yield* walk(n, mine, home, S2);
      else if (n.nodeType === 3 && seen && !off && !masked && /\S/.test(n.data)) {
        font ??= fontOf(cs, k);
        for (const t of linesOf(n, b)) words(t, b, cs, font, k, put);
      }
    }
  }

  const fontOf = (cs, k) => `${cs.fontStyle === "normal" ? "" : cs.fontStyle + " "}${cs.fontWeight} ${(num(cs.fontSize) * k).toFixed(2)}px ${cs.fontFamily}`;
  function words(t, b, cs, font, k, put) {
    const s = (CASE[cs.textTransform] ?? String)(t.s), x = b.left + t.x, y = b.top + t.y, color = cs.webkitTextFillColor || cs.color;
    const sh = shadows(cs.textShadow), line = num(cs.webkitTextStrokeWidth) * k, space = cs.letterSpacing === "normal" ? "0px" : `${num(cs.letterSpacing) * k}px`, lineColor = line > 0 ? cs.webkitTextStrokeColor : "", first = /^stroke/.test(cs.paintOrder ?? "");
    const deco = /line-through|underline/.exec(cs.textDecorationLine ?? "")?.[0];
    put({ x: x - 6, y: y - 4, w: t.w + 12, h: t.h + 8, pad: 4, sig: `t${s}|${font}|${color}|${cs.textShadow}|${line}${deco ?? ""}`, draw: (c) => {
      (c.font = font), (c.letterSpacing = space), (c.textBaseline = "alphabetic"), (c.textAlign = "left");
      const m = c.measureText(s), up = m.fontBoundingBoxAscent, all = up + m.fontBoundingBoxDescent, at = y + (t.h - all) / 2 + up;
      for (const q of sh.slice(0, 2)) (c.shadowColor = q.c), (c.shadowBlur = q.blur * PX.k), (c.shadowOffsetX = q.x * PX.k), (c.shadowOffsetY = q.y * PX.k), (c.fillStyle = color), c.fillText(s, x, at);
      (c.shadowColor = "transparent"), (c.shadowBlur = c.shadowOffsetX = c.shadowOffsetY = 0);
      const stroke = () => line > 0 && ((c.lineWidth = line), (c.lineJoin = "round"), (c.strokeStyle = lineColor), c.strokeText(s, x, at));
      if (first) stroke();
      (c.fillStyle = color), c.fillText(s, x, at);
      if (!first) stroke();
      if (deco) c.fillRect(x, deco === "underline" ? at + 2 : at - up * 0.3, t.w, Math.max(1, k * 1.2));
    } });
  }

  /** A box's paint: its shadow, colors, pictures and border. null when it has none. */
  function boxOf(cs, w, h, k) {
    const bg = cs.backgroundColor, img = cs.backgroundImage, sh = shadows(cs.boxShadow).filter((s) => !CLEAR.test(s.c));
    const bw = [cs.borderTopWidth, cs.borderRightWidth, cs.borderBottomWidth, cs.borderLeftWidth].map((q) => num(q) * k), bc = [cs.borderTopColor, cs.borderRightColor, cs.borderBottomColor, cs.borderLeftColor], bs = [cs.borderTopStyle, cs.borderRightStyle, cs.borderBottomStyle, cs.borderLeftStyle];
    const lined = bw.some((q, i) => q > 0 && !CLEAR.test(bc[i]) && bs[i] !== "none");
    if (CLEAR.test(bg) && img === "none" && !sh.length && !lined) return null;
    const small = Math.min(w, h), once = /no-repeat/.test(cs.backgroundRepeat), rad = [cs.borderTopLeftRadius, cs.borderTopRightRadius, cs.borderBottomRightRadius, cs.borderBottomLeftRadius].map((q) => Math.min(small / 2, q.endsWith("%") ? (num(q) / 100) * small : num(q) * k));
    const urls = img === "none" ? [] : split(img), sizes = split(cs.backgroundSize), spots = split(cs.backgroundPosition);
    const ready = urls.map((u) => (u.startsWith("url(") ? pic(u.slice(4, -1).replace(/^["']|["']$/g, "")) : null));
    const pad = Math.max(0, ...sh.filter((s) => !s.inset).map((s) => s.blur + Math.max(0, s.spread) + Math.max(Math.abs(s.x), Math.abs(s.y))));
    return {
      pad: Math.min(60, pad),
      sig: `b${bg}|${img}|${ready.map((r) => (r ? 1 : 0))}|${cs.backgroundSize}|${cs.backgroundPosition}|${cs.boxShadow}|${bw}|${bc}|${rad.map(Math.round)}`,
      draw(c, x, y) {
        const path = () => (c.beginPath(), c.roundRect(x, y, w, h, rad));
        for (const s of sh) {
          if (s.inset) continue;
          c.save();
          // (only the shadow: the box itself is drawn far off the canvas)
          (c.shadowColor = s.c), (c.shadowBlur = s.blur * PX.k), (c.shadowOffsetX = (s.x + 9000) * PX.k), (c.shadowOffsetY = s.y * PX.k), (c.fillStyle = "#000");
          c.beginPath(), c.roundRect(x - 9000 - s.spread, y - s.spread, w + s.spread * 2, h + s.spread * 2, rad.map((r) => (r ? r + s.spread : 0))), c.fill();
          c.restore();
        }
        if (!CLEAR.test(bg)) (c.fillStyle = bg), path(), c.fill();
        for (let i = urls.length - 1; i >= 0; i--) {
          const u = urls[i], [sw, shh] = (sizes[i % sizes.length] ?? "auto").split(/\s+/), [px, py] = (spots[i % spots.length] ?? "0% 0%").split(/\s+/), p = ready[i];
          let iw = w, ih = h;
          if (p) {
            const r = p.naturalWidth / p.naturalHeight;
            if (sw === "cover" || sw === "contain") (sw === "cover") === w / h > r ? ((iw = w), (ih = w / r)) : ((ih = h), (iw = h * r));
            else (iw = sw === "auto" ? (shh && shh !== "auto" ? place(shh, h) * r : p.naturalWidth) : place(sw, w)), (ih = !shh || shh === "auto" ? iw / r : place(shh, h));
          } else if (u.startsWith("url(")) continue;
          else if (sw !== "auto" && sw !== "cover" && sw !== "contain") (iw = place(sw, w)), (ih = shh && shh !== "auto" ? place(shh, h) : h);
          if (!(iw > 0.5) || !(ih > 0.5)) continue;
          const pos = (s, of, len) => (s?.endsWith("%") ? (num(s) / 100) * (of - len) : num(s));
          const ox = x + pos(px, w, iw), oy = y + pos(py ?? "0%", h, ih), tile = !once && (iw < w - 1 || ih < h - 1) && (w / iw) * (h / ih) < 500;
          c.save(), path(), c.clip();
          const one = (X, Y) => {
            if (p) return void c.drawImage(p, X, Y, iw, ih);
            const g = gradient(c, u, X, Y, iw, ih);
            if (!g) return;
            c.save(), c.beginPath(), c.rect(X, Y, iw, ih), c.clip();
            c.fillStyle = g.style;
            if (g.tx) c.transform(...g.tx), c.fillRect(-1e4, -1e4, 2e4, 2e4);
            else c.fillRect(X, Y, iw, ih);
            c.restore();
          };
          if (tile) for (let X = ox - Math.ceil((ox - x) / iw) * iw; X < x + w; X += iw) for (let Y = oy - Math.ceil((oy - y) / ih) * ih; Y < y + h; Y += ih) one(X, Y);
          else one(ox, oy);
          c.restore();
        }
        if (!lined) return;
        const same = bw.every((q) => q === bw[0]) && bc.every((q) => q === bc[0]);
        if (same) {
          const l = bw[0];
          (c.lineWidth = l), (c.strokeStyle = bc[0]), c.setLineDash(bs[0] === "dashed" ? [l * 3, l * 2] : bs[0] === "dotted" ? [l, l] : []);
          c.beginPath(), c.roundRect(x + l / 2, y + l / 2, Math.max(0, w - l), Math.max(0, h - l), rad.map((r) => Math.max(0, r - l / 2))), c.stroke(), c.setLineDash([]);
        } else {
          c.save(), path(), c.clip();
          const R = [[x, y, w, bw[0]], [x + w - bw[1], y, bw[1], h], [x, y + h - bw[2], w, bw[2]], [x, y, bw[3], h]];
          R.forEach((r, i) => bw[i] > 0 && bs[i] !== "none" && ((c.fillStyle = bc[i]), c.fillRect(...r)));
          c.restore();
        }
      },
    };
  }

  /** ::before and ::after in the line of the words (a ✓, a ▸, "🔒 "): right before the first thing in there, or after the last. */
  function mark(el, which, cs, b, k, put, home) {
    const text = spoken(cs.content, (a) => el.getAttribute(a) ?? ""), op = num(cs.opacity === "" ? "1" : cs.opacity);
    if (!/\S/.test(text) || op < 0.03) return;
    const after = which === "::after", font = fontOf(cs, k), color = cs.color, flex = /flex/.test(home.display);
    meter ??= document.createElement("canvas").getContext("2d");
    meter.font = font;
    const w = meter.measureText(text).width, gap = (num(after ? cs.marginLeft : cs.marginRight) + num(after ? cs.paddingLeft : cs.paddingRight) + (flex ? num(home.columnGap) : 0)) * k;
    const kids = [...el.childNodes].filter((n) => (n.nodeType === 1 ? n.getClientRects().length : n.nodeType === 3 && /\S/.test(n.data))), near = after ? kids[kids.length - 1] : kids[0];
    let at = null;
    if (near?.nodeType === 1) at = near.getBoundingClientRect();
    else if (near) {
      const all = linesOf(near, b), l = all[after ? all.length - 1 : 0];
      if (l) at = { left: b.left + l.x, right: b.left + l.x + l.w, top: b.top + l.y, height: l.h };
    }
    const from = b.left + (num(home.borderLeftWidth) + num(home.paddingLeft)) * k, to = b.right - (num(home.borderRightWidth) + num(home.paddingRight)) * k;
    const x = !at ? (home.textAlign === "center" ? (from + to - w) / 2 : from) : !after ? Math.max(from, at.left - gap - w) : flex && (home.justifyContent === "space-between" || num(cs.marginLeft) > 16) ? to - w : at.right + gap;
    const y = at ? at.top + at.height / 2 : b.top + b.height / 2, M = cs.transform !== "none" ? cs.transform.match(/matrix\(([^)]+)\)/)?.[1].split(",").map(Number) : null;
    put({ x: x - 4, y: y - w - 8, w: w + 8, h: 2 * w + 16, sig: `m${text}${font}${color}${cs.transform}${op}`, draw: (c) => {
      c.globalAlpha *= op;
      if (M) c.translate(x + w / 2, y), c.transform(M[0], M[1], M[2], M[3], 0, 0), c.translate(-x - w / 2, -y);
      (c.font = font), (c.fillStyle = color), (c.textAlign = "left"), (c.textBaseline = "middle"), c.fillText(text, x, y);
    } });
  }

  /** ::before and ::after that are set by hand (a shine, a bar, a mark): where their own top, left and size say. */
  function pseudo(el, which, b, k, put, home) {
    const cs = getComputedStyle(el, which);
    if (cs.content === "none" || cs.content === "normal" || cs.display === "none" || cs.position === "fixed") return;
    if (cs.position !== "absolute") return mark(el, which, cs, b, k, put, home);
    const w = num(cs.width) * k, h = num(cs.height) * k, op = num(cs.opacity === "" ? "1" : cs.opacity);
    if (!(w > 0.5) || !(h > 0.5) || op < 0.03 || (cs.maskImage && cs.maskImage !== "none")) return;
    const x = b.left + (cs.left === "auto" ? b.width - num(cs.right) * k - w : num(cs.left) * k), y = b.top + (cs.top === "auto" ? b.height - num(cs.bottom) * k - h : num(cs.top) * k);
    const box = boxOf(cs, w, h, k), text = cs.content.replace(/^"|"$/g, ""), said = /\S/.test(text) && !/^(url|counter|attr)\(/.test(text);
    const M = cs.transform !== "none" ? cs.transform.match(/matrix\(([^)]+)\)/)?.[1].split(",").map(Number) : null;
    if (!box && !said) return;
    const font = said && fontOf(cs, k), color = cs.color;
    put({ x: x - 4, y: y - 4, w: w + 8, h: h + 8, sig: `p${box?.sig}|${said ? text + font + color : ""}|${cs.transform}|${op}`, draw: (c) => {
      c.globalAlpha *= op;
      if (M) c.translate(x + w / 2, y + h / 2), c.transform(M[0], M[1], M[2], M[3], M[4] * k, M[5] * k), c.translate(-x - w / 2, -y - h / 2);
      box?.draw(c, x, y, w, h);
      if (said) (c.font = font), (c.fillStyle = color), (c.textAlign = "center"), (c.textBaseline = "middle"), c.fillText(text, x + w / 2, y + h / 2);
    } });
  }

  /** What an element shows that isn't words or a box: a picture, a canvas, a field's value. */
  function own(el, tag, cs, b, k, put) {
    const at = { x: b.left, y: b.top, w: b.width, h: b.height };
    if (tag === "IMG" || tag === "VIDEO") {
      const p = tag === "VIDEO" ? el : el.complete && el.naturalWidth ? el : null;
      if (!p) {
        // (one that waits till it's scrolled to waits on the browser's own drawing, which may be off: fetched now)
        if (tag === "IMG" && !asked.has(el)) asked.add(el), el.addEventListener("load", () => news++, { once: true }), el.loading === "lazy" && (el.loading = "eager");
        return;
      }
      const nw = p.naturalWidth || p.videoWidth, nh = p.naturalHeight || p.videoHeight, r = nw / nh, rad = Math.min(b.width, b.height, num(cs.borderTopLeftRadius) * k), fit = cs.objectFit;
      put({ ...at, sig: `i${el.currentSrc || el.src}${fit}`, draw: (c) => {
        let { x, y, w, h } = at;
        c.beginPath(), c.roundRect(x, y, w, h, rad), c.clip();
        if (fit === "cover" || fit === "contain") (fit === "cover") === w / h > r ? ((y += (h - w / r) / 2), (h = w / r)) : ((x += (w - h * r) / 2), (w = h * r));
        c.drawImage(p, x, y, w, h);
      } });
    } else if (tag === "CANVAS") {
      if (!el.width || !el.height || (el.id === "fx-canvas" && !("on" in el.dataset))) return; // (the page's confetti, while none falls)
      // (a canvas says nothing when it changes: it's copied eight times a second, a big one four. And one drawn in 3D holds
      // its picture only as long as the frame that drew it: the copy is taken there, grab())
      const a = art.get(el) ?? { c: document.createElement("canvas"), n: 0, t: 0, seen: 0 };
      if (!art.has(el)) art.set(el, a);
      (a.every = at.w * at.h > 400000 ? 250 : 120), (a.seen = performance.now());
      put({ ...at, live: true, art: a, sig: "c", draw: (c) => a.n && c.drawImage(a.c, at.x, at.y, at.w, at.h) });
    } else if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") {
      const type = tag === "INPUT" ? el.type : tag, accent = el.disabled ? "#93a19a" : cs.accentColor && cs.accentColor !== "auto" ? cs.accentColor : "#8fd400";
      if (type === "range") {
        const v = (el.value - (el.min || 0)) / ((el.max || 100) - (el.min || 0) || 1), y = b.top + b.height / 2;
        put({ ...at, sig: `g${v}${accent}`, draw: (c) => {
          (c.fillStyle = "rgba(255,255,255,.28)"), c.beginPath(), c.roundRect(at.x, y - 3, at.w, 6, 3), c.fill();
          (c.fillStyle = accent), c.beginPath(), c.roundRect(at.x, y - 3, at.w * v, 6, 3), c.fill(), c.beginPath(), c.arc(at.x + 9 + (at.w - 18) * v, y, 9, 0, 7), c.fill();
        } });
      } else if (type === "checkbox" || type === "radio") {
        if (cs.appearance === "none") return;
        put({ ...at, sig: `k${el.checked}${accent}`, draw: (c) => {
          (c.fillStyle = el.checked ? accent : "#fff"), c.beginPath(), c.roundRect(at.x, at.y, at.w, at.h, type === "radio" ? at.w / 2 : 3), c.fill();
          (c.strokeStyle = "rgba(0,0,0,.45)"), (c.lineWidth = 1), c.stroke();
          if (el.checked) (c.strokeStyle = "#10210a"), (c.lineWidth = Math.max(2, at.w * 0.14)), c.beginPath(), c.moveTo(at.x + at.w * 0.24, at.y + at.h * 0.52), c.lineTo(at.x + at.w * 0.43, at.y + at.h * 0.72), c.lineTo(at.x + at.w * 0.77, at.y + at.h * 0.3), c.stroke();
        } });
      } else if (type === "color") put({ ...at, sig: `l${el.value}`, draw: (c) => ((c.fillStyle = el.value), c.beginPath(), c.roundRect(at.x + 3, at.y + 3, at.w - 6, at.h - 6, 4), c.fill()) });
      else {
        const said = tag === "SELECT" ? el.selectedOptions[0]?.textContent.trim() ?? "" : type === "password" ? "•".repeat(el.value.length) : el.value, text = said || el.placeholder || "", caret = document.activeElement === el && tag !== "SELECT", font = fontOf(cs, k), color = cs.color, space = cs.letterSpacing === "normal" ? "0px" : cs.letterSpacing;
        const size = num(cs.fontSize), inset = num(cs.paddingLeft) * k + num(cs.borderLeftWidth) * k, mid = cs.textAlign === "center", top = num(cs.paddingTop);
        put({ ...at, sig: `v${text}${said ? 1 : 0}${caret ? Math.floor(performance.now() / 500) % 2 : ""}${font}${color}`, draw: (c) => {
          (c.font = font), (c.letterSpacing = space), (c.textBaseline = "middle"), (c.fillStyle = color);
          if (!said) c.globalAlpha *= 0.6;
          c.beginPath(), c.rect(at.x, at.y, at.w, at.h), c.clip();
          const w = c.measureText(text).width, x = mid ? at.x + (at.w - w) / 2 : at.x + inset, y = tag === "TEXTAREA" ? at.y + top + size * 0.7 : at.y + at.h / 2;
          c.fillText(text, x, y);
          if (tag === "SELECT") c.fillText("▾", at.x + at.w - 18, y);
          if (caret && Math.floor(performance.now() / 500) % 2) c.fillRect(x + (said ? w : 0) + 1, y - size * 0.55, 2, size * 1.1);
        } });
      }
    }
  }

  /** An SVG drawn right in the page: its shapes, each where the page has it. */
  function vector(svg, put) {
    const b = svg.getBoundingClientRect(), list = [];
    let sig = "";
    for (const e of svg.querySelectorAll("*")) {
      const t = e.tagName.toLowerCase();
      if (!GEO[t] && t !== "text") continue;
      if (e.closest("defs, clipPath, mask, symbol")) continue;
      const cs = getComputedStyle(e), m = e.getScreenCTM?.();
      if (!m || cs.display === "none" || cs.visibility !== "visible") continue;
      const paint = (v) => (v.startsWith("url(") ? svg.ownerDocument.querySelector(`${v.match(/#[\w-]+/)?.[0] ?? "x"} stop`)?.getAttribute("stop-color") ?? cs.color : v);
      const fill = cs.fill === "none" ? null : paint(cs.fill), line = cs.stroke === "none" ? null : paint(cs.stroke), a = num(cs.opacity) * (e.parentElement === svg ? 1 : num(getComputedStyle(e.parentElement).opacity));
      if ((!fill && !line) || a < 0.02) continue;
      const o = { e, t, m, fill, line, lw: num(cs.strokeWidth), dash: cs.strokeDasharray === "none" ? [] : cs.strokeDasharray.split(/[\s,]+/).map(num), cap: cs.strokeLinecap, join: cs.strokeLinejoin, a, fa: num(cs.fillOpacity || "1"), rule: cs.fillRule, text: t === "text" ? e.textContent : null, font: t === "text" ? fontOf(cs, 1) : null, anchor: cs.textAnchor };
      list.push(o);
      sig += `${t}${e.getAttribute("d") ?? e.getAttribute("points") ?? e.getAttribute("r") ?? ""}${fill}${line}${o.dash}${a}${m.a.toFixed(2)},${m.b.toFixed(2)},${m.e | 0},${m.f | 0}${o.text ?? ""}`;
    }
    if (!list.length) return;
    put({ x: b.left, y: b.top, w: b.width, h: b.height, sig: `s${sig}`, draw: (c) => {
      const base = c.globalAlpha;
      for (const o of list) {
        c.save();
        c.transform(o.m.a, o.m.b, o.m.c, o.m.d, o.m.e, o.m.f);
        if (o.text != null) {
          (c.globalAlpha = base * o.a), (c.font = o.font), (c.fillStyle = o.fill ?? "#fff"), (c.textAlign = { middle: "center", end: "right" }[o.anchor] ?? "left");
          c.fillText(o.text, num(o.e.getAttribute("x")), num(o.e.getAttribute("y")));
        } else {
          const p = shape(o.e);
          if (o.fill) (c.globalAlpha = base * o.a * o.fa), (c.fillStyle = o.fill), c.fill(p, o.rule === "evenodd" ? "evenodd" : "nonzero");
          if (o.line && o.lw > 0) (c.globalAlpha = base * o.a), (c.strokeStyle = o.line), (c.lineWidth = o.lw), (c.lineCap = o.cap), (c.lineJoin = o.join), c.setLineDash(o.dash), c.stroke(p);
        }
        c.restore();
      }
    } });
  }

  return {
    /** Right after the page's own frame, while what it drew is still there: the canvases' pictures, one a frame at most
     *  (that one: { c, n }, or undefined), and the one that has waited longest: a card may have thirty of them. */
    grab(now) {
      let el = null, a = null;
      for (const [e, k] of art) {
        if (!e.isConnected) art.delete(e);
        else if (now - k.t > k.every && now - k.seen < 2000 && e.width && e.height && !(a?.t <= k.t)) (el = e), (a = k);
      }
      if (!a) return;
      const s = Math.min(1, 900 / Math.max(el.width, el.height)), w = Math.ceil(el.width * s), h = Math.ceil(el.height * s), g = a.c.getContext("2d");
      if (a.c.width !== w || a.c.height !== h) (a.c.width = w), (a.c.height = h);
      else g.clearRect(0, 0, w, h);
      g.drawImage(el, 0, 0, w, h);
      (a.t = now), a.n++;
      return a;
    },
    /** Bumped when a picture finished loading: what's drawn may be drawn again. */
    get news() {
      return news;
    },
    *scan(root, { skip = never, clear = never, solid = false } = {}) {
      const top = layer();
      yield* walk(root, top, top, { a: 1, clip: null, filter: "none", rules: { skip, clear, solid: solid ? root : null } });
      return flat(top, []);
    },
    /** All of it at once (a small thing: a name tag). */
    now(root, rules) {
      const g = this.scan(root, rules);
      let r = g.next();
      while (!r.done) r = g.next();
      return r.value;
    },
  };
}

/** Everything scan() found, in one box: { x, y, w, h }, no further than each piece is cut off; null: nothing. */
export function bounds(ops) {
  let x = Infinity, y = Infinity, r = -Infinity, d = -Infinity;
  for (const o of ops) {
    const c = o.clip ?? { x: -1e9, y: -1e9, w: 2e9, h: 2e9 };
    (x = Math.min(x, Math.max(o.x, c.x))), (y = Math.min(y, Math.max(o.y, c.y))), (r = Math.max(r, Math.min(o.x + o.w, c.x + c.w))), (d = Math.max(d, Math.min(o.y + o.h, c.y + c.h)));
  }
  return r > x && d > y ? { x, y, w: r - x, h: d - y } : null;
}

const PX = { k: 1 }; // (canvas pixels a page pixel takes: a canvas's shadows don't follow its transform)
/** Draws what scan() found onto a canvas's context: the page from (x, y), k canvas pixels to a page pixel. */
export function paint(c, ops, x, y, w, h, k) {
  PX.k = k;
  c.setTransform(k, 0, 0, k, -x * k, -y * k);
  c.clearRect(x - 2, y - 2, w + 4, h + 4); // (past its edges: a part of a pixel left there would show as a seam)
  for (const o of ops) {
    if (o.x > x + w || o.y > y + h || o.x + o.w < x || o.y + o.h < y) continue;
    c.save();
    try {
      if (o.clip) c.beginPath(), c.roundRect(o.clip.x, o.clip.y, o.clip.w, o.clip.h, o.clip.r), c.clip();
      c.globalAlpha = o.a;
      if (o.filter !== "none") c.filter = o.filter;
      o.draw(c);
    } catch {} // (one odd thing on the page never takes the screen down)
    c.restore();
  }
}
/** What a canvas's number is now that it's been copied again. */
export const fresh = (o) => (o.base + Math.imul(o.art.n, 2654435761)) >>> 0;
/** One number for everything in a part of the page: the same number, the same picture. */
export function sum(ops, x, y, w, h) {
  let k = 0;
  for (const o of ops) if (!(o.x > x + w || o.y > y + h || o.x + o.w < x || o.y + o.h < y)) k = (Math.imul(k, 31) + o.sig + 1) >>> 0;
  return k;
}
