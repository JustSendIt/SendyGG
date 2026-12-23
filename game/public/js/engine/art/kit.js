// Iso drawing kit: 2:1 dimetric projection, chunky cel-shaded primitives, SVG strings.
// World: x runs right-down, y runs left-down, z up. Screen: P(x, y, z).
// Every shape is drawn twice: once into an "outline pass" (thick ink, behind
// everything) and once into the fill pass (thin ink edges). The union of the
// outline pass is the thick silhouette outline; interior edges stay thin.
import { INK, C, mat, lit, shd, mix } from "./palette.js";
import { round1 as r1 } from "../../helpers.js";
export { r1 };

export const OLW = 7; // silhouette stroke (≈3.5 units outside the shape)
export const ILW = 2; // interior edges

export const P = (x, y, z = 0) => [x - y, (x + y) / 2 - z];
const pp = (p) => r1(p[0]) + " " + r1(p[1]);
export const dPoly = (pts) => "M" + pts.map(pp).join("L") + "Z";
export const dLine = (pts) => "M" + pts.map(pp).join("L");
const lerp = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
export { lerp };

let UID = 0;
const TAU = Math.PI * 2;

/** Points of an arc on a screen ellipse (centre cx,cy, radii rx, ry), angles a0→a1. */
export const arcPts = (cx, cy, rx, ry, a0, a1, n = 8) =>
  Array.from({ length: n + 1 }, (_, i) => {
    const a = a0 + ((a1 - a0) * i) / n;
    return [cx + rx * Math.cos(a), cy + ry * Math.sin(a)];
  });
export const ellD = (cx, cy, rx, ry) =>
  `M${r1(cx - rx)} ${r1(cy)}A${r1(rx)} ${r1(ry)} 0 1 0 ${r1(cx + rx)} ${r1(cy)}A${r1(rx)} ${r1(ry)} 0 1 0 ${r1(cx - rx)} ${r1(cy)}Z`;
const archUV = (u, v, w, h, n = 8) => {
  const r = w / 2, cy = v + h - r, pts = [[u, v], [u + w, v]];
  for (let i = 0; i <= n; i++) {
    const a = (i / n) * Math.PI;
    pts.push([u + r + r * Math.cos(a), cy + r * Math.sin(a)]);
  }
  return pts;
};
const circUV = (cu, cv, r, n = 18) => Array.from({ length: n }, (_, i) => [cu + r * Math.cos((i / n) * TAU), cv + r * Math.sin((i / n) * TAU)]);
const rectUV = (u, v, w, h) => [[u, v], [u + w, v], [u + w, v + h], [u, v + h]];
export { archUV, circUV, rectUV };

/** A fresh drawing context. `color` maps every colour (ruins desaturate). */
export function kit({ color = (c) => c, seed = 1 } = {}) {
  let ol = [], fl = [];
  const gol = []; // outlines drawn inside animated groups: part of the building's silhouette for its ghost
  let ghostOff = 0;
  const under = [];
  const defs = new Map();
  const id = "sa" + (++UID).toString(36);
  let n = 0;
  const cf = color;
  let s = seed | 0 || 1;
  const R = () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const at = (o) =>
    (o.op != null ? ` opacity="${o.op}"` : "") +
    (o.ns ? ' stroke="none"' : (o.sc ? ` stroke="${cf(o.sc)}"` : "") + (o.sw != null ? ` stroke-width="${o.sw}"` : "")) +
    (o.cls ? ` class="${o.cls}"` : "") +
    (o.st ? ` style="${o.st}"` : "");
  const push = (olm, flm, o) => {
    if (olm && !o.nol) ol.push(olm);
    fl.push(flm);
  };
  const k = { P, R, id, cf, rnd: (a, b) => a + R() * (b - a), pick: (arr) => arr[Math.floor(R() * arr.length)] };

  // ---------- raw shapes (screen coords) ----------
  k.path = (d, fill, o = {}) => push(`<path d="${d}"/>`, `<path d="${d}" fill="${cf(fill)}"${at(o)}/>`, o);
  k.poly = (pts, fill, o) => k.path(dPoly(pts), fill, o);
  k.wpoly = (pts, fill, o) => k.poly(pts.map((p) => P(p[0], p[1], p[2] || 0)), fill, o);
  k.ell = (cx, cy, rx, ry, fill, o = {}) => k.path(ellD(cx, cy, rx, ry), fill, o);
  k.circ = (cx, cy, r, fill, o) => k.ell(cx, cy, r, r, fill, o);
  k.line = (pts, color, w = 2, o = {}) => {
    const d = dLine(pts);
    const cap = o.cap ? ` stroke-linecap="${o.cap}"` : "";
    push(
      `<path d="${d}" fill="none" stroke-width="${w + OLW}"/>`,
      (o.noink ? "" : `<path d="${d}" fill="none" stroke="${INK}" stroke-width="${w + ILW * 2}"${cap}/>`) +
        `<path d="${d}" fill="none" stroke="${cf(color)}" stroke-width="${w}"${cap}${o.dash ? ` stroke-dasharray="${o.dash}"` : ""}${o.op != null ? ` opacity="${o.op}"` : ""}${o.cls ? ` class="${o.cls}"` : ""}/>`,
      o.noink ? { nol: true, ...o } : o,
    );
  };
  /** A flat stroke with no ink edge and no outline (details, mortar, shingle rows). */
  k.stroke = (pts, color, w = 1.5, o = {}) =>
    fl.push(`<path d="${dLine(pts)}" fill="none" stroke="${cf(color)}" stroke-width="${w}"${o.op != null ? ` opacity="${o.op}"` : ""}${o.dash ? ` stroke-dasharray="${o.dash}"` : ""}${o.cls ? ` class="${o.cls}"` : ""}${o.st ? ` style="${o.st}"` : ""}/>`);
  k.raw = (str) => fl.push(str);
  k.under = (str) => under.push(str);

  /** Group (CSS-animatable). Outline + fills of the group travel together. */
  k.g = (cls, fn, o = {}) => {
    const so = ol, sf = fl;
    ol = [];
    fl = [];
    const hidden = /\bact-show\b/.test(cls || "");
    if (hidden) ghostOff++;
    fn();
    if (hidden) ghostOff--;
    // the group's silhouette joins the ghost (scaffold / ruin outline) too, unless it only shows on hover
    else if (!ghostOff) gol.push(...ol);
    const inner = (ol.length ? `<g fill="${INK}" stroke="${INK}" stroke-width="${OLW}">${ol.join("")}</g>` : "") + fl.join("");
    ol = so;
    fl = sf;
    fl.push(`<g${cls ? ` class="${cls}"` : ""}${o.st ? ` style="${o.st}"` : ""}${o.op != null ? ` opacity="${o.op}"` : ""}>${inner}</g>`);
  };
  /** Draw fn's shapes as flat decoration: no outline-pass contribution. */
  k.flat = (fn) => {
    const so = ol;
    ol = [];
    fn();
    ol = so;
  };

  // ---------- paint servers ----------
  k.grad = (stops, { x1 = 0, y1 = 0, x2 = 0, y2 = 1, radial = false } = {}) => {
    const key = (radial ? "r" : "l") + stops.map((s) => s.join(",")).join("|") + x1 + y1 + x2 + y2;
    for (const [gid, v] of defs) if (v.key === key) return `url(#${gid})`;
    const gid = id + "g" + n++;
    const st = stops.map(([o, c, a = 1]) => `<stop offset="${o}" stop-color="${cf(c)}"${a !== 1 ? ` stop-opacity="${a}"` : ""}/>`).join("");
    const markup = radial ? `<radialGradient id="${gid}">${st}</radialGradient>` : `<linearGradient id="${gid}" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}">${st}</linearGradient>`;
    defs.set(gid, { key, markup });
    return `url(#${gid})`;
  };
  /** Soft radial glow (no outline). */
  k.glow = (cx, cy, rx, ry, color, op = 1, o = {}) => {
    const g = k.grad([[0, color, 0.9], [0.4, color, 0.4], [1, color, 0]], { radial: true });
    fl.push(`<ellipse cx="${r1(cx)}" cy="${r1(cy)}" rx="${r1(rx)}" ry="${r1(ry)}" fill="${g}" stroke="none" opacity="${op}"${o.cls ? ` class="${o.cls}"` : ""}${o.st ? ` style="${o.st}"` : ""}/>`);
  };
  /** Fill d, then draw `inner` clipped to d (cel shading), then the edge. */
  k.shaded = (d, fill, inner, o = {}) => {
    push(`<path d="${d}"/>`, `<path d="${d}" fill="${cf(fill)}" stroke="none"${o.op != null ? ` opacity="${o.op}"` : ""}/>`, o);
    const cid = id + "c" + n++;
    defs.set(cid, { key: cid, markup: `<clipPath id="${cid}"><path d="${d}"/></clipPath>` });
    const so = ol, sf = fl;
    ol = [];
    fl = [];
    inner();
    const body = fl.join("");
    ol = so;
    fl = sf;
    fl.push(`<g clip-path="url(#${cid})">${body}</g><path d="${d}" fill="none"${o.sw != null ? ` stroke-width="${o.sw}"` : ""}/>`);
  };

  // ---------- iso solids ----------
  k.face = (ox, oy, oz, ux, uy, len, h) => {
    const F = (u, v) => P(ox + ux * u, oy + uy * u, oz + v);
    F.len = len;
    F.h = h;
    return F;
  };
  k.box = (x, y, z, w, d, h, m, o = {}) => {
    const A = P(x, y + d, z), B = P(x + w, y + d, z), Cc = P(x + w, y, z);
    const At = P(x, y + d, z + h), Bt = P(x + w, y + d, z + h), Ct = P(x + w, y, z + h), Dt = P(x, y, z + h);
    if (!o.noL) k.poly([A, B, Bt, At], o.cl || m.l, o);
    if (!o.noR) k.poly([B, Cc, Ct, Bt], o.cr || m.r, o);
    if (!o.noT) k.poly([Dt, At, Bt, Ct], o.ct || m.t, o);
    if (o.rim) k.stroke([At, Bt, Ct], m.hi, 1.5, { op: 0.75 });
    return { L: k.face(x, y + d, z, 1, 0, w, h), R: k.face(x + w, y + d, z, 0, -1, d, h), T: (u, v) => P(x + u, y + v, z + h), x, y, z, w, d, h };
  };
  k.fpoly = (F, uv, fill, o) => k.poly(uv.map(([u, v]) => F(u, v)), fill, o);
  k.fq = (F, u0, v0, u1, v1, fill, o) => k.fpoly(F, rectUV(u0, v0, u1 - u0, v1 - v0), fill, o);
  k.farch = (F, u, v, w, h, fill, o) => k.fpoly(F, archUV(u, v, w, h), fill, o);
  k.fcirc = (F, cu, cv, r, fill, o, nn) => k.fpoly(F, circUV(cu, cv, r, nn), fill, o);
  k.fline = (F, uvs, color, w, o) => k.line(uvs.map(([u, v]) => F(u, v)), color, w, o);
  k.fstroke = (F, uvs, color, w, o) => k.stroke(uvs.map(([u, v]) => F(u, v)), color, w, o);

  /** Glowing window on a face. */
  k.win = (F, u, v, w, h, o = {}) => {
    const glass = o.glass || C.glass;
    const sh = o.round ? circUV(u + w / 2, v + h / 2, w / 2, 14) : o.arch ? archUV(u, v, w, h) : rectUV(u, v, w, h);
    const e = o.fw ?? 1.8;
    const fr = o.round ? circUV(u + w / 2, v + h / 2, w / 2 + e, 14) : o.arch ? archUV(u - e, v - e, w + 2 * e, h + 2 * e) : rectUV(u - e, v - e, w + 2 * e, h + 2 * e);
    if (o.halo !== false) {
      const c = F(u + w / 2, v + h / 2);
      k.glow(c[0], c[1], w * 1.5 + 4, h * 1.1 + 4, glass, o.haloOp ?? 0.45, { cls: "lit" });
    }
    if (o.shutter) {
      k.fq(F, u - e - w * 0.42, v - e, u - e, v + h + e - (o.arch ? w / 2 : 0), o.shutter);
      k.fq(F, u + w + e, v - e, u + w + e + w * 0.42, v + h + e - (o.arch ? w / 2 : 0), o.shutter);
    }
    k.fpoly(F, fr, o.frame || C.woodD);
    k.fpoly(F, sh, glass, { ns: true, cls: o.cls });
    if (!o.plain) {
      const top = o.arch ? v + h : v + h;
      k.fstroke(F, [[u + w / 2, v], [u + w / 2, top]], o.frame || C.woodD, 1.6);
      k.fstroke(F, [[u, v + h * 0.5], [u + w, v + h * 0.5]], o.frame || C.woodD, 1.6);
    }
    k.fpoly(F, [[u + w * 0.12, v + h * 0.62], [u + w * 0.3, v + h * 0.62], [u + w * 0.12, v + h * 0.9]], "#ffffff", { ns: true, op: 0.65 });
  };
  /** Arched wooden door at the foot of a face. */
  k.door = (F, u, w, h, o = {}) => {
    const e = 2.4;
    k.farch(F, u - e, 0, w + 2 * e, h + e, o.frame || C.stoneD);
    k.farch(F, u, 0, w, h, o.color || C.woodD);
    for (let i = 1; i < 3; i++) k.fstroke(F, [[u + (w * i) / 3, 0], [u + (w * i) / 3, h - w / 2 + Math.sin((i / 3) * Math.PI) * (w / 2) - 1]], C.woodDD, 1.3);
    k.fcirc(F, u + w * 0.78, h * 0.42, 1.2, C.gold, { ns: true }, 6);
    if (o.lit) {
      const c = F(u + w / 2, h * 0.3);
      k.glow(c[0], c[1], w * 1.6, h * 0.7, C.gold, 0.35);
    }
  };

  /** Extrude a profile [[x, z, mat?], ...] along y from y0 to y1 (front face at y1). */
  k.prismY = (prof, y0, y1, m, o = {}) => extrude(prof, m, o, (a, b, yy) => P(a, yy, b), y0, y1, true);
  /** Extrude a profile [[y, z, mat?], ...] along x from x0 to x1 (front face at x1). */
  k.prismX = (prof, x0, x1, m, o = {}) => extrude(prof, m, o, (a, b, xx) => P(xx, a, b), x0, x1, false);
  function extrude(prof, m, o, at3, s0, s1, alongY) {
    let area = 0;
    for (let i = 0; i < prof.length; i++) {
      const a = prof[i], b = prof[(i + 1) % prof.length];
      area += a[0] * b[1] - b[0] * a[1];
    }
    const pr = area < 0 ? prof : [...prof].reverse(); // clockwise in (a, z): outward normal = (dz, -da)
    const faces = [];
    for (let i = 0; i < pr.length; i++) {
      const a = pr[i], b = pr[(i + 1) % pr.length];
      const na = -(b[1] - a[1]), nz = b[0] - a[0];
      // outward normal for clockwise order is (-(dz), da) → visible if facing the viewer (1,1,1)
      if (na + nz <= 0.001) continue;
      const len = Math.hypot(na, nz) || 1;
      const em = (area < 0 ? a[2] : pr[(i + 1) % pr.length][2]) || m;
      const fill = nz / len > 0.72 ? em.t : na > 0 ? (alongY ? em.r : em.l) : em.hi;
      faces.push({ depth: (a[0] + b[0]) / 2 + (a[1] + b[1]) / 2, pts: [at3(a[0], a[1], s0), at3(b[0], b[1], s0), at3(b[0], b[1], s1), at3(a[0], a[1], s1)], fill });
    }
    faces.sort((p, q) => p.depth - q.depth);
    for (const f of faces) k.poly(f.pts, f.fill, o);
    k.poly(prof.map((p) => at3(p[0], p[1], s1)), o.front || (alongY ? m.l : m.r), o);
    return (u, v) => at3(u, v, s1);
  }

  // ---------- roofs ----------
  /** Gable roof with the ridge along x, over walls (x,y,z,w,d) whose top is z. */
  k.gableX = (x, y, z, w, d, h, rm, wm, o = {}) => {
    const ov = o.ov ?? 5, th = o.th ?? 4, yc = y + d / 2, ze = z - (ov * h) / (d / 2);
    const x0 = x - ov, x1 = x + w + ov;
    k.poly([P(x0, y - ov, ze), P(x1, y - ov, ze), P(x1, yc, z + h), P(x0, yc, z + h)], rm.t);
    k.poly([P(x + w, y, z), P(x + w, y + d, z), P(x + w, yc, z + h)], wm.r);
    const fA = P(x0, y + d + ov, ze), fB = P(x1, y + d + ov, ze), fR1 = P(x1, yc, z + h), fR0 = P(x0, yc, z + h), bB = P(x1, y - ov, ze);
    k.poly([fA, fB, [fB[0], fB[1] + th], [fA[0], fA[1] + th]], rm.lo);
    k.poly([fA, fB, fR1, fR0], rm.l);
    for (const t of o.rows ?? [0.33, 0.66]) k.stroke([lerp(fA, fR0, t), lerp(fB, fR1, t)], rm.r, 1.6);
    k.poly([fB, fR1, bB, [bB[0], bB[1] + th], [fR1[0], fR1[1] + th], [fB[0], fB[1] + th]], rm.r);
    k.stroke([fR0, fR1], rm.hi, 1.6, { op: 0.9 });
    return { ridge: [fR0, fR1], front: (t, s) => lerp(lerp(fA, fB, t), lerp(fR0, fR1, t), s) };
  };
  /** Gable roof with the ridge along y. */
  k.gableY = (x, y, z, w, d, h, rm, wm, o = {}) => {
    const ov = o.ov ?? 5, th = o.th ?? 4, xc = x + w / 2, ze = z - (ov * h) / (w / 2);
    const y0 = y - ov, y1 = y + d + ov;
    k.poly([P(x - ov, y0, ze), P(x - ov, y1, ze), P(xc, y1, z + h), P(xc, y0, z + h)], rm.t);
    k.poly([P(x, y + d, z), P(x + w, y + d, z), P(xc, y + d, z + h)], wm.l);
    const fA = P(x + w + ov, y1, ze), fB = P(x + w + ov, y0, ze), fR0 = P(xc, y1, z + h), fR1 = P(xc, y0, z + h), bA = P(x - ov, y1, ze);
    k.poly([fA, fB, [fB[0], fB[1] + th], [fA[0], fA[1] + th]], rm.lo);
    k.poly([fA, fB, fR1, fR0], o.front || rm.r);
    for (const t of o.rows ?? [0.33, 0.66]) k.stroke([lerp(fA, fR0, t), lerp(fB, fR1, t)], rm.lo, 1.6);
    k.poly([bA, fR0, fA, [fA[0], fA[1] + th], [fR0[0], fR0[1] + th], [bA[0], bA[1] + th]], rm.l);
    k.stroke([fR0, fR1], rm.hi, 1.6, { op: 0.9 });
    return { ridge: [fR0, fR1] };
  };
  /** Hip / pyramid roof. */
  k.hip = (x, y, z, w, d, h, rm, o = {}) => {
    const ov = o.ov ?? 5, th = o.th ?? 4, ze = z - (ov * h) / (Math.min(w, d) / 2);
    const a = [x - ov, y - ov], b = [x + w + ov, y - ov], c = [x + w + ov, y + d + ov], e = [x - ov, y + d + ov];
    const Z = (p, zz) => P(p[0], p[1], zz);
    let back, left, front, right;
    if (w >= d) {
      const r0 = [x + d / 2, y + d / 2], r1_ = [x + w - d / 2, y + d / 2];
      back = [a, b, r1_, r0]; left = [e, a, r0]; front = [e, c, r1_, r0]; right = [c, b, r1_];
    } else {
      const r0 = [x + w / 2, y + w / 2], r1_ = [x + w / 2, y + d - w / 2];
      back = [a, b, r0]; left = [e, a, r0, r1_]; front = [e, c, r1_]; right = [c, b, r0, r1_];
    }
    const zz = (p) => (p === a || p === b || p === c || p === e ? ze : z + h);
    const pts = (f) => f.map((p) => Z(p, zz(p)));
    k.poly(pts(back), rm.t);
    k.poly(pts(left), rm.t);
    const E = Z(e, ze), Cc = Z(c, ze), B = Z(b, ze);
    k.poly([E, Cc, B, [B[0], B[1] + th], [Cc[0], Cc[1] + th], [E[0], E[1] + th]], rm.lo);
    k.poly(pts(front), rm.l);
    k.poly(pts(right), rm.r);
    if (o.rows !== false) {
      const F = pts(front);
      for (const t of [0.4, 0.7]) k.stroke([lerp(F[0], F[F.length - 1], t), lerp(F[1], F[2], t)], rm.r, 1.4, { op: 0.8 });
    }
    return { apex: P((a[0] + c[0]) / 2, (a[1] + c[1]) / 2, z + h) };
  };
  /** Vertical cylinder; returns the top centre (screen) and screen radius. */
  k.cyl = (cx, cy, z, r, h, m, o = {}) => {
    const R = r * 1.414, [bx, by] = P(cx, cy, z), ty = by - h;
    const d = `M${r1(bx - R)} ${r1(ty)}L${r1(bx - R)} ${r1(by)}A${r1(R)} ${r1(R / 2)} 0 0 0 ${r1(bx + R)} ${r1(by)}L${r1(bx + R)} ${r1(ty)}A${r1(R)} ${r1(R / 2)} 0 0 1 ${r1(bx - R)} ${r1(ty)}Z`;
    k.shaded(d, m.l, () => {
      k.poly([[bx + R * 0.42, ty - R], [bx + R * 1.2, ty - R], [bx + R * 1.2, by + R], [bx + R * 0.42, by + R]], m.r, { ns: true });
      k.poly([[bx - R * 0.78, ty - R], [bx - R * 0.6, ty - R], [bx - R * 0.6, by + R], [bx - R * 0.78, by + R]], m.hi, { ns: true, op: 0.6 });
      if (o.bands) for (const t of o.bands) k.path(`M${r1(bx - R)} ${r1(by - h * t)}A${r1(R)} ${r1(R / 2)} 0 0 0 ${r1(bx + R)} ${r1(by - h * t)}`, "none", { sc: o.bandColor || m.lo, sw: o.bandW || 2.5 });
    }, o);
    if (!o.nocap) k.ell(bx, ty, R, R / 2, o.cap || m.t, o);
    return { top: [bx, ty], R, base: [bx, by] };
  };
  /** Cone (tower roof). o.curve bends the sides in; o.brim adds an eave ring. */
  k.cone = (cx, cy, z, r, h, m, o = {}) => {
    const R = r * 1.414, [bx, by] = P(cx, cy, z), ax = bx, ay = by - h;
    if (o.brim) k.ell(bx, by + 1, R + o.brim, (R + o.brim) / 2, m.lo);
    const q = o.curve ?? 0;
    const d =
      q > 0
        ? `M${r1(ax)} ${r1(ay)}Q${r1(bx - R * (0.12 + q * 0.2))} ${r1(by - h * (0.2 + q * 0.2))} ${r1(bx - R)} ${r1(by)}A${r1(R)} ${r1(R / 2)} 0 0 0 ${r1(bx + R)} ${r1(by)}Q${r1(bx + R * (0.12 + q * 0.2))} ${r1(by - h * (0.2 + q * 0.2))} ${r1(ax)} ${r1(ay)}Z`
        : `M${r1(ax)} ${r1(ay)}L${r1(bx - R)} ${r1(by)}A${r1(R)} ${r1(R / 2)} 0 0 0 ${r1(bx + R)} ${r1(by)}Z`;
    k.shaded(d, m.l, () => {
      k.poly([[ax, ay - 2], [bx + R * 1.3, by + R], [bx + R * 0.2, by + R]], m.r, { ns: true });
      k.poly([[ax, ay - 2], [bx - R * 0.55, by + R], [bx - R * 0.78, by + R]], m.hi, { ns: true, op: 0.55 });
      if (o.rows) for (const t of o.rows) k.path(`M${r1(bx - R * t)} ${r1(by - h * (1 - t))}A${r1(R * t)} ${r1((R * t) / 2)} 0 0 0 ${r1(bx + R * t)} ${r1(by - h * (1 - t))}`, "none", { sc: m.lo, sw: 1.6 });
    }, o);
    return [ax, ay];
  };
  /** Dome over a circle of radius r at height z; hh = screen height of the dome. */
  k.dome = (cx, cy, z, r, hh, m, o = {}) => {
    const R = r * 1.414, [bx, by] = P(cx, cy, z);
    const d = `M${r1(bx - R)} ${r1(by)}A${r1(R)} ${r1(hh)} 0 0 1 ${r1(bx + R)} ${r1(by)}A${r1(R)} ${r1(R / 2)} 0 0 1 ${r1(bx - R)} ${r1(by)}Z`;
    k.shaded(d, m.r, () => {
      k.ell(bx - R * 0.16, by - hh * 0.12, R * 0.82, hh * 0.92, m.l, { ns: true });
      k.ell(bx - R * 0.42, by - hh * 0.55, R * 0.22, hh * 0.18, m.hi, { ns: true, op: 0.8 });
      if (o.ribs) for (let i = 1; i < o.ribs; i++) {
        const t = -1 + (2 * i) / o.ribs;
        k.path(`M${r1(bx + R * t)} ${r1(by + (R / 2) * Math.sqrt(1 - t * t))}Q${r1(bx + R * t * 0.9)} ${r1(by - hh * 0.9)} ${r1(bx)} ${r1(by - hh)}`, "none", { sc: m.lo, sw: 1.5 });
      }
    }, o);
    return [bx, by - hh];
  };
  /** Shaded sphere / blob in screen coords. */
  k.sphere = (cx, cy, rx, ry, m, o = {}) => {
    k.shaded(ellD(cx, cy, rx, ry), m.r, () => {
      k.ell(cx - rx * 0.16, cy - ry * 0.16, rx * 0.84, ry * 0.84, m.l, { ns: true });
      if (o.hi !== false) k.ell(cx - rx * 0.38, cy - ry * 0.42, rx * 0.26, ry * 0.2, m.hi, { ns: true, op: 0.85 });
    }, o);
  };
  /** Ground ellipse (iso circle) at z, flat. */
  k.disc = (cx, cy, z, r, fill, o) => {
    const [bx, by] = P(cx, cy, z);
    k.ell(bx, by, r * 1.414, r * 0.707, fill, o);
  };
  /** Iso ring slab (round platform) of thickness t. */
  k.slab = (cx, cy, z, r, t, m, o = {}) => {
    k.cyl(cx, cy, z, r, t, m, { ...o, nocap: true });
    const [bx, by] = P(cx, cy, z + t);
    k.ell(bx, by, r * 1.414, r * 0.707, o.top || m.t);
  };

  // ---------- details ----------
  k.flag = (x, y, z, ph, color, o = {}) => {
    const b = P(x, y, z), t = P(x, y, z + ph);
    k.line([b, t], o.pole || C.woodD, 2.2);
    const fw = o.w ?? 18, fh = o.h ?? 11, dir = o.dir ?? 1;
    k.g("anim-flag", () => {
      const p = [t[0], t[1] + 2];
      const pts = o.pennant
        ? [p, [p[0] + dir * fw, p[1] + fh * 0.5], [p[0], p[1] + fh]]
        : [p, [p[0] + dir * fw, p[1] + 1], [p[0] + dir * fw * 0.8, p[1] + fh * 0.55], [p[0] + dir * fw, p[1] + fh + 1], [p[0], p[1] + fh]];
      k.poly(pts, color);
      k.poly([[p[0], p[1] + fh * 0.55], [p[0] + dir * fw * 0.86, p[1] + fh * 0.6], o.pennant ? [p[0] + dir * fw * 0.95, p[1] + fh * 0.53] : [p[0] + dir * fw, p[1] + fh + 1], [p[0], p[1] + fh]], shd(color, 0.3), { ns: true });
      if (o.emblem) k.circ(p[0] + dir * fw * 0.38, p[1] + fh * 0.48, Math.min(fw, fh) * 0.2, o.emblem, { ns: true });
    }, { st: `transform-origin:${dir > 0 ? "0%" : "100%"} 50%;animation-delay:-${(k.R() * 1.5).toFixed(2)}s` });
    k.circ(t[0], t[1] - 1, 2.4, C.gold);
  };
  /** Hanging banner on a face, top at v. */
  k.banner = (F, u, v, w, h, color, o = {}) => {
    k.fq(F, u - 1.5, v, u + w + 1.5, v + 2.4, C.woodD);
    k.fpoly(F, [[u, v], [u + w, v], [u + w, v - h], [u + w / 2, v - h + w * 0.35], [u, v - h]], color);
    k.fpoly(F, [[u + w * 0.62, v], [u + w, v], [u + w, v - h], [u + w * 0.62, v - h + w * 0.13]], shd(color, 0.28), { ns: true });
    if (o.emblem) k.fcirc(F, u + w / 2, v - h * 0.42, w * 0.22, o.emblem, { ns: true }, 10);
    if (o.trim !== false) k.fstroke(F, [[u + 1, v - 1.5], [u + w - 1, v - 1.5]], C.gold, 1.4);
  };
  k.smoke = (sx, sy, o = {}) => {
    const col = o.color || "#ddd6ea";
    for (let i = 0; i < 3; i++) {
      k.g("anim-smoke", () => {
        k.circ(sx + (i % 2 ? 3 : -2) * (o.s ?? 1), sy - i * 9 * (o.s ?? 1), (5 + i * 2.2) * (o.s ?? 1), i ? lit(col, 0.2) : col, { sw: 1.6, nol: true });
      }, { st: `animation-delay:-${(i * 1.1).toFixed(1)}s` });
    }
  };
  /** Four-point twinkle. */
  k.spark = (x, y, s, color = "#ffffff", o = {}) => {
    const d = `M${r1(x)} ${r1(y - s)}Q${r1(x + s * 0.18)} ${r1(y - s * 0.18)} ${r1(x + s)} ${r1(y)}Q${r1(x + s * 0.18)} ${r1(y + s * 0.18)} ${r1(x)} ${r1(y + s)}Q${r1(x - s * 0.18)} ${r1(y + s * 0.18)} ${r1(x - s)} ${r1(y)}Q${r1(x - s * 0.18)} ${r1(y - s * 0.18)} ${r1(x)} ${r1(y - s)}Z`;
    fl.push(`<path d="${d}" fill="${cf(color)}" stroke="none" class="${o.cls ?? "anim-glow"}" style="animation-delay:-${(k.R() * 2).toFixed(2)}s"/>`);
  };
  k.lamp = (x, y, z, o = {}) => {
    const b = P(x, y, z), h = o.h ?? 26, t = [b[0], b[1] - h];
    k.line([b, t], C.iron, 2.2);
    k.glow(t[0], t[1] - 3, 16, 14, o.color || C.gold, 0.7, { cls: "anim-glow" });
    k.poly([[t[0] - 3.5, t[1] + 1], [t[0] + 3.5, t[1] + 1], [t[0] + 2.5, t[1] - 7], [t[0] - 2.5, t[1] - 7]], o.color || C.glass);
    k.poly([[t[0] - 4.5, t[1] - 7], [t[0] + 4.5, t[1] - 7], [t[0], t[1] - 11]], C.iron);
  };
  k.barrel = (x, y, z, s = 1, m = mat(C.wood)) => {
    const c = k.cyl(x, y, z, 5 * s, 12 * s, m, { bands: [0.2, 0.8], bandColor: C.iron, bandW: 1.6 });
    return c;
  };
  k.crate = (x, y, z, s = 10, m = mat(C.woodL)) => {
    const b = k.box(x - s / 2, y - s / 2, z, s, s, s, m);
    k.fstroke(b.L, [[1.5, 1.5], [s - 1.5, s - 1.5]], m.lo, 1.4);
    k.fstroke(b.R, [[1.5, 1.5], [s - 1.5, s - 1.5]], m.lo, 1.4);
    return b;
  };
  k.bush = (x, y, z, r = 7, col = C.green) => {
    const [bx, by] = P(x, y, z), m = mat(col, 0.28, 0.4);
    k.sphere(bx - r * 0.6, by - r * 0.55, r * 0.8, r * 0.7, m, { hi: false });
    k.sphere(bx + r * 0.55, by - r * 0.5, r * 0.75, r * 0.65, m, { hi: false });
    k.sphere(bx, by - r * 0.95, r, r * 0.85, m);
  };
  k.tree = (x, y, z, s = 1, kind = "round", col) => {
    const [bx, by] = P(x, y, z);
    if (kind === "pine") {
      const m = mat(col || C.greenD, 0.3, 0.42);
      k.line([[bx, by], [bx, by - 8 * s]], C.woodD, 3 * s);
      for (let i = 0; i < 3; i++) {
        const w = (13 - i * 3) * s, yy = by - (6 + i * 9) * s, hh = 14 * s;
        k.shaded(`M${r1(bx)} ${r1(yy - hh)}L${r1(bx + w)} ${r1(yy)}Q${r1(bx)} ${r1(yy + 4 * s)} ${r1(bx - w)} ${r1(yy)}Z`, m.l, () => {
          k.poly([[bx, yy - hh - 2], [bx + w + 2, yy + 6], [bx + w * 0.15, yy + 6]], m.r, { ns: true });
        });
      }
      return;
    }
    const m = mat(col || C.green, 0.3, 0.42);
    k.line([[bx, by], [bx, by - 10 * s]], C.woodD, 3.4 * s);
    k.sphere(bx - 6 * s, by - 14 * s, 8 * s, 7 * s, m, { hi: false });
    k.sphere(bx + 6 * s, by - 15 * s, 8 * s, 7 * s, m, { hi: false });
    k.sphere(bx, by - 22 * s, 10 * s, 9 * s, m);
  };
  k.rock = (x, y, z, s = 6, col = C.stone) => {
    const [bx, by] = P(x, y, z), m = mat(col, 0.3, 0.38);
    const pts = [[bx - s * 1.3, by], [bx - s * 1.1, by - s * 0.8], [bx - s * 0.3, by - s * 1.3], [bx + s * 0.7, by - s * 1.1], [bx + s * 1.3, by - s * 0.3], [bx + s * 1.1, by + s * 0.3], [bx - s * 0.4, by + s * 0.45]];
    k.poly(pts, m.l);
    k.poly([[bx - s * 0.1, by - s * 0.5], [bx + s * 0.7, by - s * 1.1], [bx + s * 1.3, by - s * 0.3], [bx + s * 1.1, by + s * 0.3], [bx + s * 0.1, by + s * 0.3]], m.r, { ns: true });
    k.poly([[bx - s * 1.1, by - s * 0.8], [bx - s * 0.3, by - s * 1.3], [bx + s * 0.7, by - s * 1.1], [bx - s * 0.1, by - s * 0.5]], m.t, { ns: true });
    k.path(dPoly(pts), "none", { nol: true });
  };
  /** Neon tube lettering: strokes in a 0..1 box (x right, y down), drawn on face F. */
  k.neon = (F, strokes, u, v, w, h, color, o = {}) => {
    const map = ([sx, sy]) => F(u + sx * w, v + h - sy * h);
    for (const pass of [[o.w1 ?? 6, 0.3, color], [o.w2 ?? 3, 1, color], [1.1, 1, "#ffffff"]]) {
      for (const s of strokes) fl.push(`<path d="${dLine(s.map(map))}" fill="none" stroke="${cf(pass[2])}" stroke-width="${pass[0]}" stroke-linecap="round" stroke-linejoin="round" opacity="${pass[1]}"${o.cls ? ` class="${o.cls}"` : ""}/>`);
    }
  };

  /**
   * An invisible circle centred on (cx, cy): put one in a rotating group so its fill-box is
   * centred on the pivot (anim-spin / anim-tick / anim-needle / anim-tip then turn about it).
   */
  k.pivot = (cx, cy, r) => fl.push(`<circle cx="${r1(cx)}" cy="${r1(cy)}" r="${r1(r)}" fill="none" stroke="none" data-nobox="1"/>`);

  // ---------- Send brand motifs (screen coords unless noted; see STYLE.md) ----------
  /** The $SEND coin seen face-on: lime face, gold-deep edge, ink "S". r = face radius. */
  k.sendCoin = (cx, cy, r, o = {}) => {
    const edge = Math.max(1.6, r * 0.24);
    const face = o.face || C.lime2, rim = o.edge || C.limeD;
    k.path(`M${r1(cx - r)} ${r1(cy)}L${r1(cx - r)} ${r1(cy + edge)}A${r1(r)} ${r1(r * (o.squash ?? 1))} 0 0 0 ${r1(cx + r)} ${r1(cy + edge)}L${r1(cx + r)} ${r1(cy)}Z`, rim, o);
    k.ell(cx, cy, r, r * (o.squash ?? 1), face, o);
    k.flat(() => {
      if (r >= 4) k.ell(cx, cy, r * 0.8, r * 0.8 * (o.squash ?? 1), "none", { sc: lit(face, 0.5), sw: Math.max(0.8, r * 0.1), nol: true, op: 0.85 });
      if (r >= 3.5) k.sMark(cx, cy, r * 0.62, INK, o.squash ?? 1);
    });
  };
  /** A chunky "S" (the Send mark) in screen coords, height ≈ 2s. */
  k.sMark = (cx, cy, s, color = INK, sq = 1) => {
    const p = (x, y) => `${r1(cx + x * s)} ${r1(cy + y * s * sq)}`;
    const d = `M${p(0.62, -0.62)}Q${p(0.3, -0.98)} ${p(-0.14, -0.94)}Q${p(-0.7, -0.86)} ${p(-0.66, -0.36)}Q${p(-0.62, 0.02)} ${p(-0.02, 0.1)}Q${p(0.3, 0.14)} ${p(0.3, 0.36)}Q${p(0.28, 0.56)} ${p(0.02, 0.56)}Q${p(-0.34, 0.56)} ${p(-0.58, 0.28)}L${p(-0.8, 0.62)}Q${p(-0.4, 1)} ${p(0.06, 0.98)}Q${p(0.72, 0.94)} ${p(0.72, 0.36)}Q${p(0.7, -0.08)} ${p(0.06, -0.2)}Q${p(-0.24, -0.26)} ${p(-0.22, -0.44)}Q${p(-0.2, -0.6)} ${p(0.02, -0.6)}Q${p(0.26, -0.6)} ${p(0.42, -0.4)}Z`;
    fl.push(`<path d="${d}" fill="${cf(color)}" stroke="none"/>`);
  };
  /** A stack of n $SEND coins standing on the ground at world (x, y, z); r = coin radius (world). */
  k.coinStack = (x, y, z, n = 3, r = 4.5, o = {}) => {
    const th = o.th ?? 2.2;
    let top;
    for (let i = 0; i < n; i++) {
      const c = k.cyl(x, y, z + i * th, r, th, mat(o.color || C.lime2, 0.3, 0.32), { cap: i === n - 1 ? undefined : undefined, nocap: i < n - 1, sw: 1.4 });
      top = c.top;
    }
    k.flat(() => k.sMark(top[0], top[1], r * 0.62, shd(o.color || C.lime2, 0.6), 0.5));
    return top;
  };
  /** The ETH gem (an octahedron, ETH-logo style) standing with its centre at (cx, cy); s ≈ half height. */
  k.ethGem = (cx, cy, s, o = {}) => {
    const w = s * 0.62, m = o.mid ?? 0.12;
    const T = [cx, cy - s], B = [cx, cy + s], L = [cx - w, cy + m * s], R = [cx + w, cy + m * s], Mf = [cx, cy + (m + 0.32) * s];
    k.poly([T, R, B, L], o.color || "#8ea6ff", o);
    k.flat(() => {
      k.poly([T, L, Mf], o.light || "#c9d6ff", { ns: true });
      k.poly([T, R, Mf], o.color || "#8ea6ff", { ns: true });
      k.poly([L, Mf, B], o.dark || "#5a6fd6", { ns: true, op: 0.85 });
      k.poly([R, Mf, B], o.deep || "#3c4fb0", { ns: true });
      k.stroke([L, Mf, R], "#ffffff", 0.9, { op: 0.6 });
    });
  };
  /** The Send rocket (as in the logo): lime body, white porthole, fins, flame. Screen coords; tip at (cx, cy - 1.6s) rotated by deg. */
  k.rocket = (cx, cy, s, o = {}) => {
    const a = ((o.deg ?? 0) * Math.PI) / 180, ca = Math.cos(a), sa = Math.sin(a);
    const T = (x, y) => [cx + (x * ca - y * sa) * s, cy + (x * sa + y * ca) * s];
    const body = [T(0, -1.6), T(0.42, -1.05), T(0.5, -0.2), T(0.42, 0.55), T(-0.42, 0.55), T(-0.5, -0.2), T(-0.42, -1.05)];
    const lime = o.color || C.lime2;
    if (o.flame !== false) {
      k.g(o.flameCls ?? "anim-flicker", () => {
        k.poly([T(-0.3, 0.6), T(0.3, 0.6), T(0, 1.55)], "#ff8a2a", { nol: true, sw: 1.2 });
        k.poly([T(-0.15, 0.62), T(0.15, 0.62), T(0, 1.15)], "#ffe066", { ns: true });
      }, { st: "transform-origin:50% 0%" });
    }
    k.poly([T(-0.42, 0.1), T(-0.9, 0.62), T(-0.86, 0.9), T(-0.4, 0.55)], shd(lime, 0.25));
    k.poly([T(0.42, 0.1), T(0.9, 0.62), T(0.86, 0.9), T(0.4, 0.55)], shd(lime, 0.4));
    k.path(dPoly(body), lime);
    k.flat(() => {
      k.poly([T(0, -1.6), T(0.42, -1.05), T(0.5, -0.2), T(0.42, 0.55), T(0.12, 0.55), T(0.2, -0.2), T(0.12, -1.0)], shd(lime, 0.28), { ns: true });
      k.poly([T(-0.3, -1.0), T(-0.2, -1.2), T(-0.28, -0.3), T(-0.38, -0.3)], lit(lime, 0.6), { ns: true, op: 0.8 });
      k.stroke([T(-0.44, -0.95), T(0.44, -0.95)], shd(lime, 0.45), Math.max(0.8, s * 0.06));
    });
    const w = T(0, -0.5);
    k.circ(w[0], w[1], 0.24 * s, "#ffffff", { sw: Math.max(1, s * 0.07) });
    k.flat(() => k.circ(w[0] - 0.06 * s, w[1] - 0.06 * s, 0.08 * s, C.diaL, { ns: true }));
  };
  /** Sendy, the lime rocket-egg mascot: big eyes, a grin, rosy cheeks, a flame. Screen coords: body centre (cx, cy), s = body half-width. */
  k.sendy = (cx, cy, s, o = {}) => {
    const lime = C.lime2, h = s * 1.3;
    if (o.flame !== false) {
      k.g(o.flameCls ?? "anim-flicker", () => {
        k.path(`M${r1(cx - s * 0.36)} ${r1(cy + h * 0.78)}Q${r1(cx)} ${r1(cy + h * 1.9)} ${r1(cx + s * 0.36)} ${r1(cy + h * 0.78)}Z`, "#ff8a2a", { sw: 1.2, nol: true });
        k.path(`M${r1(cx - s * 0.18)} ${r1(cy + h * 0.82)}Q${r1(cx)} ${r1(cy + h * 1.45)} ${r1(cx + s * 0.18)} ${r1(cy + h * 0.82)}Z`, "#ffe066", { ns: true });
      }, { st: "transform-origin:50% 0%" });
    }
    if (o.arms !== false) {
      k.line([[cx - s * 0.92, cy + h * 0.1], [cx - s * 1.45, cy - h * (o.wave ? 0.7 : -0.05)]], lime, Math.max(1.6, s * 0.2), { cap: "round" });
      k.line([[cx + s * 0.92, cy + h * 0.1], [cx + s * 1.45, cy + h * 0.15]], lime, Math.max(1.6, s * 0.2), { cap: "round" });
      k.circ(cx - s * 1.5, cy - h * (o.wave ? 0.76 : -0.05), s * 0.18, lime);
      k.circ(cx + s * 1.5, cy + h * 0.17, s * 0.18, lime);
    }
    // the egg: pointed top, round bottom
    const egg = `M${r1(cx)} ${r1(cy - h)}Q${r1(cx + s * 0.55)} ${r1(cy - h * 0.62)} ${r1(cx + s)} ${r1(cy + h * 0.1)}Q${r1(cx + s * 1.02)} ${r1(cy + h * 0.86)} ${r1(cx)} ${r1(cy + h * 0.86)}Q${r1(cx - s * 1.02)} ${r1(cy + h * 0.86)} ${r1(cx - s)} ${r1(cy + h * 0.1)}Q${r1(cx - s * 0.55)} ${r1(cy - h * 0.62)} ${r1(cx)} ${r1(cy - h)}Z`;
    k.shaded(egg, lime, () => {
      k.ell(cx + s * 0.55, cy + h * 0.2, s * 0.62, h * 0.9, shd(lime, 0.22), { ns: true });
      k.ell(cx - s * 0.42, cy - h * 0.32, s * 0.2, h * 0.3, lit(lime, 0.65), { ns: true, op: 0.8 });
    });
    k.flat(() => {
      const ey = cy - h * 0.12, ex = s * 0.36, er = s * 0.3;
      for (const sx of [-1, 1]) {
        k.ell(cx + sx * ex, ey, er, er * 1.15, "#ffffff", { sc: INK, sw: Math.max(0.8, s * 0.07) });
        k.circ(cx + sx * ex + er * 0.25, ey + er * 0.1, er * 0.55, INK, { ns: true });
        k.circ(cx + sx * ex + er * 0.42, ey - er * 0.12, er * 0.2, "#ffffff", { ns: true });
        k.ell(cx + sx * s * 0.62, cy + h * 0.22, s * 0.16, s * 0.1, "#ff8fb0", { ns: true, op: 0.85 });
      }
      k.path(`M${r1(cx - s * 0.36)} ${r1(cy + h * 0.2)}Q${r1(cx)} ${r1(cy + h * 0.62)} ${r1(cx + s * 0.36)} ${r1(cy + h * 0.2)}Z`, INK, { ns: true });
      k.path(`M${r1(cx - s * 0.16)} ${r1(cy + h * 0.42)}Q${r1(cx)} ${r1(cy + h * 0.56)} ${r1(cx + s * 0.16)} ${r1(cy + h * 0.42)}Q${r1(cx)} ${r1(cy + h * 0.36)} ${r1(cx - s * 0.16)} ${r1(cy + h * 0.42)}Z`, "#ff6b8a", { ns: true });
      k.stroke([[cx - ex - er * 0.9, ey - er * 1.5], [cx - ex + er * 0.6, ey - er * 1.25]], INK, Math.max(1, s * 0.09));
      k.stroke([[cx + ex - er * 0.6, ey - er * 1.25], [cx + ex + er * 0.9, ey - er * 1.5]], INK, Math.max(1, s * 0.09));
    });
  };
  /** Chain links along a screen polyline (lock vaults, chained doors). */
  k.chain = (pts, o = {}) => {
    const link = o.link ?? 5, col = o.color || C.steel, w = o.w ?? 1.8;
    for (let i = 0; i < pts.length - 1; i++) {
      const [a, b] = [pts[i], pts[i + 1]], L = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.round(L / link));
      const ux = (b[0] - a[0]) / L, uy = (b[1] - a[1]) / L;
      for (let j = 0; j < n; j++) {
        const t = (j + 0.5) / n, cx = a[0] + (b[0] - a[0]) * t, cy = a[1] + (b[1] - a[1]) * t;
        const rx = link * 0.62, ry = j % 2 ? link * 0.2 : link * 0.34;
        const ang = (Math.atan2(uy, ux) * 180) / Math.PI;
        push(`<ellipse cx="${r1(cx)}" cy="${r1(cy)}" rx="${r1(rx)}" ry="${r1(ry)}" transform="rotate(${r1(ang)} ${r1(cx)} ${r1(cy)})" fill="none" stroke-width="${w + OLW * 0.6}"/>`,
          `<ellipse cx="${r1(cx)}" cy="${r1(cy)}" rx="${r1(rx)}" ry="${r1(ry)}" transform="rotate(${r1(ang)} ${r1(cx)} ${r1(cy)})" fill="none" stroke="${INK}" stroke-width="${w + 2}"/><ellipse cx="${r1(cx)}" cy="${r1(cy)}" rx="${r1(rx)}" ry="${r1(ry)}" transform="rotate(${r1(ang)} ${r1(cx)} ${r1(cy)})" fill="none" stroke="${cf(j % 2 ? shd(col, 0.2) : col)}" stroke-width="${w}"/>`, o);
      }
    }
  };
  /** A parachute carrying a payload: canopy top centre at (cx, cy), s = canopy half-width. payload: "coin" | "crate" | fn(px, py). */
  k.parachute = (cx, cy, s, color = C.lime2, o = {}) => {
    const h = s * 0.62, py = cy + s * 1.55;
    k.flat(() => {
      for (const t of [-1, -0.33, 0.33, 1]) k.stroke([[cx + t * s * 0.98, cy + h * 0.02], [cx + t * s * 0.18, py - s * 0.2]], INK, Math.max(0.7, s * 0.06));
    });
    k.path(`M${r1(cx - s)} ${r1(cy + h * 0.05)}Q${r1(cx - s)} ${r1(cy - h)} ${r1(cx)} ${r1(cy - h)}Q${r1(cx + s)} ${r1(cy - h)} ${r1(cx + s)} ${r1(cy + h * 0.05)}Q${r1(cx + s * 0.5)} ${r1(cy - h * 0.18)} ${r1(cx)} ${r1(cy + h * 0.05)}Q${r1(cx - s * 0.5)} ${r1(cy - h * 0.18)} ${r1(cx - s)} ${r1(cy + h * 0.05)}Z`, color);
    k.flat(() => {
      k.path(`M${r1(cx)} ${r1(cy - h)}Q${r1(cx + s)} ${r1(cy - h)} ${r1(cx + s)} ${r1(cy + h * 0.05)}Q${r1(cx + s * 0.5)} ${r1(cy - h * 0.18)} ${r1(cx)} ${r1(cy + h * 0.05)}Z`, shd(color, 0.25), { ns: true });
      k.path(`M${r1(cx - s * 0.36)} ${r1(cy - h * 0.92)}Q${r1(cx - s * 0.34)} ${r1(cy - h * 0.2)} ${r1(cx - s * 0.2)} ${r1(cy - h * 0.02)}`, "none", { sc: o.stripe || "#ffffff", sw: Math.max(1, s * 0.16), op: 0.85 });
    });
    if (typeof o.payload === "function") o.payload(cx, py);
    else if (o.payload === "crate") k.poly([[cx - s * 0.3, py - s * 0.3], [cx + s * 0.3, py - s * 0.3], [cx + s * 0.3, py + s * 0.22], [cx - s * 0.3, py + s * 0.22]], C.woodL, { sw: 1.2 });
    else k.sendCoin(cx, py, s * 0.36);
  };
  /** A round gauge dial with a needle (group class `needle` animates it). Screen coords. */
  k.dial = (cx, cy, r, o = {}) => {
    k.circ(cx, cy, r, o.face || C.cream, { sw: o.sw ?? 1.6 });
    k.flat(() => {
      const zones = o.zones || [[C.red, 200, 250], [C.gold, 250, 300], [C.lime2, 300, 340]];
      for (const [c, a0, a1] of zones) {
        const p = arcPts(cx, cy, r * 0.74, r * 0.74, (a0 * Math.PI) / 180, (a1 * Math.PI) / 180, 6);
        k.stroke(p, c, Math.max(1.4, r * 0.22));
      }
      for (let i = 0; i <= 6; i++) {
        const a = ((200 + (140 * i) / 6) * Math.PI) / 180;
        k.stroke([[cx + Math.cos(a) * r * 0.56, cy + Math.sin(a) * r * 0.56], [cx + Math.cos(a) * r * 0.42, cy + Math.sin(a) * r * 0.42]], INK, 0.9);
      }
    });
    k.g(o.cls ?? "anim-needle", () => {
      k.pivot(cx, cy, r * 0.84);
      const a = ((o.at ?? 290) * Math.PI) / 180;
      k.poly([[cx - Math.sin(a) * r * 0.08, cy + Math.cos(a) * r * 0.08], [cx + Math.cos(a) * r * 0.82, cy + Math.sin(a) * r * 0.82], [cx + Math.sin(a) * r * 0.08, cy - Math.cos(a) * r * 0.08]], o.needle || C.red, { ns: true });
      k.circ(cx, cy, r * 0.14, INK, { ns: true });
    }, { st: `animation-delay:-${(R() * 3).toFixed(2)}s` });
  };
  /** A price chart on face F (u, v = bottom-left, w × h): dark screen, lime line rising, gold dots. */
  k.chart = (F, u, v, w, h, o = {}) => {
    k.fq(F, u, v, u + w, v + h, o.screen || C.ink3, { sw: 1.4 });
    const ys = o.ys || [0.25, 0.4, 0.32, 0.55, 0.5, 0.72, 0.85];
    const pts = ys.map((y, i) => F(u + 1.5 + ((w - 3) * i) / (ys.length - 1), v + 1.5 + (h - 3) * y));
    k.flat(() => {
      k.stroke([F(u + 1, v + h * 0.5), F(u + w - 1, v + h * 0.5)], "#ffffff", 0.6, { op: 0.2 });
      k.stroke(pts, o.color || C.lime2, Math.max(1.4, h * 0.12), { cls: o.cls });
      const e = pts[pts.length - 1];
      k.circ(e[0], e[1], Math.max(1.2, h * 0.1), o.dot || C.gold, { ns: true, cls: "anim-glow" });
    });
  };
  /** The category signpost: an ink post standing at world (x, y, 0) with the category token on top (see style.js). */
  k.signpost = (drawToken, x, y, o = {}) => {
    const h = o.h ?? 34, r = o.r ?? 12;
    const b = P(x, y, 0), t = P(x, y, h);
    k.disc(x, y, 0, 3.4, shd(o.ground || "#444", 0.3), { ns: true, op: 0.55 });
    k.line([b, t], C.ink3, 3.2);
    k.flat(() => k.stroke([[b[0] - 0.7, b[1] - 1], [t[0] - 0.7, t[1] + r * 0.6]], C.ink5 || "#3a4032", 1, { op: 0.9 }));
    drawToken(t[0], t[1] - r * 0.92, r);
    return [t[0], t[1] - r * 0.92];
  };

  // ---------- ghost (ruin / hologram) ----------
  k.olList = () => [...ol, ...gol];
  k.ghost = (olm, { fill, rim, fillOp = 0.2, rimOp = 0.9, dash = "6 5", scan = false } = {}) => {
    const mid = id + "m" + n++;
    const body = olm.join("");
    defs.set(mid, { key: mid, markup: `<mask id="${mid}" maskUnits="userSpaceOnUse" x="-600" y="-900" width="1200" height="1400"><rect x="-600" y="-900" width="1200" height="1400" fill="#fff"/><g fill="#000" stroke="#000" stroke-width="${OLW - 1}">${body}</g></mask>` });
    let s = `<g fill="${cf(fill)}" stroke="${cf(fill)}" stroke-width="${OLW - 1}" opacity="${fillOp}">${body}</g>`;
    if (scan) {
      const cid = id + "c" + n++;
      defs.set(cid, { key: cid, markup: `<clipPath id="${cid}">${body}</clipPath>` });
      let lines = "";
      for (let yy = -400; yy < 50; yy += 5) lines += `M-130 ${yy}H130`;
      s += `<path data-nobox="1" clip-path="url(#${cid})" d="${lines}" stroke="${cf(rim)}" stroke-width="1.2" opacity=".28" fill="none"/>`;
    }
    s += `<g mask="url(#${mid})" fill="none" stroke="${cf(rim)}" stroke-width="${OLW + 7}" stroke-dasharray="${dash}" opacity="${rimOp}">${body}</g>`;
    fl.push(s);
  };

  // ---------- output ----------
  k.defs = () => (defs.size ? `<defs>${[...defs.values()].map((v) => v.markup).join("")}</defs>` : "");
  k.body = () =>
    under.join("") +
    `<g fill="${INK}" stroke="${INK}" stroke-width="${OLW}" stroke-linejoin="round" stroke-linecap="round">${ol.join("")}</g>` +
    `<g stroke="${INK}" stroke-width="${ILW}" stroke-linejoin="round" stroke-linecap="round">${fl.join("")}</g>`;
  k.svg = ({ w, h, ax, ay, attrs = "" }) =>
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" overflow="visible"${attrs}>${k.defs()}<g transform="translate(${ax} ${ay})">${k.body()}</g></svg>`;
  return k;
}

/** Bounds of the art inside a kit SVG (local coords, i.e. relative to the anchor). Glows count at 85%. */
export function svgBounds(svg) {
  const body = svg.replace(/<defs>[\s\S]*?<\/defs>/g, "");
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const add = (x, y, m = 0) => {
    if (x - m < x0) x0 = x - m;
    if (y - m < y0) y0 = y - m;
    if (x + m > x1) x1 = x + m;
    if (y + m > y1) y1 = y + m;
  };
  for (const el of body.matchAll(/<(path|ellipse)\b([^>]*?)\/?>/g)) {
    const a = el[2];
    if (a.includes("data-nobox") || a.includes("clip-path")) continue;
    const sw = +(a.match(/stroke-width="([\d.]+)"/)?.[1] ?? 0);
    const m = Math.max(OLW / 2, sw / 2);
    if (el[1] === "ellipse") {
      const g = (n) => +(a.match(new RegExp(` ${n}="(-?[\\d.]+)"`))?.[1] ?? 0);
      const f = a.includes("url(") ? 0.85 : 1;
      add(g("cx") - g("rx") * f, g("cy") - g("ry") * f, f < 1 ? 0 : m);
      add(g("cx") + g("rx") * f, g("cy") + g("ry") * f, f < 1 ? 0 : m);
      continue;
    }
    const d = a.match(/ d="([^"]*)"/)?.[1];
    if (!d) continue;
    const t = d.match(/[MLQAHVZ]|-?[\d.]+(?:e-?\d+)?/g);
    let i = 0, cx = 0, cy = 0, cmd = "M";
    const num = () => +t[i++];
    while (i < t.length) {
      if (/[A-Z]/.test(t[i])) cmd = t[i++];
      if (cmd === "Z") continue;
      if (cmd === "M" || cmd === "L") { cx = num(); cy = num(); add(cx, cy, m); }
      else if (cmd === "H") { cx = num(); add(cx, cy, m); }
      else if (cmd === "V") { cy = num(); add(cx, cy, m); }
      else if (cmd === "Q") { add(num(), num(), m); cx = num(); cy = num(); add(cx, cy, m); }
      else if (cmd === "A") {
        const rx = num(), ry = num(); num(); num(); const sweep = num(); const nx = num(), ny = num();
        if (Math.abs(ny - cy) < 0.5) {
          const right = nx > cx;
          const yy = (right ? sweep === 0 : sweep === 1) ? cy + ry : cy - ry;
          add((cx + nx) / 2, yy, m);
        } else { add(nx, ny - ry, m); add(nx, ny + ry, m); add(nx - rx, ny, m); add(nx + rx, ny, m); }
        cx = nx; cy = ny; add(cx, cy, m);
      } else i++;
    }
  }
  return [x0, y0, x1, y1].map((v) => Math.round(v * 10) / 10);
}

export { mat, lit, shd, mix, C, INK };
