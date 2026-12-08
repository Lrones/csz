import { textSegs } from '../model/label-parser';
import type { Arrow, Point } from '../model/molecule';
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
  /** Unit vector from tail to head. */
  d: Point;
  /** Unit normal towards the "above" side (screen up; for a vertical arrow: right). */
  n: Point;
  len: number;
}

/** Direction, normal and length of an arrow in pt. */
function frame(a: Arrow, k: number): Frame {
  const t = { x: a.x1 * k, y: a.y1 * k };
  const h = { x: a.x2 * k, y: a.y2 * k };
  const len = Math.hypot(h.x - t.x, h.y - t.y) || 1e-9;
  const d = { x: (h.x - t.x) / len, y: (h.y - t.y) / len };
  let n = { x: d.y, y: -d.x };
  if (n.y > 1e-6 || (Math.abs(n.y) <= 1e-6 && n.x < 0)) n = { x: -n.x, y: -n.y };
  return { t, h, d, n, len };
}

const at = (p: Point, d: Point, s: number, n?: Point, u = 0): Point => ({ x: p.x + d.x * s + (n ? n.x * u : 0), y: p.y + d.y * s + (n ? n.y * u : 0) });
const pt = (p: Point) => `${fmt(p.x)} ${fmt(p.y)}`;

/**
 * Filled arrowhead with its tip at `tip`, pointing along d. side 0 = full head, ±1 = half
 * head (harpoon) with its barb on the side of ±n.
 */
function headPath(tip: Point, d: Point, n: Point, m: ArrowMetrics, side: 0 | 1 | -1): string {
  const back = at(tip, d, -m.head);
  const notch = at(tip, d, -m.center);
  if (side === 0) return `M${pt(tip)}L${pt(at(back, n, 0, n, m.width))}L${pt(notch)}L${pt(at(back, n, 0, n, -m.width))}Z`;
  // A half head is a little wider than half of a full one, so the barb reads at small sizes.
  return `M${pt(tip)}L${pt(at(back, n, 0, n, side * m.width * 1.3))}L${pt(notch)}Z`;
}

/** Stroked straight line. */
function seg(p: Point, q: Point, color: string, lw: number, dash = ''): string {
  return `<line x1="${fmt(p.x)}" y1="${fmt(p.y)}" x2="${fmt(q.x)}" y2="${fmt(q.y)}" stroke="${color}" stroke-width="${fmt(lw)}" stroke-linecap="butt"${dash ? ` stroke-dasharray="${dash}"` : ''}/>`;
}

/** How far the drawn arrow reaches to either side of its centre line (pt). */
function halfThickness(a: Arrow, style: DrawingStyle): number {
  const m = arrowMetrics(style);
  if (a.kind === 'equilibrium') return m.eqGap / 2 + m.width * 1.3;
  if (a.kind === 'retro') return m.retroHalf * 2.2;
  if (a.kind === 'failed') return style.bondLength * 0.22;
  return m.width;
}

/** The arrow itself (no text) as SVG. */
export function arrowShapeSvg(a: Arrow, style: DrawingStyle, color = '#000'): string {
  const m = arrowMetrics(style);
  const lw = style.lineWidth;
  const { t, h, d, n, len } = frame(a, style.bondLength);
  const fill = (path: string) => `<path d="${path}" fill="${color}"/>`;
  // Heads never take more than the arrow's length.
  const shrink = Math.min(1, len / (m.head * 2.2));
  const mm: ArrowMetrics = { ...m, head: m.head * shrink, center: m.center * shrink, width: m.width * Math.max(shrink, 0.6) };
  switch (a.kind) {
    case 'equilibrium': {
      const g = m.eqGap / 2;
      // Upper arrow to the head (barb outwards, above), lower arrow back to the tail (barb below).
      const t1 = at(t, n, 0, n, g);
      const h1 = at(h, n, 0, n, g);
      const t2 = at(t, n, 0, n, -g);
      const h2 = at(h, n, 0, n, -g);
      return [
        seg(t1, at(h1, d, -lw * 1.2), color, lw),
        fill(headPath(h1, d, n, mm, 1)),
        seg(at(t2, d, lw * 1.2), h2, color, lw),
        fill(headPath(t2, { x: -d.x, y: -d.y }, n, mm, -1)),
      ].join('');
    }
    case 'resonance':
      return [seg(at(t, d, mm.center), at(h, d, -mm.center), color, lw), fill(headPath(h, d, n, mm, 0)), fill(headPath(t, { x: -d.x, y: -d.y }, n, mm, 0))].join('');
    case 'retro': {
      // Two parallel lines ending in an open chevron (⇒), corners mitred.
      const r = m.retroHalf;
      const arm = r * 2.2;
      const p1 = at(h, d, -arm, n, arm);
      const p2 = at(h, d, -arm, n, -arm);
      return (
        `<path d="M${pt(at(t, n, 0, n, r))}L${pt(at(h, d, -r, n, r))}M${pt(at(t, n, 0, n, -r))}L${pt(at(h, d, -r, n, -r))}" fill="none" stroke="${color}" stroke-width="${fmt(lw)}" stroke-linecap="butt"/>` +
        `<path d="M${pt(p1)}L${pt(h)}L${pt(p2)}" fill="none" stroke="${color}" stroke-width="${fmt(lw)}" stroke-linecap="butt" stroke-linejoin="miter" stroke-miterlimit="4"/>`
      );
    }
    default: {
      const k = style.bondLength;
      const dash = a.kind === 'dashed' ? `${fmt(k * 0.14)} ${fmt(k * 0.09)}` : '';
      let out = seg(t, at(h, d, -mm.center), color, lw, dash) + fill(headPath(h, d, n, mm, 0));
      if (a.kind === 'failed') {
        // A cross over the middle of the arrow: the reaction does not take place.
        const c = at(t, d, len / 2);
        const s = k * 0.22;
        const u = { x: (d.x + n.x) * Math.SQRT1_2, y: (d.y + n.y) * Math.SQRT1_2 };
        const v = { x: (d.x - n.x) * Math.SQRT1_2, y: (d.y - n.y) * Math.SQRT1_2 };
        out += seg(at(c, u, -s), at(c, u, s), color, lw) + seg(at(c, v, -s), at(c, v, s), color, lw);
      }
      return out;
    }
  }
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
  const clear = halfThickness(a, style) + fs * 0.2;
  const out: ConditionBox[] = [];
  for (const side of ['above', 'below'] as const) {
    const text = a[side];
    if (!text) continue;
    const lines = text.split('\n');
    const w = Math.max(fs * 0.3, ...lines.map((l) => layoutSegs(textSegs(l), fs).width));
    const hgt = lines.length * fs * LINE;
    const nn = side === 'above' ? n : { x: -n.x, y: -n.y };
    const off = clear + Math.abs(nn.x) * (w / 2) + Math.abs(nn.y) * (hgt / 2);
    const c = at(mid, nn, off);
    // Beside a (nearly) vertical arrow the text is set flush towards the arrow.
    const anchor = Math.abs(nn.x) > 0.8 ? (nn.x > 0 ? 'start' : 'end') : 'middle';
    out.push({ side, lines, x1: c.x - w / 2, y1: c.y - hgt / 2, x2: c.x + w / 2, y2: c.y + hgt / 2, anchor });
  }
  return out;
}

/** The arrow with its conditions as SVG (text as <text>, outlined on export like all text). */
export function arrowSvg(a: Arrow, style: DrawingStyle, color = '#000'): string {
  const fs = style.fontSize;
  let out = arrowShapeSvg(a, style, color);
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

/** Arrow end or body under p (model units): 'tail', 'head' or 'body', or null. */
export function arrowPartAt(a: Arrow, p: Point, style: DrawingStyle, reach = 0.18): 'tail' | 'head' | 'body' | null {
  const end = Math.max(reach, 0.16);
  if (Math.hypot(p.x - a.x2, p.y - a.y2) < end) return 'head';
  if (Math.hypot(p.x - a.x1, p.y - a.y1) < end) return 'tail';
  const dx = a.x2 - a.x1;
  const dy = a.y2 - a.y1;
  const l2 = dx * dx + dy * dy || 1e-9;
  const s = Math.max(0, Math.min(1, ((p.x - a.x1) * dx + (p.y - a.y1) * dy) / l2));
  const k = style.bondLength;
  const thick = halfThickness(a, style) / k;
  if (Math.hypot(p.x - (a.x1 + dx * s), p.y - (a.y1 + dy * s)) < reach + thick) return 'body';
  // The conditions belong to the arrow too.
  for (const b of conditionBoxes(a, style)) if (p.x * k >= b.x1 && p.x * k <= b.x2 && p.y * k >= b.y1 && p.y * k <= b.y2) return 'body';
  return null;
}

/** Small picture of an arrow kind for menus and the tool bar (28 × 14 px). */
export function arrowIconSvg(kind: Arrow['kind']): string {
  const style = { bondLength: 10, lineWidth: 1.2, fontSize: 10, fontFamily: 'Arimo' } as DrawingStyle;
  const shape = arrowShapeSvg({ id: 0, kind, x1: 0.25, y1: 0.7, x2: 2.55, y2: 0.7 }, style, 'currentColor');
  return `<svg class="arrow-icon" viewBox="0 0 28 14" width="28" height="14" aria-hidden="true">${shape}</svg>`;
}

/** Names of the arrow kinds, for menus and tooltips. */
export const ARROW_NAMES: Record<Arrow['kind'], [string, string]> = {
  forward: ['Reaction', 'Reaction arrow →'],
  equilibrium: ['Equilibrium', 'Equilibrium ⇌ (two half-headed arrows)'],
  resonance: ['Resonance', 'Resonance ↔ between mesomeric structures (not an equilibrium)'],
  retro: ['Retrosynthesis', 'Retrosynthetic arrow ⇒ (target ⇒ precursors)'],
  failed: ['No reaction', 'Crossed-out arrow: the reaction does not take place'],
  dashed: ['Dashed', 'Dashed arrow: assumed, planned or several-step transformation'],
};
