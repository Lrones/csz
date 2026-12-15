/** Atom label geometry: label boxes and outlines, positions of H, charge and mass number, clipping bonds at labels. */
import { implicitHydrogens } from '../model/chemistry';
import { markupSegs } from '../model/label-parser';
import { isMetal } from '../model/elements';
import type { Atom, Molecule, Point } from '../model/molecule';
import { capHeight, textHull } from './fonts';
import type { DrawingStyle } from './style';
import { symOf, textWidth, cur, setCur, subOf, labelColorAll } from './state';
import { type Run, bondsFromRight, placedGroupUnits, groupLabel, layoutSegs } from './group-labels';
import { chargeText, hSide } from './atoms';
import { bracketChargeAtoms } from './objects';

/** Label geometry in pt, relative to the atom position. */
export interface LabelBox {
  /** Half width / half height of the element symbol box (used to clip bonds). */
  hw: number;
  hh: number;
  /**
   * Outline hull of the symbol in pt, relative to the atom (y down), and the gap bonds keep
   * from it. When set, bonds end at the same distance from the letters all around.
   */
  hull?: Point[];
  gap?: number;
  /** Charge and mass number beside the symbol (pt, relative to the atom): bonds end outside them too. */
  extras?: { x1: number; y1: number; x2: number; y2: number }[];
  /** Letter outlines of label units set round the head (pt, relative to the atom): bonds keep `gap` from them too. */
  extraHulls?: Point[][];
}

/** Whether all elements of an atom's group label take their colours (its own choice, else the default). */
export function colorsWholeLabel(atom: Atom): boolean {
  return atom.colorLabel ?? labelColorAll;
}

/** Hydrogens written in an atom's label: none on heteroatoms when the style hides them. */
export function labelHydrogens(mol: Molecule, atom: Atom, style: DrawingStyle = cur): number {
  if (isMetal(atom.el)) return 0;
  if (atom.el !== 'C' && style.hetH === false && atom.hCount === undefined) return 0;
  return implicitHydrogens(mol, atom);
}

/** Carbon with two double bonds (C=C=C, O=C=N, CO2): its label is shown by default, so the linear centre is not overlooked. */
export function cumulatedCarbon(mol: Molecule, atom: Atom): boolean {
  return atom.el === 'C' && mol.bondsOf(atom.id).filter((b) => b.order === 2 && b.kind === 'covalent').length >= 2;
}

export function hasLabel(mol: Molecule, atom: Atom): boolean {
  if (atom.el !== 'C' || atom.abbr || atom.showLabel) return true;
  if (atom.showLabel === undefined && cumulatedCarbon(mol, atom)) return true;
  if (cur.carbons === 'all' && !mol.hapticsOf(atom.id).length) return true;
  if (cur.carbons === 'terminal' && mol.bondsOf(atom.id).length === 1 && !mol.hapticsOf(atom.id).length) return true;
  if (atom.charge || atom.isotope || atom.hCount !== undefined) return true;
  return mol.bondsOf(atom.id).length === 0 && mol.hapticsOf(atom.id).length === 0;
}

export function labelBox(mol: Molecule, atom: Atom, style: DrawingStyle): LabelBox | null {
  if (!hasLabel(mol, atom)) return null;
  const fs = style.fontSize;
  const group = groupLabel(mol, atom, style);
  // Bonds end at the character of the attachment atom.
  if (group) {
    const placed = placedGroupUnits(mol, atom, style);
    const m = style.margin;
    const head = placed?.[0];
    // Bonds end at the outline of the attachment letter, like at an element symbol.
    const anchor = group.runs.find((r) => r.anchor);
    const hull = anchor && anchor.kind === 'normal' && anchor.text.length === 1 ? textHull(style.fontFamily, anchor.text).map((q) => ({ x: q.x * fs - group.anchorW / 2, y: q.y * fs + capHalf(fs) })) : undefined;
    return {
      hw: (head ? Math.min(group.anchorW, head.x2 - head.x1) : group.anchorW) / 2 + m,
      hh: capHalf(fs) + m,
      hull,
      gap: hull ? m : undefined,
      // Turned labels: bonds also stop short of the units set round the head (their letters).
      extraHulls: placed ? placed.slice(1).flatMap((r) => r.hulls ?? [rectHull(r)]) : undefined,
    };
  }
  if (/[_^]/.test(atom.el)) return { hw: layoutSegs(markupSegs(symOf(atom)), fs).width / 2 + style.margin, hh: capHalf(fs) + style.margin };
  const w = textWidth(symOf(atom), fs);
  // The symbol is centred on the atom, its cap height centred vertically (see drawLabel).
  const hull = textHull(style.fontFamily, symOf(atom)).map((q) => ({ x: q.x * fs - w / 2, y: q.y * fs + capHalf(fs) }));
  // Bonds also keep clear of the charge and the mass number written beside the symbol.
  const extras: Rect[] = [];
  if (atom.charge && !chargeAtBracket(mol, atom)) extras.push(chargeSpot(mol, atom, style).box);
  if (atom.isotope) extras.push(isotopeBox(atom, style));
  // An H put on a side by hand may sit where a bond comes in: the bond stops short of it.
  const hp = atom.hAngle !== undefined ? hydrogenPosition(mol, atom, style) : null;
  if (hp) {
    const h = labelHydrogens(mol, atom);
    const hW = textWidth('H', fs) + (h > 1 ? textWidth(String(h), subOf(fs)) : 0);
    const cx = (hp.x - atom.x) * style.bondLength;
    const cy = (hp.y - atom.y) * style.bondLength;
    extras.push({ x1: cx - hW / 2, y1: cy - capHalf(fs), x2: cx + hW / 2, y2: cy + capHalf(fs) + (h > 1 ? fs * 0.22 : 0) });
  }
  const m = style.margin;
  return {
    hw: w / 2 + m,
    hh: capHalf(fs) + m,
    hull,
    gap: m,
    // Charge, mass number and a moved H keep a visible white gap to bonds (B16, Leon 2026-12-13):
    // the margin plus half a line (the bond end is its centre line) and a little more.
    extras: extras.length ? extras.map((r) => { const e = m + style.lineWidth / 2 + fs * 0.1; return { x1: r.x1 - e, y1: r.y1 - e, x2: r.x2 + e, y2: r.y2 + e }; }) : undefined,
  };
}

export interface Rect {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

/** Whether the atom's charge is written at the square bracket of its complex instead. */
export function chargeAtBracket(mol: Molecule, atom: Atom): boolean {
  for (const br of mol.brackets.values()) if (bracketChargeAtoms(mol, br).includes(atom.id)) return true;
  return false;
}

/** Horizontal extent of an atom's symbol and the H written beside it, in pt relative to the atom. */
export function labelSpan(mol: Molecule, atom: Atom, style: DrawingStyle): { left: number; right: number; elW: number; side: ReturnType<typeof hSide> } {
  const fs = style.fontSize;
  const elW = textWidth(symOf(atom), fs);
  const h = labelHydrogens(mol, atom);
  const side = hSide(mol, atom);
  const hW = h > 0 ? textWidth('H', fs) + (h > 1 ? textWidth(String(h), subOf(fs)) : 0) : 0;
  const isoW = side === 'left' && h > 0 && atom.isotope ? isotopeWidth(atom, fs) : 0;
  return { left: -elW / 2 - (side === 'left' ? hW + isoW : 0), right: elW / 2 + (side === 'right' ? hW : 0), elW, side };
}

/** Box of the mass number (upper left of the symbol, IUPAC), in pt relative to the atom. */
/** Parts of an atom label that can be moved round the symbol by hand. */
export type LabelPart = 'H' | 'charge' | 'iso' | 'label';

/** The atom field that stores a part's hand-set angle. */
export const PART_ANGLE = { H: 'hAngle', charge: 'chargeAngle', iso: 'isoAngle', label: 'labelAngle' } as const;

/**
 * Centres (model units) of the movable parts of an atom's label: its H, charge and mass number.
 * Only parts that are drawn beside a symbol are listed.
 */
export function labelPartPositions(mol: Molecule, atom: Atom, style: DrawingStyle): { part: LabelPart; x: number; y: number }[] {
  setCur(style);
  const k = style.bondLength;
  if (atom.abbr && groupLabel(mol, atom, style)) {
    // The first unit after the head (O2 of CO2Et, Ph3 of PPh3), where it is drawn.
    const turned = placedGroupUnits(mol, atom, style);
    const placed = turned ?? placedGroupUnits(mol, { ...atom, labelAngle: bondsFromRight(mol, atom) ? 180 : 0 }, style);
    const u = placed?.[1];
    return u ? [{ part: 'label', x: atom.x + (u.x1 + u.x2) / 2 / k, y: atom.y + u.cy / k }] : [];
  }
  if (!hasLabel(mol, atom)) return [];
  const out: { part: LabelPart; x: number; y: number }[] = [];
  const h = hydrogenPosition(mol, atom, style);
  if (h) out.push({ part: 'H', ...h });
  const at = (part: LabelPart, r: Rect) => out.push({ part, x: atom.x + (r.x1 + r.x2) / 2 / k, y: atom.y + (r.y1 + r.y2) / 2 / k });
  if (atom.charge && !chargeAtBracket(mol, atom)) at('charge', chargeSpot(mol, atom, style).box);
  if (atom.isotope) at('iso', isotopeBox(atom, style));
  return out;
}

/** The four sides of a symbol as angles in degrees. */
export const SIDES = { right: 0, down: 90, left: 180, up: -90 } as const;

/** A hand-set angle that lies on one of the four sides (then the usual layout is used). */
export function cardinal(deg: number): 'left' | 'right' | 'up' | 'down' | null {
  const d = ((((deg + 180) % 360) + 360) % 360) - 180;
  for (const [k, v] of Object.entries(SIDES)) if (Math.abs(Math.atan2(Math.sin(((d - v) * Math.PI) / 180), Math.cos(((d - v) * Math.PI) / 180))) < 0.01) return k as 'left';
  return null;
}

/** H put at a free angle (not one of the four sides): the angle in radians, else null. */
export function freeHAngle(atom: Atom): number | null {
  return atom.hAngle !== undefined && !cardinal(atom.hAngle) ? (atom.hAngle * Math.PI) / 180 : null;
}

/** Shortest distance between two rectangles (0 when they overlap). */

/**
 * Glyph contours (Leon 2026-12-15): parts set round a symbol keep the same clearance between
 * the nearest letter edges, measured on the letters' outlines (each letter's convex hull from
 * Arimo/Tinos), not on boxes round them: an O set below the C of CO is as far from the C's
 * curve at every angle.
 */
export type Hulls = Point[][];

export const shiftHulls = (hs: Hulls, dx: number, dy: number): Hulls => hs.map((h) => h.map((q) => ({ x: q.x + dx, y: q.y + dy })));
export const rectHull = (r: Rect): Point[] => [{ x: r.x1, y: r.y1 }, { x: r.x2, y: r.y1 }, { x: r.x2, y: r.y2 }, { x: r.x1, y: r.y2 }];

/** Whether two convex polygons overlap (separating axis test). */
export function hullsOverlap(a: Point[], b: Point[]): boolean {
  for (const poly of [a, b]) {
    for (let i = 0; i < poly.length; i++) {
      const p = poly[i];
      const q = poly[(i + 1) % poly.length];
      const n = { x: q.y - p.y, y: p.x - q.x };
      let [amin, amax, bmin, bmax] = [Infinity, -Infinity, Infinity, -Infinity];
      for (const v of a) {
        const d = v.x * n.x + v.y * n.y;
        amin = Math.min(amin, d);
        amax = Math.max(amax, d);
      }
      for (const v of b) {
        const d = v.x * n.x + v.y * n.y;
        bmin = Math.min(bmin, d);
        bmax = Math.max(bmax, d);
      }
      if (amax < bmin || bmax < amin) return false;
    }
  }
  return true;
}

/** Clearance between two sets of letter outlines (0 when they touch or overlap). */
export function hullsGap(a: Hulls, b: Hulls): number {
  let best = Infinity;
  for (const p of a) {
    for (const q of b) {
      if (p.length < 2 || q.length < 2) continue;
      if (p.length >= 3 && q.length >= 3 && hullsOverlap(p, q)) return 0;
      for (const v of p) for (let i = 0; i < q.length; i++) best = Math.min(best, distSeg(v, q[i], q[(i + 1) % q.length]));
      for (const v of q) for (let i = 0; i < p.length; i++) best = Math.min(best, distSeg(v, p[i], p[(i + 1) % p.length]));
    }
  }
  return best;
}

/** Like clearAlong, on letter outlines: moves `moving` (relative to its reference point) out from `from` along a until it is `gap` from `fixed`. */
export function clearAlongHulls(fixed: Hulls, moving: Hulls, from: Point, a: number, gap: number): Point {
  const d = { x: Math.cos(a), y: Math.sin(a) };
  const at = (r: number) => shiftHulls(moving, from.x + d.x * r, from.y + d.y * r);
  let lo = 0;
  let hi = 1;
  while (hullsGap(fixed, at(hi)) < gap && hi < 1e4) hi *= 2;
  for (let i = 0; i < 30; i++) {
    const mid = (lo + hi) / 2;
    if (hullsGap(fixed, at(mid)) < gap) lo = mid;
    else hi = mid;
  }
  return { x: from.x + d.x * hi, y: from.y + d.y * hi };
}

/** Outlines of laid-out runs, one convex hull per letter, relative to the left end of the text and the middle of the capitals. */
export function inkHulls(runs: Run[], fs: number): Hulls {
  const base = capHalf(fs);
  const out: Hulls = [];
  let x = 0;
  for (const r of runs) {
    const small = r.kind === 'sub' || r.kind === 'sup';
    const size = small ? subOf(fs) : fs;
    const dy = r.kind === 'sub' ? fs * 0.22 : r.kind === 'sup' ? -fs * 0.38 : 0;
    let cx = x;
    for (const ch of r.text) {
      const w = textWidth(ch, size, r.kind === 'italic', !!r.bold);
      if (ch.trim()) out.push(textHull(cur.fontFamily, ch, r.kind === 'italic').map((q) => ({ x: cx + q.x * size, y: base + dy + q.y * size })));
      cx += w;
    }
    x += r.width;
  }
  return out;
}

/** Clearance between a symbol and the parts set round it (H, charge, mass number, label units). */
export const partGap = (fs: number) => fs * 0.16;

/**
 * Ink box of laid-out runs (from the glyph outlines, without side bearings), relative to the
 * left end of the text and the middle of the capitals. Spacing parts by their ink keeps the
 * visible gap the same horizontally and vertically.
 */
export function inkBox(runs: Run[], fs: number): Rect {
  const base = capHalf(fs);
  let x = 0;
  let x1 = Infinity;
  let x2 = -Infinity;
  let y1 = Infinity;
  let y2 = -Infinity;
  for (const r of runs) {
    const small = r.kind === 'sub' || r.kind === 'sup';
    const size = small ? subOf(fs) : fs;
    const dy = r.kind === 'sub' ? fs * 0.22 : r.kind === 'sup' ? -fs * 0.38 : 0;
    for (const q of textHull(cur.fontFamily, r.text, r.kind === 'italic')) {
      const px = x + q.x * size;
      const py = base + dy + q.y * size;
      x1 = Math.min(x1, px);
      x2 = Math.max(x2, px);
      y1 = Math.min(y1, py);
      y2 = Math.max(y2, py);
    }
    x += r.width;
  }
  return Number.isFinite(x1) ? { x1, y1, x2, y2 } : { x1: 0, y1: -base, x2: x, y2: base };
}

/** Box of a piece of text of width w and height h set at angle a (radians) round the symbol. */
export function boxAround(atom: Atom, fs: number, w: number, h: number, a: number): Rect {
  const w0 = textWidth(symOf(atom), fs);
  // The symbol's letter outlines against the part's box: the same clearance to the letters' edges at every angle.
  const sym = shiftHulls(inkHulls([{ text: symOf(atom), kind: 'normal', width: w0 }], fs), -w0 / 2, 0);
  const c = clearAlongHulls(sym, [rectHull({ x1: -w / 2, y1: -h / 2, x2: w / 2, y2: h / 2 })], { x: 0, y: 0 }, a, partGap(fs));
  return { x1: c.x - w / 2, y1: c.y - h / 2, x2: c.x + w / 2, y2: c.y + h / 2 };
}

/** Width the mass number takes in front of the symbol, with its small gap. */
export function isotopeWidth(atom: Atom, fs: number): number {
  return textWidth(String(atom.isotope), subOf(fs)) + fs * 0.03;
}

/**
 * Centre of the attached H (with its count) in model units, or null when the atom's label
 * writes no H. The editor uses it to let the H be dragged round the symbol.
 */
export function hydrogenPosition(mol: Molecule, atom: Atom, style: DrawingStyle): Point | null {
  setCur(style);
  if (!hasLabel(mol, atom) || groupLabel(mol, atom, style)) return null;
  const h = labelHydrogens(mol, atom);
  if (h <= 0) return null;
  const fs = style.fontSize;
  const k = style.bondLength;
  const elW = textWidth(symOf(atom), fs);
  const hW = textWidth('H', fs) + (h > 1 ? textWidth(String(h), subOf(fs)) : 0);
  const free = freeHAngle(atom);
  if (free !== null) {
    const b = boxAround(atom, fs, hW, fs * 0.72, free);
    return { x: atom.x + (b.x1 + b.x2) / 2 / k, y: atom.y + (b.y1 + b.y2) / 2 / k };
  }
  const side = hSide(mol, atom);
  const isoW = side === 'left' && atom.isotope ? isotopeWidth(atom, fs) : 0;
  const dx = side === 'left' ? -(elW / 2 + isoW + hW / 2) : side === 'right' ? elW / 2 + hW / 2 : 0;
  const dy = side === 'up' ? -fs * 0.95 : side === 'down' ? fs * 0.95 : 0;
  return { x: atom.x + dx / k, y: atom.y + dy / k };
}

export function isotopeBox(atom: Atom, style: DrawingStyle): Rect {
  const fs = style.fontSize;
  const sub = subOf(fs);
  if (atom.isoAngle !== undefined) {
    const w = textWidth(String(atom.isotope), sub);
    const h = sub * capHeight(style.fontFamily);
    return boxAround(atom, fs, w, h, (atom.isoAngle * Math.PI) / 180);
  }
  const x2 = -textWidth(symOf(atom), fs) / 2 - fs * 0.03;
  const base = capHalf(fs) - fs * 0.45;
  return { x1: x2 - textWidth(String(atom.isotope), sub), y1: base - sub * capHeight(style.fontFamily), x2, y2: base };
}

/** Corners for a charge, in order of preference: upper right (IUPAC), upper left, lower right, lower left. */
export const CHARGE_CORNERS = [
  { name: 'ur', angle: -Math.PI / 4 },
  { name: 'ul', angle: (-3 * Math.PI) / 4 },
  { name: 'lr', angle: Math.PI / 4 },
  { name: 'll', angle: (3 * Math.PI) / 4 },
] as const;

/** Whether the segment a–b crosses the rectangle r. */
export function segmentHitsRect(a: Point, b: Point, r: Rect): boolean {
  return segmentInRect(a, b, r) !== null;
}

/** The part of the segment a–b (as parameters 0..1) inside the rectangle r, or null. */
export function segmentInRect(a: Point, b: Point, r: Rect): [number, number] | null {
  // Liang–Barsky clipping.
  let t0 = 0;
  let t1 = 1;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const edges: [number, number][] = [
    [-dx, a.x - r.x1],
    [dx, r.x2 - a.x],
    [-dy, a.y - r.y1],
    [dy, r.y2 - a.y],
  ];
  for (const [p, q] of edges) {
    if (Math.abs(p) < 1e-12) {
      if (q < 0) return null;
      continue;
    }
    const t = q / p;
    if (p < 0) t0 = Math.max(t0, t);
    else t1 = Math.min(t1, t);
    if (t0 > t1) return null;
  }
  return [t0, t1];
}

/**
 * Where an atom's charge is written, in pt relative to the atom: at the upper right of the
 * label (after an H on the right), unless a bond, η bond or the mass number is in the way;
 * then at the first free corner of upper left, lower right and lower left.
 */
export function chargeSpot(mol: Molecule, atom: Atom, style: DrawingStyle): { x: number; baseline: number; anchor: 'start' | 'end'; angle: number; box: Rect } {
  setCur(style);
  const fs = style.fontSize;
  const sub = subOf(fs);
  const k = style.bondLength;
  const span = labelSpan(mol, atom, style);
  const w = textWidth(chargeText(mol, atom), sub);
  const capSub = sub * capHeight(style.fontFamily);
  const upper = capHalf(fs) - fs * 0.45;
  const lower = capHalf(fs) + fs * 0.3;
  const targets: Point[] = mol.neighbors(atom.id).map((n) => ({ x: (n.x - atom.x) * k, y: (n.y - atom.y) * k }));
  for (const h of mol.hapticsOf(atom.id)) {
    const c = mol.centroid(h.atoms);
    targets.push({ x: (c.x - atom.x) * k, y: (c.y - atom.y) * k });
  }
  // Not inside a ring the atom belongs to (it would sit on the ring's bonds or aromatic circle).
  if (mol.neighbors(atom.id).length >= 2) {
    for (const ring of mol.rings()) {
      if (!ring.includes(atom.id) || ring.length > 8) continue;
      const c = mol.centroid(ring);
      targets.push({ x: (c.x - atom.x) * k, y: (c.y - atom.y) * k });
    }
  }
  if (atom.chargeAngle !== undefined) {
    // Put by hand: anywhere round the symbol.
    const a = (atom.chargeAngle * Math.PI) / 180;
    const box = boxAround(atom, fs, w, capSub, a);
    return { x: box.x1, baseline: box.y2, anchor: 'start', angle: a, box };
  }
  const iso = atom.isotope ? isotopeBox(atom, style) : null;
  const pad = style.margin;
  let best: { x: number; baseline: number; anchor: 'start' | 'end'; angle: number; box: Rect } | null = null;
  let bestHits = Infinity;
  for (const c of CHARGE_CORNERS) {
    const right = c.name === 'ur' || c.name === 'lr';
    // An H on the right comes before the charge; at the lower right it would sit on H's subscript.
    if (c.name === 'lr' && span.side === 'right' && labelHydrogens(mol, atom) > 0) continue;
    if (c.name === 'ul' && iso) continue;
    const x = right ? (c.name === 'ur' && span.side !== 'left' ? span.right : span.elW / 2) + fs * 0.03 : (c.name === 'ul' || span.side !== 'left' ? -span.elW / 2 : span.left) - fs * 0.03;
    // Charges left of the symbol stay clear of an H written on the left.
    const xx = !right && span.side === 'left' && labelHydrogens(mol, atom) > 0 ? span.left - fs * 0.03 : x;
    const baseline = c.name === 'ur' || c.name === 'ul' ? upper : lower;
    const box = right ? { x1: xx, y1: baseline - capSub, x2: xx + w, y2: baseline } : { x1: xx - w, y1: baseline - capSub, x2: xx, y2: baseline };
    const padded = { x1: box.x1 - pad, y1: box.y1 - pad, x2: box.x2 + pad, y2: box.y2 + pad };
    const hits = targets.filter((t) => segmentHitsRect({ x: 0, y: 0 }, t, padded)).length;
    if (hits < bestHits) {
      bestHits = hits;
      best = { x: xx, baseline, anchor: right ? 'start' : 'end', angle: c.angle, box };
      if (!hits) break;
    }
  }
  return best!;
}

/** Half the cap height of the drawing font at size fs: labels are centred on it. */
export function capHalf(fs: number): number {
  return (fs * capHeight(cur.fontFamily)) / 2;
}

/** Signed distance from q to a convex polygon (negative inside), for either winding. */
export function hullDistance(q: Point, hull: Point[]): number {
  let pos = false;
  let neg = false;
  let best = Infinity;
  for (let i = 0; i < hull.length; i++) {
    const a = hull[i];
    const b = hull[(i + 1) % hull.length];
    best = Math.min(best, distSeg(q, a, b));
    // Inside a convex polygon, q lies on the same side of every edge.
    const c = (b.x - a.x) * (q.y - a.y) - (b.y - a.y) * (q.x - a.x);
    if (c > 1e-12) pos = true;
    else if (c < -1e-12) neg = true;
  }
  return pos && neg ? best : -best;
}

export function distSeg(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const l2 = dx * dx + dy * dy;
  const t = l2 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2)) : 0;
  return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
}

/** Shortens segment p->q so it starts outside the label box around p. */
/**
 * Where a line from p towards q leaves an atom's label. With an outline hull (relative to the
 * atom at `center`) the line ends `gap` away from the letters; otherwise at the label box.
 */
export function clipAt(p: Point, q: Point, box: LabelBox | null, center: Point = p): Point {
  if (!box) return p;
  let r = clipAtSymbol(p, q, box, center);
  // Then past the charge or mass number, if the bond runs through one.
  // A bond is never shortened by them to less than 40 % of its length (it would vanish).
  const full = Math.hypot(q.x - p.x, q.y - p.y);
  for (const e of box.extras ?? []) {
    const rect = { x1: e.x1 + center.x, y1: e.y1 + center.y, x2: e.x2 + center.x, y2: e.y2 + center.y };
    const hit = segmentInRect(r, q, rect);
    if (!hit || hit[1] <= 1e-9 || hit[1] >= 1) continue;
    const next = { x: r.x + (q.x - r.x) * hit[1], y: r.y + (q.y - r.y) * hit[1] };
    if (Math.hypot(q.x - next.x, q.y - next.y) >= 0.4 * full) r = next;
    else {
      // Never shorter than 40 %: shortened that far at least, so less of it runs into the part.
      const keep = 0.4 * full;
      const lr = Math.hypot(q.x - r.x, q.y - r.y);
      if (lr > keep) r = { x: q.x + ((r.x - q.x) * keep) / lr, y: q.y + ((r.y - q.y) * keep) / lr };
    }
  }
  if (box.extraHulls?.length) {
    // Past the letters set round the head: the last point along the bond closer than the
    // clearance to any of them, then the bond goes on from there.
    const gap = box.gap ?? 0;
    const rel = (t: number) => ({ x: r.x + (q.x - r.x) * t - center.x, y: r.y + (q.y - r.y) * t - center.y });
    const close = (t: number) => box.extraHulls!.some((h) => h.length >= 3 && hullDistance(rel(t), h) < gap);
    let last = -1;
    for (let i = 0; i <= 40; i++) if (close(i / 40)) last = i;
    if (last >= 0 && last < 40) {
      let [lo, hi] = [last / 40, (last + 1) / 40];
      for (let i = 0; i < 25; i++) {
        const mid = (lo + hi) / 2;
        if (close(mid)) lo = mid;
        else hi = mid;
      }
      const next = { x: r.x + (q.x - r.x) * hi, y: r.y + (q.y - r.y) * hi };
      if (Math.hypot(q.x - next.x, q.y - next.y) >= 0.4 * full) r = next;
    }
  }
  return r;
}

export function clipAtSymbol(p: Point, q: Point, box: LabelBox, center: Point): Point {
  const dx = q.x - p.x;
  const dy = q.y - p.y;
  if (box.hull && box.hull.length >= 3) {
    // Outwards from p: the first point that is `gap` away from the outline. Along a line
    // leaving the letters the distance only grows, so bisection finds it.
    const gap = box.gap ?? 0;
    const f = (t: number) => hullDistance({ x: p.x + dx * t - center.x, y: p.y + dy * t - center.y }, box.hull!) - gap;
    if (f(0) >= 0) return p;
    if (f(1) <= 0) return q;
    let lo = 0;
    let hi = 1;
    for (let i = 0; i < 30; i++) {
      const mid = (lo + hi) / 2;
      if (f(mid) < 0) lo = mid;
      else hi = mid;
    }
    return { x: p.x + dx * hi, y: p.y + dy * hi };
  }
  const tx = dx === 0 ? Infinity : box.hw / Math.abs(dx);
  const ty = dy === 0 ? Infinity : box.hh / Math.abs(dy);
  const t = Math.min(tx, ty, 1);
  return { x: p.x + dx * t, y: p.y + dy * t };
}
