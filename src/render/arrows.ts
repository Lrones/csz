import { textSegs } from '../model/label-parser';
import { isHalfHead, isPair, partsOf, type Arrow, type ArrowParts, type HeadStyle, type Point } from '../model/molecule';
import { layoutSegs, segTspans } from './render';
import type { DrawingStyle } from './style';

/**
 * Scheme arrows (reaction, equilibrium, resonance, retrosynthesis) and the conditions written
 * above and below them. Sizes in pt follow the style's line width with ChemDraw's default
 * arrowhead proportions (CDXML HeadSize 1000, ArrowheadCenterSize 875, ArrowheadWidth 250,
 * i.e. in hundredths of a per cent of the line width), so the heads match the bonds.
 */

const fmt = (v: number) => (Math.round(v * 100) / 100).toString();
/** Line height of condition text, as a multiple of the font size (same as text boxes). */
const LINE = 1.25;

export interface ArrowMetrics {
  /** Head length from the tip to the back corners. */
  head: number;
  /** Head length from the tip to the notch where the shaft ends. */
  center: number;
  /** Half the width of a full head. */
  width: number;
  /** Distance between the two shafts of an equilibrium arrow. */
  eqGap: number;
  /** Half the distance between the two lines of a retrosynthetic arrow. */
  retroHalf: number;
}

export function arrowMetrics(style: DrawingStyle): ArrowMetrics {
  const lw = style.lineWidth;
  return { head: 10 * lw, center: 8.75 * lw, width: 2.5 * lw, eqGap: 4 * lw, retroHalf: Math.max(1.6 * lw, style.bondLength * 0.07) };
}

interface Frame {
  t: Point;
  h: Point;
  /** Unit vector from tail to head (the chord). */
  d: Point;
  /** Unit normal towards the "above" side (screen up; for a vertical arrow: right). */
  n: Point;
  len: number;
  /** +1 / −1: n is d turned this way; curved arrows turn their local tangents the same way. */
  turn: number;
}

/** Chord direction, normal and length of an arrow in pt. */
function frame(a: Arrow, k: number): Frame {
  const t = { x: a.x1 * k, y: a.y1 * k };
  const h = { x: a.x2 * k, y: a.y2 * k };
  const len = Math.hypot(h.x - t.x, h.y - t.y) || 1e-9;
  const d = { x: (h.x - t.x) / len, y: (h.y - t.y) / len };
  let n = { x: d.y, y: -d.x };
  let turn = 1;
  if (n.y > 1e-6 || (Math.abs(n.y) <= 1e-6 && n.x < 0)) {
    n = { x: -n.x, y: -n.y };
    turn = -1;
  }
  return { t, h, d, n, len, turn };
}

const at = (p: Point, d: Point, s: number, n?: Point, u = 0): Point => ({ x: p.x + d.x * s + (n ? n.x * u : 0), y: p.y + d.y * s + (n ? n.y * u : 0) });
const pt = (p: Point) => `${fmt(p.x)} ${fmt(p.y)}`;
const unit = (x: number, y: number): Point => {
  const l = Math.hypot(x, y) || 1e-9;
  return { x: x / l, y: y / l };
};

export interface Cubic {
  p0: Point;
  c1: Point;
  c2: Point;
  p3: Point;
}

/**
 * The arrow's centre line as cubic Bézier segments (model units): one straight segment, or a
 * smooth curve through the `via` points (Catmull-Rom tangents unless a point has a handle).
 */
export function arrowBeziers(a: Arrow): Cubic[] {
  const P: Point[] = [{ x: a.x1, y: a.y1 }, ...(a.via ?? []).map((v) => ({ x: v.x, y: v.y })), { x: a.x2, y: a.y2 }];
  if (P.length === 2) {
    const [p0, p3] = P;
    return [{ p0, c1: { x: p0.x + (p3.x - p0.x) / 3, y: p0.y + (p3.y - p0.y) / 3 }, c2: { x: p0.x + ((p3.x - p0.x) * 2) / 3, y: p0.y + ((p3.y - p0.y) * 2) / 3 }, p3 }];
  }
  // One through point without a tangent handle: a circular arc through the three points, so
  // the arrow bends evenly from end to end (no kink at the ends).
  if (P.length === 3 && !a.t1 && !a.t2 && (a.via![0].hx === undefined || a.via![0].hy === undefined)) {
    const arc = arcBeziers(P[0], P[1], P[2]);
    if (arc) return arc;
  }
  // Outgoing handle of every point: the point's own, or a third of the Catmull-Rom tangent.
  const handle = (i: number): Point => {
    const v = i > 0 && i < P.length - 1 ? a.via![i - 1] : undefined;
    if (v && v.hx !== undefined && v.hy !== undefined) return { x: v.hx, y: v.hy };
    const prev = P[Math.max(0, i - 1)];
    const next = P[Math.min(P.length - 1, i + 1)];
    const f = i === 0 || i === P.length - 1 ? 1 / 3 : 1 / 6;
    return { x: (next.x - prev.x) * f, y: (next.y - prev.y) * f };
  };
  // Control point after point i, and before point i (own controls where set).
  const last = P.length - 1;
  const after = (i: number): Point => {
    if (i === 0 && a.t1) return { x: P[0].x + a.t1.x, y: P[0].y + a.t1.y };
    const h = handle(i);
    return { x: P[i].x + h.x, y: P[i].y + h.y };
  };
  const before = (i: number): Point => {
    if (i === last && a.t2) return { x: P[last].x + a.t2.x, y: P[last].y + a.t2.y };
    const v = i > 0 && i < last ? a.via![i - 1] : undefined;
    if (v && v.hx !== undefined && v.ix !== undefined && v.iy !== undefined) return { x: v.x + v.ix, y: v.y + v.iy };
    const h = handle(i);
    return { x: P[i].x - h.x, y: P[i].y - h.y };
  };
  const out: Cubic[] = [];
  for (let i = 0; i < last; i++) out.push({ p0: P[i], c1: after(i), c2: before(i + 1), p3: P[i + 1] });
  return out;
}

/** The circular arc from p0 through m to p3 as two cubic Béziers (split at m), or null if straight. */
function arcBeziers(p0: Point, m: Point, p3: Point): Cubic[] | null {
  const d = 2 * (p0.x * (m.y - p3.y) + m.x * (p3.y - p0.y) + p3.x * (p0.y - m.y));
  const span = Math.hypot(p3.x - p0.x, p3.y - p0.y);
  if (Math.abs(d) < 1e-6 * Math.max(1, span * span)) return null;
  const sq = (q: Point) => q.x * q.x + q.y * q.y;
  const c = {
    x: (sq(p0) * (m.y - p3.y) + sq(m) * (p3.y - p0.y) + sq(p3) * (p0.y - m.y)) / d,
    y: (sq(p0) * (p3.x - m.x) + sq(m) * (p0.x - p3.x) + sq(p3) * (m.x - p0.x)) / d,
  };
  const r = Math.hypot(p0.x - c.x, p0.y - c.y);
  // Direction of travel: the sign of the turn from p0 over m to p3.
  const dir = Math.sign((m.x - p0.x) * (p3.y - m.y) - (m.y - p0.y) * (p3.x - m.x)) || 1;
  const ang = (q: Point) => Math.atan2(q.y - c.y, q.x - c.x);
  const sweep = (from: number, to: number) => {
    let s = (to - from) * dir;
    while (s < 0) s += 2 * Math.PI;
    while (s >= 2 * Math.PI) s -= 2 * Math.PI;
    return s * dir;
  };
  const piece = (a0: number, a1: number): Cubic[] => {
    const sw = sweep(a0, a1);
    // Arcs over 90° are split so the cubic stays close to the circle.
    // One cubic per half arc up to 180° (close enough to the circle, and a point inserted later
    // keeps the shape exactly); larger arcs are split.
    const n = Math.max(1, Math.ceil(Math.abs(sw) / Math.PI));
    const out: Cubic[] = [];
    for (let i = 0; i < n; i++) {
      const t0 = a0 + (sw * i) / n;
      const t1 = a0 + (sw * (i + 1)) / n;
      const k = (4 / 3) * Math.tan((t1 - t0) / 4) * r;
      const q0 = { x: c.x + r * Math.cos(t0), y: c.y + r * Math.sin(t0) };
      const q3 = { x: c.x + r * Math.cos(t1), y: c.y + r * Math.sin(t1) };
      out.push({
        p0: q0,
        c1: { x: q0.x - k * Math.sin(t0), y: q0.y + k * Math.cos(t0) },
        c2: { x: q3.x + k * Math.sin(t1), y: q3.y - k * Math.cos(t1) },
        p3: q3,
      });
    }
    return out;
  };
  const out = [...piece(ang(p0), ang(m)), ...piece(ang(m), ang(p3))];
  // Exact end points (no rounding drift).
  out[0].p0 = p0;
  out[out.length - 1].p3 = p3;
  return out;
}

const bez = (c: Cubic, t: number): Point => {
  const u = 1 - t;
  const [a, b, cc, d] = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t];
  return { x: a * c.p0.x + b * c.c1.x + cc * c.c2.x + d * c.p3.x, y: a * c.p0.y + b * c.c1.y + cc * c.c2.y + d * c.p3.y };
};

/** The centre line as a dense polyline (pt) with arc lengths, for drawing and measuring. */
export interface ArrowLine {
  pts: Point[];
  cum: number[];
  len: number;
  curved: boolean;
}

export function arrowLine(a: Arrow, k: number): ArrowLine {
  const curved = !!a.via?.length;
  const pts: Point[] = [];
  if (!curved) pts.push({ x: a.x1 * k, y: a.y1 * k }, { x: a.x2 * k, y: a.y2 * k });
  else
    for (const [i, c] of arrowBeziers(a).entries()) {
      const N = 48;
      for (let j = i === 0 ? 0 : 1; j <= N; j++) {
        const q = bez(c, j / N);
        pts.push({ x: q.x * k, y: q.y * k });
      }
    }
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y));
  return { pts, cum, len: cum[cum.length - 1] || 1e-9, curved };
}

/** Point and unit tangent at arc length s. */
function along(l: ArrowLine, s: number): { p: Point; d: Point } {
  s = Math.max(0, Math.min(l.len, s));
  let i = 1;
  while (i < l.pts.length - 1 && l.cum[i] < s) i++;
  const a = l.pts[i - 1];
  const b = l.pts[i];
  const seg = l.cum[i] - l.cum[i - 1] || 1e-9;
  const f = (s - l.cum[i - 1]) / seg;
  return { p: { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f }, d: unit(b.x - a.x, b.y - a.y) };
}

/** The part of the line between arc lengths s0 and s1, shifted sideways by `off` (pt). */
function part(l: ArrowLine, s0: number, s1: number, off: number, turn: number): Point[] {
  const out: Point[] = [];
  const push = (s: number) => {
    const { p, d } = along(l, s);
    const n = { x: d.y * turn, y: -d.x * turn };
    out.push({ x: p.x + n.x * off, y: p.y + n.y * off });
  };
  push(s0);
  for (let i = 1; i < l.pts.length - 1; i++) if (l.cum[i] > s0 && l.cum[i] < s1) push(l.cum[i]);
  push(s1);
  return out;
}

/** Filled full arrowhead: tip, back corners and the notch where the shaft ends. */
function headPath(tip: Point, notch: Point, m: ArrowMetrics): string {
  const d = unit(tip.x - notch.x, tip.y - notch.y);
  const n = { x: -d.y, y: d.x };
  const back = at(tip, d, -m.head);
  return `M${pt(tip)}L${pt(at(back, n, 0, n, m.width))}L${pt(notch)}L${pt(at(back, n, 0, n, -m.width))}Z`;
}

/**
 * Filled half head (harpoon) in the same proportions as a full one: the barb on the side `out`
 * (unit normal), the tip on the shaft's inner edge, so the line runs out into the point.
 */
export function harpoonPath(tip: Point, notch: Point, out: Point, m: ArrowMetrics, lw: number): string {
  const d = unit(tip.x - notch.x, tip.y - notch.y);
  const back = at(tip, d, -m.head);
  const inn = { x: -out.x, y: -out.y };
  return `M${pt(at(tip, inn, lw / 2))}L${pt(at(back, out, m.width))}L${pt(at(notch, out, lw / 2))}L${pt(at(notch, inn, lw / 2))}Z`;
}

/** Stroked polyline; the ends get the style's line cap (the head end is hidden in the head). */
function stroke(points: Point[], color: string, style: DrawingStyle, dash = ''): string {
  const d = points.map((p, i) => `${i ? 'L' : 'M'}${pt(p)}`).join('');
  return `<path d="${d}" fill="none" stroke="${color}" stroke-width="${fmt(style.lineWidth)}" stroke-linecap="${style.lineCap ?? 'butt'}" stroke-linejoin="round"${dash ? ` stroke-dasharray="${dash}"` : ''}/>`;
}

/** Half the distance between the two arrows of a pair: wider when a head is full, so heads do not overlap. */
const pairGap = (p: ArrowParts, m: ArrowMetrics, lw: number) =>
  isHalfHead(p.head) && isHalfHead(p.tail) ? m.eqGap / 2 : m.width * 1.15 + lw * 0.8;

/** Distance between the two lines of a two-line arrow (pt), as drawn. */
export function shaftSpacing(p: ArrowParts, style: DrawingStyle): number {
  const m = arrowMetrics(style);
  return isPair(p) ? pairGap(p, m, style.lineWidth) * 2 : m.retroHalf * 2;
}

/** Half the distance between neighbouring arrows of a step stack (pt). */
const stackGap = (m: ArrowMetrics, lw: number) => m.width * 2 + lw * 1.5;

/** How far the drawn arrow reaches to either side of its centre line (pt). */
function halfThickness(a: Arrow, style: DrawingStyle): number {
  const m = arrowMetrics(style);
  const p = partsOf(a);
  let h = m.width;
  if (p.lines === 2) h = isPair(p) ? pairGap(p, m, style.lineWidth) + m.width : m.retroHalf * 2.2;
  if (p.stack === 3) h = stackGap(m, style.lineWidth) + m.width;
  if (p.mark !== 'none') h = Math.max(h, style.bondLength * 0.22);
  return h;
}

/** How far a curved arrow's line bows out from its chord to the side of n (pt, ≥ 0). */
function bow(a: Arrow, k: number, n: Point): number {
  if (!a.via?.length) return 0;
  const f = frame(a, k);
  let m = 0;
  for (const p of arrowLine(a, k).pts) m = Math.max(m, (p.x - f.t.x) * n.x + (p.y - f.t.y) * n.y);
  return m;
}

/** Options for drawing (icons draw their marks larger). */
interface ShapeOptions {
  markScale?: number;
  /** Longer dashes (icons). */
  dashScale?: number;
}

/** Open head (two strokes meeting at the tip); `half`: only the stroke on the side `out`. */
function openHead(tip: Point, d: Point, n: Point, arm: number, wide: number, color: string, lw: number, half = 0): string {
  const p1 = at(tip, d, -arm, n, wide);
  const p2 = at(tip, d, -arm, n, -wide);
  const path = half > 0 ? `M${pt(p1)}L${pt(tip)}` : half < 0 ? `M${pt(p2)}L${pt(tip)}` : `M${pt(p1)}L${pt(tip)}L${pt(p2)}`;
  return `<path d="${path}" fill="none" stroke="${color}" stroke-width="${fmt(lw)}" stroke-linecap="butt" stroke-linejoin="miter" stroke-miterlimit="4"/>`;
}

/** The arrow itself (no text) as SVG, built from its parts (see partsOf). */
export function arrowShapeSvg(a: Arrow, style: DrawingStyle, color = '#000', opt: ShapeOptions = {}): string {
  const m = arrowMetrics(style);
  const lw = style.lineWidth;
  const k = style.bondLength;
  const f = frame(a, k);
  const line = arrowLine(a, k);
  const L = line.len;
  const p = partsOf(a);
  const fill = (path: string) => `<path d="${path}" fill="${color}"/>`;
  const ds = opt.dashScale ?? 1;
  const dash = p.line === 'dashed' ? `${fmt(k * 0.14 * ds)} ${fmt(k * 0.09 * ds)}` : '';
  // Heads never take more than the arrow's length.
  const shrink = Math.min(1, L / (m.head * 2.2));
  const mm: ArrowMetrics = { ...m, head: m.head * shrink, center: m.center * shrink, width: m.width * Math.max(shrink, 0.6) };
  const P = (s: number, off = 0) => part(line, s, s, off, f.turn)[0];
  /** Unit normal towards "above" at arc length s. */
  const nAt = (s: number) => {
    const d = along(line, s).d;
    return { x: d.y * f.turn, y: -d.x * f.turn };
  };
  /** How far a head of this style reaches back along the line from its tip (where the shaft ends). */
  const inset = (h: HeadStyle) => (h === 'filled' || h === 'half' ? mm.center : h === 'open' ? lw * 0.6 : 0);
  /**
   * One single-line arrow from arc length s0 to s1 at sideways offset `off`: a head at s1
   * (style `h1`) and at s0 (style `h0`); half heads put their barb on side `side1` / `side0`.
   */
  const single = (s0: number, s1: number, off: number, h0: HeadStyle, h1: HeadStyle, side0: number, side1: number): string => {
    let out = stroke(part(line, s0 + inset(h0), s1 - inset(h1), off, f.turn), color, style, dash);
    const end = (s: number, h: HeadStyle, back: number, side: number) => {
      if (h === 'none') return '';
      const tip = P(s, off);
      const notch = P(s - back * mm.center, off);
      if (h === 'filled') return fill(headPath(tip, notch, mm));
      const n = nAt(s);
      if (h === 'half') return fill(harpoonPath(tip, notch, { x: n.x * side, y: n.y * side }, mm, lw));
      const d = unit(tip.x - notch.x, tip.y - notch.y);
      const nn = { x: -d.y, y: d.x };
      if (h === 'halfOpen') {
        // One stroke on the side `side`, its tip on the shaft's line: the same stroke (45°, same
        // length) as one half of the retrosynthetic arrow's open head.
        const outSide = nn.x * n.x + nn.y * n.y > 0 ? side : -side;
        const arm = m.retroHalf * 2.2 * shrink;
        return openHead(tip, d, nn, arm, arm, color, lw, outSide);
      }
      return openHead(tip, d, nn, mm.head, mm.width * 1.15, color, lw);
    };
    out += end(s1, h1, 1, side1) + end(s0, h0, -1, side0);
    return out;
  };
  let out = '';
  if (p.lines === 2 && isPair(p)) {
    // Two opposite arrows: the upper one to the head, the lower one back to the tail, barbs
    // outwards. bias > 0: the back arrow is shorter (equilibrium on the head side).
    const g = pairGap(p, m, lw);
    const b = Math.max(-0.8, Math.min(0.8, a.bias ?? 0));
    const cutUp = b < 0 ? (-b * L) / 2 : 0;
    const cutLo = b > 0 ? (b * L) / 2 : 0;
    out += single(cutUp, L - cutUp, g, 'none', p.head, 1, 1);
    out += single(cutLo, L - cutLo, -g, p.tail, 'none', -1, -1);
  } else if (p.lines === 2) {
    // A double shaft (⇒) with a head over both lines at the end that has one.
    const r = m.retroHalf;
    const arm = r * 2.2;
    const ends: { s: number; h: HeadStyle; sign: number }[] = [
      { s: L, h: p.head, sign: 1 },
      { s: 0, h: p.tail, sign: -1 },
    ];
    const cut = (h: HeadStyle) => (h === 'none' ? 0 : h === 'filled' ? arm * 1.6 : r);
    for (const o of [r, -r]) out += stroke(part(line, cut(p.tail), L - cut(p.head), o, f.turn), color, style, dash);
    for (const e of ends) {
      if (e.h === 'none') continue;
      const tip = P(e.s);
      const back = P(e.s - e.sign * arm);
      const d = unit(tip.x - back.x, tip.y - back.y);
      const n = { x: -d.y, y: d.x };
      if (e.h === 'filled') {
        const bk = at(tip, d, -arm * 1.9);
        const notch = at(tip, d, -arm * 1.6);
        out += fill(`M${pt(tip)}L${pt(at(bk, n, arm * 1.1))}L${pt(notch)}L${pt(at(bk, n, -arm * 1.1))}Z`);
      } else {
        const nu = nAt(e.s);
        const side = (n.x * nu.x + n.y * nu.y > 0 ? 1 : -1) * e.sign;
        out += openHead(tip, d, n, arm, arm, color, lw, isHalfHead(e.h) ? side : 0);
      }
    }
  } else if (p.stack === 3) {
    // Several steps: three arrows under one another, each a head length further on.
    const g = stackGap(m, lw);
    const sh = Math.min(mm.head, L / 4);
    [g, 0, -g].forEach((o, i) => (out += single(i * sh, L - (2 - i) * sh, o, p.tail, p.head, -1, 1)));
  } else out += single(0, L, 0, p.tail, p.head, -1, 1);
  if (p.mark !== 'none') {
    // Over the middle of the arrow, with a white margin so that the mark lies on top of it:
    // a cross (the reaction does not take place) or two strokes (//, blocked).
    const { p: c, d } = along(line, L / 2);
    const n = { x: d.y * f.turn, y: -d.x * f.turn };
    const s = k * 0.22 * (opt.markScale ?? 1);
    const strokes: [Point, Point][] = [];
    if (p.mark === 'x') {
      const u = { x: (d.x + n.x) * Math.SQRT1_2, y: (d.y + n.y) * Math.SQRT1_2 };
      const v = { x: (d.x - n.x) * Math.SQRT1_2, y: (d.y - n.y) * Math.SQRT1_2 };
      strokes.push([at(c, u, -s), at(c, u, s)], [at(c, v, -s), at(c, v, s)]);
    } else {
      // Two parallel strokes leaning forwards (about 60° to the arrow), a little apart.
      const lean = { x: d.x * 0.5 + n.x * 0.866, y: d.y * 0.5 + n.y * 0.866 };
      const gap = s * 0.45;
      for (const o of [-gap, gap]) {
        const m0 = at(c, d, o);
        strokes.push([at(m0, lean, -s), at(m0, lean, s)]);
      }
    }
    const halo = lw * 3.2 * Math.max(1, (opt.markScale ?? 1) * 0.7);
    for (const [q0, q1] of strokes) out += `<line x1="${fmt(q0.x)}" y1="${fmt(q0.y)}" x2="${fmt(q1.x)}" y2="${fmt(q1.y)}" stroke="#fff" stroke-width="${fmt(halo)}" stroke-linecap="round" class="halo"/>`;
    for (const [q0, q1] of strokes) out += `<line x1="${fmt(q0.x)}" y1="${fmt(q0.y)}" x2="${fmt(q1.x)}" y2="${fmt(q1.y)}" stroke="${color}" stroke-width="${fmt(lw)}" stroke-linecap="${style.lineCap ?? 'butt'}"/>`;
  }
  return out;
}

export interface ConditionBox {
  side: 'above' | 'below';
  lines: string[];
  /** Extent in pt. */
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  anchor: 'start' | 'middle' | 'end';
}

/** Where the conditions above and below an arrow go (pt). Empty sides are left out. */
export function conditionBoxes(a: Arrow, style: DrawingStyle): ConditionBox[] {
  const fs = style.fontSize;
  const { t, d, n, len } = frame(a, style.bondLength);
  const mid = at(t, d, len / 2);
  const out: ConditionBox[] = [];
  for (const side of ['above', 'below'] as const) {
    const text = a[side];
    if (!text) continue;
    const lines = text.split('\n');
    const w = Math.max(fs * 0.3, ...lines.map((l) => layoutSegs(textSegs(l), fs).width));
    const hgt = lines.length * fs * LINE;
    const nn = side === 'above' ? n : { x: -n.x, y: -n.y };
    // Centred on the chord; a curved arrow bowing to this side pushes the text out past the bow.
    const clear = halfThickness(a, style) + fs * 0.2 + bow(a, style.bondLength, nn);
    const off = clear + Math.abs(nn.x) * (w / 2) + Math.abs(nn.y) * (hgt / 2);
    const c = at(mid, nn, off);
    // Beside a (nearly) vertical arrow the text is set flush towards the arrow.
    const anchor = Math.abs(nn.x) > 0.8 ? (nn.x > 0 ? 'start' : 'end') : 'middle';
    out.push({ side, lines, x1: c.x - w / 2, y1: c.y - hgt / 2, x2: c.x + w / 2, y2: c.y + hgt / 2, anchor });
  }
  return out;
}

/** The arrow with its conditions as SVG (text as <text>, outlined on export like all text). */
export function arrowSvg(a: Arrow, style: DrawingStyle, override?: string): string {
  const fs = style.fontSize;
  // The arrow in its own colour; the conditions stay black (unless everything is drawn in one colour).
  let out = arrowShapeSvg(a, style, override ?? a.color ?? '#000');
  const color = override ?? '#000';
  for (const b of conditionBoxes(a, style)) {
    const x = b.anchor === 'start' ? b.x1 : b.anchor === 'end' ? b.x2 : (b.x1 + b.x2) / 2;
    b.lines.forEach((line, i) => {
      if (!line) return;
      const g = layoutSegs(textSegs(line), fs);
      out += `<text x="${fmt(x)}" y="${fmt(b.y1 + fs * (i * LINE + 0.95))}" font-size="${fmt(fs)}" font-family="${style.fontFamily}"${b.anchor === 'start' ? '' : ` text-anchor="${b.anchor}"`} fill="${color}" xml:space="preserve">${segTspans(g.runs, fs)}</text>`;
    });
  }
  return `<g class="arrow">${out}</g>`;
}

/** Extent of the arrow and its conditions in pt. */
export function arrowExtent(a: Arrow, style: DrawingStyle): { x1: number; y1: number; x2: number; y2: number } {
  const k = style.bondLength;
  const r = halfThickness(a, style);
  const e = { x1: Math.min(a.x1, a.x2) * k - r, y1: Math.min(a.y1, a.y2) * k - r, x2: Math.max(a.x1, a.x2) * k + r, y2: Math.max(a.y1, a.y2) * k + r };
  if (a.via?.length)
    for (const p of arrowLine(a, k).pts) {
      e.x1 = Math.min(e.x1, p.x - r);
      e.y1 = Math.min(e.y1, p.y - r);
      e.x2 = Math.max(e.x2, p.x + r);
      e.y2 = Math.max(e.y2, p.y + r);
    }
  for (const b of conditionBoxes(a, style)) {
    e.x1 = Math.min(e.x1, b.x1);
    e.y1 = Math.min(e.y1, b.y1);
    e.x2 = Math.max(e.x2, b.x2);
    e.y2 = Math.max(e.y2, b.y2);
  }
  return e;
}

/**
 * Lengthens an arrow (both ends, about its middle) so that its conditions fit along it with
 * some room at both ends. Returns true when the arrow changed. Arrows are never shortened.
 */
export function fitArrowToText(a: Arrow, style: DrawingStyle): boolean {
  const k = style.bondLength;
  if (a.via?.length) return false;
  const { d, len } = frame(a, k);
  let need = 0;
  for (const b of conditionBoxes(a, style)) need = Math.max(need, Math.abs(d.x) * (b.x2 - b.x1) + Math.abs(d.y) * (b.y2 - b.y1));
  if (!need) return false;
  need += style.fontSize * 1.2 + arrowMetrics(style).head;
  if (len >= need - 1e-6) return false;
  const grow = (need - len) / 2 / k;
  a.x1 -= d.x * grow;
  a.y1 -= d.y * grow;
  a.x2 += d.x * grow;
  a.y2 += d.y * grow;
  return true;
}

/** Distance (model units) from p to the arrow's centre line. */
export function distToArrow(a: Arrow, p: Point): number {
  const l = arrowLine(a, 1);
  let best = Infinity;
  for (let i = 1; i < l.pts.length; i++) {
    const q0 = l.pts[i - 1];
    const q1 = l.pts[i];
    const dx = q1.x - q0.x;
    const dy = q1.y - q0.y;
    const l2 = dx * dx + dy * dy || 1e-12;
    const t = Math.max(0, Math.min(1, ((p.x - q0.x) * dx + (p.y - q0.y) * dy) / l2));
    best = Math.min(best, Math.hypot(p.x - q0.x - dx * t, p.y - q0.y - dy * t));
  }
  return best;
}

/** Arc-length position (0…1) of the point of the centre line nearest p, and that point. */
export function nearestOnArrow(a: Arrow, p: Point): { f: number; x: number; y: number } {
  const l = arrowLine(a, 1);
  let best = { d: Infinity, s: 0, x: a.x1, y: a.y1 };
  for (let i = 1; i < l.pts.length; i++) {
    const q0 = l.pts[i - 1];
    const q1 = l.pts[i];
    const dx = q1.x - q0.x;
    const dy = q1.y - q0.y;
    const l2 = dx * dx + dy * dy || 1e-12;
    const t = Math.max(0, Math.min(1, ((p.x - q0.x) * dx + (p.y - q0.y) * dy) / l2));
    const x = q0.x + dx * t;
    const y = q0.y + dy * t;
    const d = Math.hypot(p.x - x, p.y - y);
    if (d < best.d) best = { d, s: l.cum[i - 1] + Math.sqrt(l2) * t, x, y };
  }
  return { f: best.s / l.len, x: best.x, y: best.y };
}

/**
 * Inserts a through point at p (model units) between the existing points, in order along the
 * arrow. Returns its index in `via`.
 */
export function addArrowPoint(a: Arrow, p: Point): number {
  // On a curve: split the curve at the nearest point, so its shape stays exactly as it is.
  if (a.via?.length) {
    const i = splitArrowAt(a, p);
    if (i !== null) return i;
  }
  // Order along the arrow as it is drawn now.
  const g = nearestOnArrow(a, p).f;
  const via = (a.via ??= []);
  const fs = via.map((v) => nearestOnArrow(a, v).f);
  let i = 0;
  while (i < via.length && fs[i] < g) i++;
  via.splice(i, 0, { x: p.x, y: p.y });
  return i;
}

/**
 * Inserts a through point on the curve nearest to p by splitting that Bézier segment (de
 * Casteljau) and gives every point and both ends their present control points, so nothing of
 * the shape changes. Returns the new point's index, or null if the curve has no simple form.
 */
function splitArrowAt(a: Arrow, p: Point): number | null {
  const segs = arrowBeziers(a);
  if (segs.length !== (a.via?.length ?? 0) + 1) return null;
  let best = { d: Infinity, j: 0, t: 0.5 };
  for (const [j, c] of segs.entries()) {
    const N = 64;
    for (let k = 1; k < N; k++) {
      const q = bez(c, k / N);
      const d = Math.hypot(q.x - p.x, q.y - p.y);
      if (d < best.d) best = { d, j, t: k / N };
    }
  }
  const { j, t } = best;
  const c = segs[j];
  const L = (u: Point, v: Point) => ({ x: u.x + (v.x - u.x) * t, y: u.y + (v.y - u.y) * t });
  const a1 = L(c.p0, c.c1);
  const b1 = L(c.c1, c.c2);
  const c1 = L(c.c2, c.p3);
  const a2 = L(a1, b1);
  const b2 = L(b1, c1);
  const m = L(a2, b2);
  const all: Cubic[] = [...segs.slice(0, j), { p0: c.p0, c1: a1, c2: a2, p3: m }, { p0: m, c1: b2, c2: c1, p3: c.p3 }, ...segs.slice(j + 1)];
  setControls(a, all);
  return j;
}

/** Removes through point i; the arrow is straight again when none is left. */
export function removeArrowPoint(a: Arrow, i: number): void {
  a.via?.splice(i, 1);
  if (a.via && !a.via.length) {
    delete a.via;
    delete a.t1;
    delete a.t2;
  }
}

/** Outgoing handle (absolute, model units) of every through point, as the curve uses it. */
export function arrowHandles(a: Arrow): Point[] {
  const segs = arrowBeziers(a);
  return (a.via ?? []).map((_, i) => segs[i + 1].c1);
}

/** The through point (index) or its handle under p, if any. */
export function arrowPointAt(a: Arrow, p: Point, reach = 0.15): { index: number; handle: boolean; inHandle?: boolean } | null {
  const via = a.via ?? [];
  for (const [i, v] of via.entries()) if (Math.hypot(p.x - v.x, p.y - v.y) < reach) return { index: i, handle: false };
  // The tangent handles of every point (both sides), a little smaller to grab.
  const ctl = arrowControls(a);
  for (const [i, c] of ctl.entries()) {
    if (Math.hypot(p.x - c.out.x, p.y - c.out.y) < reach * 0.8) return { index: i, handle: true };
    if (Math.hypot(p.x - c.in.x, p.y - c.in.y) < reach * 0.8) return { index: i, handle: true, inHandle: true };
  }
  return null;
}

/** The control points on both sides of every through point (absolute), as the curve uses them. */
export function arrowControls(a: Arrow): { in: Point; out: Point }[] {
  const segs = arrowBeziers(a);
  const via = a.via ?? [];
  if (segs.length !== via.length + 1) return [];
  return via.map((_, i) => ({ in: segs[i].c2, out: segs[i + 1].c1 }));
}

/**
 * Gives every through point and both ends the control points the curve has now, so that later
 * changes (a moved tangent, a new point) leave the rest of the shape as it is. False if the
 * curve has no simple form (one cubic between neighbouring points).
 */
export function freezeArrowControls(a: Arrow): boolean {
  const segs = arrowBeziers(a);
  if (!a.via?.length || segs.length !== a.via.length + 1) return false;
  setControls(a, segs);
  return true;
}

function setControls(a: Arrow, all: Cubic[]): void {
  const rel = (q: Point, o: Point) => ({ x: q.x - o.x, y: q.y - o.y });
  a.via = all.slice(1).map((sg, k) => {
    const o = sg.p0;
    const out = rel(sg.c1, o);
    const inn = rel(all[k].c2, o);
    return { x: o.x, y: o.y, hx: out.x, hy: out.y, ix: inn.x, iy: inn.y };
  });
  a.t1 = rel(all[0].c1, all[0].p0);
  const z = all[all.length - 1];
  a.t2 = rel(z.c2, z.p3);
}

/** The round handle in the middle of a straight arrow: dragging it bends the arrow. */
export function bendHandle(a: Arrow): Point | null {
  if (a.via?.length || Math.hypot(a.x2 - a.x1, a.y2 - a.y1) < 0.8) return null;
  return { x: (a.x1 + a.x2) / 2, y: (a.y1 + a.y2) / 2 };
}

/** Arrow end, bend handle or body under p (model units), or null. */
export function arrowPartAt(a: Arrow, p: Point, style: DrawingStyle, reach = 0.18): 'tail' | 'head' | 'bend' | 'body' | null {
  const end = Math.max(reach, 0.16);
  if (Math.hypot(p.x - a.x2, p.y - a.y2) < end) return 'head';
  if (Math.hypot(p.x - a.x1, p.y - a.y1) < end) return 'tail';
  const bh = bendHandle(a);
  if (bh && Math.hypot(p.x - bh.x, p.y - bh.y) < 0.11) return 'bend';
  const k = style.bondLength;
  const thick = halfThickness(a, style) / k;
  if (distToArrow(a, p) < reach + thick) return 'body';
  // The conditions belong to the arrow too.
  for (const b of conditionBoxes(a, style)) if (p.x * k >= b.x1 && p.x * k <= b.x2 && p.y * k >= b.y1 && p.y * k <= b.y2) return 'body';
  return null;
}

/** Small picture of an arrow kind for menus and the tool bar (28 × 14 px). */
export function arrowIconSvg(kind: Arrow['kind'], parts?: Partial<ArrowParts>): string {
  const stacked = partsOf({ kind, ...parts }).stack === 3;
  const style = { bondLength: 10, lineWidth: stacked ? 0.7 : 1.2, fontSize: 10, fontFamily: 'Arimo', lineCap: 'round' } as DrawingStyle;
  // The marks of the struck-out arrows and the dashes drawn larger, so that they read at icon size.
  const shape = arrowShapeSvg({ id: 0, kind, x1: 0.25, y1: 0.7, x2: 2.55, y2: 0.7, ...parts }, style, 'currentColor', { markScale: 2.1, dashScale: 2.2 }).replace(
    /stroke="#fff"/g,
    'stroke="var(--icon-bg, #fff)"',
  );
  return `<svg class="arrow-icon" viewBox="0 0 28 14" width="28" height="14" aria-hidden="true">${shape}</svg>`;
}

/** Name of an arrow for the status line: its kind, or "Arrow" when its parts were changed. */
export function arrowName(a: Arrow): string {
  const own = (['head', 'tail', 'line', 'lines', 'mark', 'stack'] as const).some((k) => a[k] !== undefined);
  return own ? 'Arrow' : ARROW_NAMES[a.kind][0];
}

/** Names of the arrow kinds, for menus and tooltips. */
export const ARROW_NAMES: Record<Arrow['kind'], [string, string]> = {
  forward: ['Reaction', 'Reaction arrow →'],
  equilibrium: ['Equilibrium', 'Equilibrium ⇌ (two half-headed arrows)'],
  equilibriumOpen: ['Equilibrium (open)', 'Equilibrium ⇌ with open half heads (single barbs)'],
  reversible: ['Reversible reaction', 'Reversible reaction ⇄ (two opposite arrows with full heads)'],
  resonance: ['Resonance', 'Resonance ↔ between mesomeric structures (not an equilibrium)'],
  retro: ['Retrosynthesis', 'Retrosynthetic arrow ⇒ (target ⇒ precursors)'],
  failed: ['No reaction (x)', 'Crossed-out arrow (x): the reaction does not take place'],
  blocked: ['No reaction (//)', 'Arrow struck through twice (//): the reaction does not take place'],
  dashed: ['Dashed', 'Dashed arrow: assumed, planned or several-step transformation'],
  steps: ['Multiple steps', 'Several reaction steps: three arrows under one another'],
};
