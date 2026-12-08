import type { CurveEnd, CurvedArrow, Molecule, Point } from '../model/molecule';
import { arrowMetrics } from './arrows';
import { hasLabel, lonePairSpots } from './render';
import type { DrawingStyle } from './style';

/**
 * Curved (electron-pushing) arrows of reaction mechanisms. The arrow is a cubic Bézier from
 * its source (a lone pair at an atom, or a bond) to its sink (an atom, or a bond), bulging to
 * one side. The tail starts just off the source, the head stops short of the sink, so arrows
 * never run into labels. A full head moves an electron pair, a half head (fishhook) one electron.
 * All geometry in model units (1 = one bond length) unless noted.
 */

const fmt = (v: number) => (Math.round(v * 100) / 100).toString();

export interface CurveGeometry {
  p0: Point;
  c1: Point;
  c2: Point;
  p3: Point;
  /** Bulge side: +1 = left of start → end on screen, −1 = right. */
  side: 1 | -1;
  /** Signed bulge (model units) of the curve's middle from the chord. */
  h: number;
  /** The bulge as a fraction of the span between the ends' base points (CurvedArrow.bend). */
  bend: number;
}

/** The point an end refers to: the atom, the bond's middle, or the free point. */
export function curveEndPoint(mol: Molecule, e: CurveEnd): Point | null {
  if ('atom' in e) {
    const a = mol.atoms.get(e.atom);
    return a ? { x: a.x, y: a.y } : null;
  }
  if ('bond' in e) {
    const b = mol.bonds.get(e.bond);
    if (!b) return null;
    const [p, q] = [mol.atoms.get(b.a), mol.atoms.get(b.b)];
    return p && q ? { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 } : null;
  }
  return { x: e.x, y: e.y };
}

const sub = (p: Point, q: Point) => ({ x: p.x - q.x, y: p.y - q.y });
const add = (p: Point, q: Point, s = 1) => ({ x: p.x + q.x * s, y: p.y + q.y * s });
const len = (p: Point) => Math.hypot(p.x, p.y);
const unit = (p: Point) => {
  const l = len(p) || 1e-9;
  return { x: p.x / l, y: p.y / l };
};

/** Point of a cubic Bézier at t. */
export function bezierAt(g: { p0: Point; c1: Point; c2: Point; p3: Point }, t: number): Point {
  const u = 1 - t;
  const [a, b, c, d] = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t];
  return { x: a * g.p0.x + b * g.c1.x + c * g.c2.x + d * g.p3.x, y: a * g.p0.y + b * g.c1.y + c * g.c2.y + d * g.p3.y };
}

/**
 * Controls of a curve between the base points s and e with signed bulge h at its middle. Over
 * a short span (a bond's electrons moving onto one of its own atoms) the controls spread out
 * past the ends, so the arrow swings out to the side and lands beside the atom.
 */
function controls(s: Point, e: Point, h: number): { c1: Point; c2: Point } {
  const d = sub(e, s);
  const n = unit({ x: d.y, y: -d.x });
  const span = len(d);
  const a = 0.2 - 0.9 * Math.max(0, 1 - span);
  // A cubic whose controls stand off by k bulges by 0.75 k in the middle.
  const k = h / 0.75;
  return { c1: add(add(s, d, a), n, k), c2: add(add(s, d, 1 - a), n, k) };
}

/** Smallest bulge (bond lengths): a curly arrow must look curved even over a short span. */
const MIN_BULGE = 0.5;

/** Automatic bulge: about half the span, at least 0.4 bond lengths, on the side with more room. */
function autoBend(mol: Molecule, s: Point, e: Point): number {
  const span = len(sub(e, s));
  const h = Math.max(0.45 * span, 0.7);
  let best = h;
  let bestRoom = -Infinity;
  for (const sign of [1, -1]) {
    const { c1, c2 } = controls(s, e, sign * h);
    const mid = bezierAt({ p0: s, c1, c2, p3: e }, 0.5);
    let room = Infinity;
    for (const a of mol.atoms.values()) room = Math.min(room, len(sub(a, mid)));
    if (room > bestRoom + 1e-6) {
      bestRoom = room;
      best = sign * h;
    }
  }
  return best / (span || 1);
}

/** How far the tail starts from its source, and the head stops before its sink. */
function endGap(mol: Molecule, e: CurveEnd, head: boolean): number {
  if ('atom' in e) {
    const a = mol.atoms.get(e.atom);
    const labelled = !!a && hasLabel(mol, a);
    return head ? (labelled ? 0.36 : 0.2) : labelled ? 0.32 : 0.16;
  }
  if ('bond' in e) return head ? 0.12 : 0.08;
  return 0;
}

type Cubic = { p0: Point; c1: Point; c2: Point; p3: Point };

/** Parameter where the curve is `gap` away from its end point `at` (from the end, or from the start). */
function trimParam(g: Cubic, at: Point, gap: number, fromEnd: boolean): number {
  if (gap <= 0) return fromEnd ? 1 : 0;
  const far = (t: number) => len(sub(bezierAt(g, t), at)) >= gap;
  // Walk in from the end to the first point far enough, then refine.
  let inside = fromEnd ? 1 : 0;
  let outside = inside;
  const N = 64;
  for (let i = 1; i <= N; i++) {
    const t = fromEnd ? 1 - i / N : i / N;
    if (far(t)) {
      outside = t;
      break;
    }
    inside = t;
  }
  if (outside === inside) return fromEnd ? 0.6 : 0.4; // the whole curve is close: keep its middle part
  for (let i = 0; i < 20; i++) {
    const mid = (inside + outside) / 2;
    if (far(mid)) outside = mid;
    else inside = mid;
  }
  return outside;
}

const lerp = (p: Point, q: Point, t: number) => ({ x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t });

/** The part of a cubic between t0 and t1 (de Casteljau). */
function subCurve(g: Cubic, t0: number, t1: number): Cubic {
  // Split at t1, keep the first part; split that at t0 / t1, keep the second part.
  const split = (q: Cubic, t: number): [Cubic, Cubic] => {
    const a = lerp(q.p0, q.c1, t);
    const b = lerp(q.c1, q.c2, t);
    const c = lerp(q.c2, q.p3, t);
    const d = lerp(a, b, t);
    const e = lerp(b, c, t);
    const f = lerp(d, e, t);
    return [
      { p0: q.p0, c1: a, c2: d, p3: f },
      { p0: f, c1: e, c2: c, p3: q.p3 },
    ];
  };
  const first = t1 < 1 ? split(g, t1)[0] : g;
  return t0 > 0 ? split(first, t0 / t1)[1] : first;
}

/** Geometry of a curved arrow, or null when one of its ends is gone. */
export function curveGeometry(mol: Molecule, c: CurvedArrow, style: DrawingStyle | null = lastStyle): CurveGeometry | null {
  let s = curveEndPoint(mol, c.from);
  const e = curveEndPoint(mol, c.to);
  if (!s || !e) return null;
  const span = len(sub(e, s)) || 1e-9;
  const bend = c.bend ?? autoBend(mol, s, e);
  const raw = bend * span;
  const h = Math.abs(raw) < MIN_BULGE ? (raw < 0 ? -MIN_BULGE : MIN_BULGE) : raw;
  let { c1, c2 } = controls(s, e, h);
  // From an atom the arrow leaves from one of its lone pairs (they are drawn when an arrow
  // starts there): the pair nearest the way the curve sets off.
  let sourceGap = endGap(mol, c.from, false);
  if ('atom' in c.from && style) {
    const atom = mol.atoms.get(c.from.atom);
    const spots = atom ? lonePairSpots(mol, atom, style) : [];
    if (spots.length) {
      const lead = c1;
      s = spots.reduce((best, q) => (len(sub(q, lead)) < len(sub(best, lead)) ? q : best));
      ({ c1, c2 } = controls(s, e, h));
      sourceGap = PAIR_GAP;
    }
  }
  // Ends trimmed along the curve itself (the part between t0 and t1), so the tangents and the
  // head keep the curve's direction: off the source, short of the sink.
  const full = { p0: s, c1, c2, p3: e };
  const t0 = trimParam(full, s, sourceGap, false);
  const t1 = trimParam(full, e, endGap(mol, c.to, true), true);
  const part = subCurve(full, t0, Math.max(t1, t0 + 0.05));
  const { p0, p3 } = part;
  ({ c1, c2 } = part);
  return { p0, c1, c2, p3, side: h >= 0 ? 1 : -1, h, bend };
}

/** Bulge (fraction of the span) that makes the curve's middle pass through p. */
export function bendThrough(mol: Molecule, c: CurvedArrow, p: Point): number | null {
  const s = curveEndPoint(mol, c.from);
  const e = curveEndPoint(mol, c.to);
  if (!s || !e) return null;
  const d = sub(e, s);
  const span = len(d) || 1e-9;
  const n = { x: d.y / span, y: -d.x / span };
  const off = (p.x - s.x) * n.x + (p.y - s.y) * n.y;
  const b = off / span;
  // Never flat: a curly arrow needs a visible curve.
  return Math.abs(b) < 0.08 ? (b < 0 ? -0.08 : 0.08) : Math.max(-4, Math.min(4, b));
}

/** Gap (bond lengths) between a lone pair and the tail of the arrow that leaves from it. */
const PAIR_GAP = 0.1;

/** Style of the last drawing: hit tests between renders use the same lone-pair positions. */
let lastStyle: DrawingStyle | null = null;

/** The curved arrow as SVG (pt). */
export function curveSvg(mol: Molecule, c: CurvedArrow, style: DrawingStyle, color = '#000'): string {
  lastStyle = style;
  const g = curveGeometry(mol, c, style);
  if (!g) return '';
  const k = style.bondLength;
  // Heads of curved arrows a little smaller than those of scheme arrows: the curves are short.
  const m0 = arrowMetrics(style);
  const m = { ...m0, head: m0.head * 0.85, center: m0.center * 0.85, width: m0.width * 0.9 };
  const P = (p: Point) => `${fmt(p.x * k)} ${fmt(p.y * k)}`;
  // Head along the tangent at the end; the shaft ends in its notch.
  const dir = unit(sub(g.p3, g.c2));
  const n = { x: -dir.y, y: dir.x };
  const tip = { x: g.p3.x * k, y: g.p3.y * k };
  const back = add(tip, dir, -m.head);
  const notch = add(tip, dir, -m.center);
  // The shaft is the curve cut back to the notch (along the curve, so it keeps its direction).
  const shaft = subCurve(g, 0, trimParam(g, g.p3, m.center / k, true));
  // The barb of a fishhook sits on the outer (convex) side of the curve: the side it bulges to.
  const chord = sub(g.p3, g.p0);
  const bulge = unit({ x: chord.y * g.side, y: -chord.x * g.side });
  const left = { x: dir.y, y: -dir.x };
  const outerSign = left.x * bulge.x + left.y * bulge.y >= 0 ? 1 : -1;
  const Q = (p: Point) => `${fmt(p.x)} ${fmt(p.y)}`;
  const corner = (s: number) => add(back, n, s * m.width);
  const head =
    c.kind === 'pair'
      ? `M${Q(tip)}L${Q(corner(1))}L${Q(notch)}L${Q(corner(-1))}Z`
      : `M${Q(tip)}L${Q(add(back, left, outerSign * m.width * 1.3))}L${Q(notch)}Z`;
  return (
    `<g class="curved-arrow"><path d="M${P(shaft.p0)}C${P(shaft.c1)} ${P(shaft.c2)} ${P(shaft.p3)}" fill="none" stroke="${color}" stroke-width="${fmt(style.lineWidth)}" stroke-linecap="butt"/>` +
    `<path d="${head}" fill="${color}"/></g>`
  );
}

/** Part of a curved arrow under p: its tail or head end, its body, or null. */
export function curvePartAt(mol: Molecule, c: CurvedArrow, p: Point, reach = 0.14): 'tail' | 'head' | 'body' | null {
  const g = curveGeometry(mol, c);
  if (!g) return null;
  if (len(sub(p, g.p3)) < reach) return 'head';
  if (len(sub(p, g.p0)) < reach) return 'tail';
  let prev = g.p0;
  for (let i = 1; i <= 32; i++) {
    const q = bezierAt(g, i / 32);
    const d = sub(q, prev);
    const l2 = d.x * d.x + d.y * d.y || 1e-12;
    const t = Math.max(0, Math.min(1, ((p.x - prev.x) * d.x + (p.y - prev.y) * d.y) / l2));
    if (len(sub(p, add(prev, d, t))) < reach) return 'body';
    prev = q;
  }
  return null;
}

/** Extent of a curved arrow (model units), for bounds and selection. */
export function curveExtent(mol: Molecule, c: CurvedArrow): { x1: number; y1: number; x2: number; y2: number } | null {
  const g = curveGeometry(mol, c);
  if (!g) return null;
  const pts = Array.from({ length: 17 }, (_, i) => bezierAt(g, i / 16));
  const xs = pts.map((q) => q.x);
  const ys = pts.map((q) => q.y);
  return { x1: Math.min(...xs), y1: Math.min(...ys), x2: Math.max(...xs), y2: Math.max(...ys) };
}

/** Small picture of a curved arrow for menus and the tool bar (24 × 14 px). */
export function curveIconSvg(kind: CurvedArrow['kind']): string {
  const head = kind === 'pair' ? 'M20.3 11.6L16.6 7.3L19.1 7.8L21 5.9Z' : 'M20.3 11.6L21.4 5.7L19.1 7.8Z';
  return `<svg class="arrow-icon" viewBox="0 0 24 14" width="24" height="14" aria-hidden="true"><path d="M3 11.5C5 1 16.5 1 19.1 7.8" fill="none" stroke="currentColor" stroke-width="1.2"/><path d="${head}" fill="currentColor"/></svg>`;
}
