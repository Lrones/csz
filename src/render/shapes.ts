import type { Point, Shape } from '../model/molecule';
import type { DrawingStyle } from './style';

/** Frames, ellipses and lines of a figure, drawn under the structures in the style's line width. */

const fmt = (v: number) => (Math.round(v * 100) / 100).toString();

/** The shape's rectangle (model units), corners in order. */
function box(sh: Shape): { x1: number; y1: number; x2: number; y2: number } {
  return { x1: Math.min(sh.x1, sh.x2), y1: Math.min(sh.y1, sh.y2), x2: Math.max(sh.x1, sh.x2), y2: Math.max(sh.y1, sh.y2) };
}

export function shapeSvg(sh: Shape, style: DrawingStyle, override?: string): string {
  const k = style.bondLength;
  const lw = style.lineWidth;
  const stroke = override ?? sh.color ?? '#000';
  const fill = override ? 'none' : (sh.fill ?? 'none');
  const dash = sh.dashed ? ` stroke-dasharray="${fmt(lw * 5)} ${fmt(lw * 3.5)}"` : '';
  const attrs = `fill="${fill}" stroke="${stroke}" stroke-width="${fmt(lw)}"${dash}`;
  if (sh.kind === 'line')
    return `<line class="shape" x1="${fmt(sh.x1 * k)}" y1="${fmt(sh.y1 * k)}" x2="${fmt(sh.x2 * k)}" y2="${fmt(sh.y2 * k)}" ${attrs} stroke-linecap="round"/>`;
  const b = box(sh);
  const [x, y, w, h] = [b.x1 * k, b.y1 * k, (b.x2 - b.x1) * k, (b.y2 - b.y1) * k];
  if (sh.kind === 'ellipse') return `<ellipse class="shape" cx="${fmt(x + w / 2)}" cy="${fmt(y + h / 2)}" rx="${fmt(w / 2)}" ry="${fmt(h / 2)}" ${attrs}/>`;
  const r = sh.kind === 'roundrect' ? Math.min(w, h, k * 1.2) * 0.25 : 0;
  return `<rect class="shape" x="${fmt(x)}" y="${fmt(y)}" width="${fmt(w)}" height="${fmt(h)}"${r ? ` rx="${fmt(r)}"` : ''} ${attrs} stroke-linejoin="miter"/>`;
}

const seg = (p: Point, a: Point, b: Point) => {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const l2 = dx * dx + dy * dy || 1e-12;
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2));
  return Math.hypot(p.x - a.x - dx * t, p.y - a.y - dy * t);
};

/**
 * Part of a shape under p: 'corner' (the end (x2, y2), which a drag moves to resize), 'start'
 * (the other end of a line), 'body' (its outline, or its inside when filled), or null.
 */
export function shapePartAt(sh: Shape, p: Point, reach = 0.15): 'corner' | 'start' | 'body' | null {
  if (Math.hypot(p.x - sh.x2, p.y - sh.y2) < reach) return 'corner';
  if (sh.kind === 'line') {
    if (Math.hypot(p.x - sh.x1, p.y - sh.y1) < reach) return 'start';
    return seg(p, { x: sh.x1, y: sh.y1 }, { x: sh.x2, y: sh.y2 }) < reach ? 'body' : null;
  }
  const b = box(sh);
  const inside = p.x > b.x1 && p.x < b.x2 && p.y > b.y1 && p.y < b.y2;
  if (sh.kind === 'ellipse') {
    const [cx, cy, rx, ry] = [(b.x1 + b.x2) / 2, (b.y1 + b.y2) / 2, (b.x2 - b.x1) / 2 || 1e-9, (b.y2 - b.y1) / 2 || 1e-9];
    const r = Math.hypot((p.x - cx) / rx, (p.y - cy) / ry);
    const near = Math.abs(r - 1) * Math.min(rx, ry) < reach;
    return near || (sh.fill && r < 1) ? 'body' : null;
  }
  const corners = [{ x: b.x1, y: b.y1 }, { x: b.x2, y: b.y1 }, { x: b.x2, y: b.y2 }, { x: b.x1, y: b.y2 }];
  const edge = Math.min(...corners.map((c, i) => seg(p, c, corners[(i + 1) % 4])));
  return edge < reach || (sh.fill && inside) ? 'body' : null;
}

/** Extent in pt. */
export function shapeExtent(sh: Shape, style: DrawingStyle): { x1: number; y1: number; x2: number; y2: number } {
  const k = style.bondLength;
  const b = box(sh);
  const r = style.lineWidth;
  return { x1: b.x1 * k - r, y1: b.y1 * k - r, x2: b.x2 * k + r, y2: b.y2 * k + r };
}

/** Names for menus and tooltips. */
export const SHAPE_NAMES: Record<Shape['kind'], string> = { rect: 'Rectangle', roundrect: 'Rounded rectangle', ellipse: 'Ellipse', line: 'Line' };

/** Small pictures for the tool bar and menus (22 × 14 px). */
export function shapeIconSvg(kind: Shape['kind']): string {
  const body =
    kind === 'rect'
      ? '<rect x="3" y="2.5" width="16" height="9"/>'
      : kind === 'roundrect'
        ? '<rect x="3" y="2.5" width="16" height="9" rx="3"/>'
        : kind === 'ellipse'
          ? '<ellipse cx="11" cy="7" rx="8" ry="4.6"/>'
          : '<line x1="3" y1="11.5" x2="19" y2="2.5"/>';
  return `<svg class="arrow-icon" viewBox="0 0 22 14" width="22" height="14" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.3">${body}</svg>`;
}
