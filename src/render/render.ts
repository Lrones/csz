import { drawnMolecule } from '../model/charge-form';
import { chargeKind, implicitHydrogens, isOverValent, lonePairCount } from '../model/chemistry';
import { ABBREVIATIONS, abbreviation, isParsed } from '../model/abbreviations';
import { markupSegs, textSegs, type Seg } from '../model/label-parser';
import { elementColor, isElementSymbol, isMetal, shownSymbol } from '../model/elements';
import type { Arrow, Atom, Bond, BondColoring, Bracket, CurvedArrow, Molecule, Point, Shape, TextBox } from '../model/molecule';
import { stackedLayers } from '../model/stacking';
import { capHeight, measureText, textHull } from './fonts';
import { arrowExtent, arrowSvg } from './arrows';
import { curveExtent, curveSvg } from './curves';
import { shapeExtent, shapeSvg } from './shapes';
import { HAS_DRAWN_SIGN, outlineText } from './outline';
import { STYLES, type DrawingStyle } from './style';

export interface RenderOptions {
  style: DrawingStyle;
  colors: 'mono' | 'jmol';
  /** Draw coordination bonds as arrows (donor -> acceptor) or plain lines. */
  dativeArrows: boolean;
  /** CIP labels to print next to atoms / bonds. */
  atomCip?: Map<number, string>;
  bondCip?: Map<number, string>;
  /** Editor-only decorations (valence warnings). */
  editor?: boolean;
  /**
   * Show aromaticity as a circle in the ring (default true): benzenoid and five-membered
   * heteroaromatic rings drawn with alternating bonds, and π systems bound by an η bond.
   */
  aromaticCircles?: boolean;
  /** Half-coloured bonds blend with a short gradient in the middle instead of a hard cut. */
  bondGradient?: boolean;
  /**
   * Fully coloured bonds between atoms of different colours fade into the other atom's colour
   * with the same short gradient, right at that atom's end of the bond.
   */
  endGradient?: boolean;
  /** Bond colouring of atoms that set none themselves (default 'no'). */
  bondColoring?: BondColoring;
  /**
   * η-bound rings, independent of aromaticCircles: a circle in the ring, charge-separated
   * (cyclopentadienide rings with localised double bonds and "−", the metal carrying the
   * matching positive charge, no metal–ring lines), or dashed lines from the metal to every
   * ring atom. Unset (older files): a circle when aromatic circles are on, else charge-separated.
   */
  hapticStyle?: 'circle' | 'dashed' | 'ionic';
  /** Internal: the molecule valence warnings are checked on when a drawn form is rendered. */
  valenceOf?: Molecule;
  /** Lone pairs: not shown, as two dots (:) or as a bar (Lewis notation). Atoms can override. */
  lonePairs?: 'off' | 'dots' | 'bar';
  /** Padding around the drawing in pt for exports. */
  padding?: number;
  /** Export scale of a stand-alone SVG document (1 = 100 %, sizes in pt as in the style). */
  scale?: number;
}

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

/** The symbol as written: generic groups (Ar = aryl) carry an invisible mark in `el`. */
const symOf = (a: Atom) => shownSymbol(a.el);

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Approximate advance widths (fraction of font size) for Arial/Helvetica. */
function textWidth(s: string, size: number, italic = false, bold = false): number {
  return measureText(cur.fontFamily, s, size, italic, bold);
}

/**
 * Style of the drawing being rendered: options that change which labels exist (carbon labels,
 * H on heteroatoms) and the sub-/superscript size. Set by renderBody; also read by the editor's
 * hit tests between renders, so it always holds the style last drawn.
 */
let cur: DrawingStyle = STYLES[0];
const subOf = (fs: number) => fs * (cur.subScale ?? 0.7);

/** Settings → Label colours (Leon 2026-12-15): group labels with several elements in element colours: every element (default) or the head atom only. */
let labelColorAll = true;
export function setLabelColorDefault(all: boolean): void {
  labelColorAll = all;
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

interface Rect {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

/** Whether the atom's charge is written at the square bracket of its complex instead. */
function chargeAtBracket(mol: Molecule, atom: Atom): boolean {
  for (const br of mol.brackets.values()) if (bracketChargeAtoms(mol, br).includes(atom.id)) return true;
  return false;
}

/** Horizontal extent of an atom's symbol and the H written beside it, in pt relative to the atom. */
function labelSpan(mol: Molecule, atom: Atom, style: DrawingStyle): { left: number; right: number; elW: number; side: ReturnType<typeof hSide> } {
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
  cur = style;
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
const SIDES = { right: 0, down: 90, left: 180, up: -90 } as const;

/** A hand-set angle that lies on one of the four sides (then the usual layout is used). */
function cardinal(deg: number): 'left' | 'right' | 'up' | 'down' | null {
  const d = ((((deg + 180) % 360) + 360) % 360) - 180;
  for (const [k, v] of Object.entries(SIDES)) if (Math.abs(Math.atan2(Math.sin(((d - v) * Math.PI) / 180), Math.cos(((d - v) * Math.PI) / 180))) < 0.01) return k as 'left';
  return null;
}

/** H put at a free angle (not one of the four sides): the angle in radians, else null. */
function freeHAngle(atom: Atom): number | null {
  return atom.hAngle !== undefined && !cardinal(atom.hAngle) ? (atom.hAngle * Math.PI) / 180 : null;
}

/** Shortest distance between two rectangles (0 when they overlap). */

/**
 * Glyph contours (Leon 2026-12-15): parts set round a symbol keep the same clearance between
 * the nearest letter edges, measured on the letters' outlines (each letter's convex hull from
 * Arimo/Tinos), not on boxes round them: an O set below the C of CO is as far from the C's
 * curve at every angle.
 */
type Hulls = Point[][];

const shiftHulls = (hs: Hulls, dx: number, dy: number): Hulls => hs.map((h) => h.map((q) => ({ x: q.x + dx, y: q.y + dy })));
const rectHull = (r: Rect): Point[] => [{ x: r.x1, y: r.y1 }, { x: r.x2, y: r.y1 }, { x: r.x2, y: r.y2 }, { x: r.x1, y: r.y2 }];

/** Whether two convex polygons overlap (separating axis test). */
function hullsOverlap(a: Point[], b: Point[]): boolean {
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
function clearAlongHulls(fixed: Hulls, moving: Hulls, from: Point, a: number, gap: number): Point {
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
function inkHulls(runs: Run[], fs: number): Hulls {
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
const partGap = (fs: number) => fs * 0.16;

/**
 * Ink box of laid-out runs (from the glyph outlines, without side bearings), relative to the
 * left end of the text and the middle of the capitals. Spacing parts by their ink keeps the
 * visible gap the same horizontally and vertically.
 */
function inkBox(runs: Run[], fs: number): Rect {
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
function boxAround(atom: Atom, fs: number, w: number, h: number, a: number): Rect {
  const w0 = textWidth(symOf(atom), fs);
  // The symbol's letter outlines against the part's box: the same clearance to the letters' edges at every angle.
  const sym = shiftHulls(inkHulls([{ text: symOf(atom), kind: 'normal', width: w0 }], fs), -w0 / 2, 0);
  const c = clearAlongHulls(sym, [rectHull({ x1: -w / 2, y1: -h / 2, x2: w / 2, y2: h / 2 })], { x: 0, y: 0 }, a, partGap(fs));
  return { x1: c.x - w / 2, y1: c.y - h / 2, x2: c.x + w / 2, y2: c.y + h / 2 };
}

/** Width the mass number takes in front of the symbol, with its small gap. */
function isotopeWidth(atom: Atom, fs: number): number {
  return textWidth(String(atom.isotope), subOf(fs)) + fs * 0.03;
}

/**
 * Centre of the attached H (with its count) in model units, or null when the atom's label
 * writes no H. The editor uses it to let the H be dragged round the symbol.
 */
export function hydrogenPosition(mol: Molecule, atom: Atom, style: DrawingStyle): Point | null {
  cur = style;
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

function isotopeBox(atom: Atom, style: DrawingStyle): Rect {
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
const CHARGE_CORNERS = [
  { name: 'ur', angle: -Math.PI / 4 },
  { name: 'ul', angle: (-3 * Math.PI) / 4 },
  { name: 'lr', angle: Math.PI / 4 },
  { name: 'll', angle: (3 * Math.PI) / 4 },
] as const;

/** Whether the segment a–b crosses the rectangle r. */
function segmentHitsRect(a: Point, b: Point, r: Rect): boolean {
  return segmentInRect(a, b, r) !== null;
}

/** The part of the segment a–b (as parameters 0..1) inside the rectangle r, or null. */
function segmentInRect(a: Point, b: Point, r: Rect): [number, number] | null {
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
  cur = style;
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
function capHalf(fs: number): number {
  return (fs * capHeight(cur.fontFamily)) / 2;
}

/** Signed distance from q to a convex polygon (negative inside), for either winding. */
function hullDistance(q: Point, hull: Point[]): number {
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

function distSeg(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const l2 = dx * dx + dy * dy;
  const t = l2 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2)) : 0;
  return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
}

interface Run {
  text: string;
  kind: 'normal' | 'sub' | 'sup' | 'italic';
  /** The symbol of the atom the bonds attach to. */
  anchor?: boolean;
  width: number;
  /** Own colour of this piece (element colours of the other atoms in a label). */
  fill?: string;
  bold?: boolean;
}

/** Group names inside labels (Ph, Et, tBu...): written in black, never read as elements. */
const GROUP_NAMES = [...new Set(ABBREVIATIONS.map((a) => a.label).filter((l) => !/\d/.test(l)))].sort((a, b) => b.length - a.length);

/**
 * Splits the label runs so that every element symbol after the head gets its element colour
 * (O and the count in CO2Et, Cl in CH2Cl); group names (Et, Ph, tBu) and H stay black.
 */
function colorRuns(runs: Run[], colors: 'mono' | 'jmol', colorH: boolean): Run[] {
  const out: Run[] = [];
  let last = '#000';
  for (const r of runs) {
    if (r.anchor) {
      out.push(r);
      last = '#000';
      continue;
    }
    if (r.kind === 'sub') {
      out.push({ ...r, fill: last !== '#000' ? last : undefined });
      continue;
    }
    if (r.kind !== 'normal') {
      out.push(r);
      last = '#000';
      continue;
    }
    let i = 0;
    while (i < r.text.length) {
      const rest = r.text.slice(i);
      const grp = GROUP_NAMES.find((g) => rest.startsWith(g) && !/^[a-z]/.test(rest.slice(g.length)));
      const two = rest.slice(0, 2);
      const el = /^[A-Z][a-z]$/.test(two) && isElementSymbol(two) ? two : /^[A-Z]/.test(rest) && isElementSymbol(rest[0]) ? rest[0] : null;
      let piece: string;
      let fill: string | undefined;
      if (grp && (!el || grp.length > el.length)) {
        piece = grp;
        last = '#000';
      } else if (el) {
        piece = el;
        const c = el === 'H' && !colorH ? '#000000' : elementColor(el, colors);
        fill = /^#0+$/.test(c) ? undefined : c;
        last = fill ?? '#000';
      } else {
        piece = rest[0];
        last = '#000';
      }
      const prev = out[out.length - 1];
      if (prev && prev.kind === 'normal' && !prev.anchor && !prev.fill && !fill) prev.text += piece;
      else out.push({ text: piece, kind: 'normal', width: 0, fill });
      i += piece.length;
    }
  }
  return out;
}

/** Layout of a group abbreviation label (OMe, MeO2C, tBu...) in pt, relative to the atom. */
export interface GroupLabel {
  /** Label as written: the reversed form (MeO, MeO2C) when the bond comes from the right. */
  text: string;
  runs: Run[];
  /** x of the start of the text relative to the atom; the attachment character is centred on it. */
  startX: number;
  width: number;
  /** Width of the attachment character. */
  anchorW: number;
}

/**
 * Splits a label into runs: digits as subscripts (CO2Me, NMe2), the isomer prefixes of iPr,
 * sBu, tBu in italics (IUPAC GR-2.3), everything else upright.
 */
function labelRuns(text: string, fs: number): Run[] {
  const runs: Run[] = [];
  const sub = subOf(fs);
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const kind: Run['kind'] = /[0-9]/.test(ch) ? 'sub' : /[ist]/.test(ch) && /^(Pr|Bu)/.test(text.slice(i + 1)) ? 'italic' : 'normal';
    const width = textWidth(ch, kind === 'sub' ? sub : fs);
    const last = runs[runs.length - 1];
    if (last && last.kind === kind) {
      last.text += ch;
      last.width += width;
    } else runs.push({ text: ch, kind, width });
  }
  return runs;
}

/** Whether the neighbours of an atom lie (on average) to its right. */
function bondsFromRight(mol: Molecule, atom: Atom): boolean {
  const neighbors = mol.neighbors(atom.id);
  return neighbors.length > 0 && neighbors.reduce((acc, n) => acc + (n.x - atom.x), 0) > 0.01;
}

/** One unit of a turned group label (head symbol, O2, Et, (tBu)2...) placed round the head, in pt relative to the atom. */
export interface PlacedUnit {
  runs: Run[];
  /** Middle of the capital letters (the baseline is capHalf below). x1..y2: the ink box, with subscripts. */
  cy: number;
  /** Where the text starts (left end of its advance box) and its advance width. */
  tx: number;
  tw: number;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  head?: boolean;
  /** Letter outlines (pt, relative to the atom). */
  hulls?: Hulls;
}

/**
 * Units of a group label read from the head: a new unit starts at a capital letter, an italic
 * prefix (tBu) or an opening parenthesis; counts and small letters stay with their unit. A name
 * that the head belongs to (Ph, Me) stays one unit.
 */
function labelUnits(segs: Seg[]): Seg[][] {
  const units: Seg[][] = [];
  let depth = 0;
  let headDone = false;
  for (const sg of segs) {
    for (const ch of sg.text) {
      const start =
        depth === 0 &&
        headDone &&
        sg.kind !== 'sub' &&
        sg.kind !== 'sup' &&
        // H stays with its atom (CH2, OH).
        (/[A-GI-Z(]/.test(ch) || (sg.kind === 'italic' && units.at(-1)?.at(-1)?.kind !== 'italic'));
      if (ch === '(') depth++;
      if (ch === ')') depth--;
      if (!units.length || start) units.push([]);
      const u = units[units.length - 1];
      const last = u[u.length - 1];
      if (last && last.kind === sg.kind && !!last.anchor === !!sg.anchor) last.text += ch;
      else u.push({ text: ch, kind: sg.kind, anchor: sg.anchor });
      if (sg.anchor) headDone = true;
    }
  }
  return units;
}

/**
 * Units of a turned group label laid out round the head (see Atom.labelAngle / labelMode), or
 * null when the label is written as usual.
 */
export function placedGroupUnits(_mol: Molecule, atom: Atom, style: DrawingStyle): PlacedUnit[] | null {
  if (atom.labelAngle === undefined || !atom.abbr) return null;
  const group = abbreviation(atom.abbr);
  if (!group) return null;
  cur = style;
  const fs = style.fontSize;
  let segs: Seg[];
  if (isParsed(group)) segs = group.forward;
  else {
    const runs = labelRuns(group.label, fs).map((r) => ({ text: r.text, kind: r.kind }) as Seg);
    const t = runs[0].text;
    segs = [{ text: t[0], kind: runs[0].kind, anchor: true }, ...(t.length > 1 ? [{ text: t.slice(1), kind: runs[0].kind }] : []), ...runs.slice(1)];
  }
  const units = labelUnits(segs);
  if (units.length < 2) return null;
  const a = (atom.labelAngle * Math.PI) / 180;
  const gap = partGap(fs);
  const out: PlacedUnit[] = [];
  const lay = (u: Seg[]) => layoutSegs(u, fs);
  // Ink box of a unit, its text starting at x1, round the middle of its capitals.
  const ink = (g: GroupLabel, x1: number): Rect => {
    const b = inkBox(g.runs, fs);
    return { x1: x1 + b.x1, x2: x1 + b.x2, y1: b.y1, y2: b.y2 };
  };
  // Head: its anchor symbol centred on the atom, the rest of the head unit (Ph's h) after it.
  const head = lay(units[0]);
  const hb = ink(head, head.startX);
  out.push({ runs: head.runs, cy: 0, tx: head.startX, tw: head.width, ...hb, head: true, hulls: shiftHulls(inkHulls(head.runs, fs), head.startX, 0) });
  const right = Math.cos(a) >= -1e-9;
  for (let i = 1; i < units.length; i++) {
    const g = lay(units[i]);
    const prev = out[i - 1];
    const box = ink(g, -g.width / 2);
    const own = shiftHulls(inkHulls(g.runs, fs), -g.width / 2, 0);
    let c: Point;
    if (atom.labelMode === 'line' || i === 1) {
      // Next unit along the ray from the head, the same clearance between the nearest letter
      // edges of the one before in every direction.
      const from = { x: (prev.x1 + prev.x2) / 2, y: prev.cy };
      c = clearAlongHulls(prev.hulls ?? [rectHull(prev)], own, from, a, gap);
    } else {
      // Sideways: on the same line as the first unit, running right or left (normal spacing).
      c = { x: right ? prev.tx + prev.tw + g.width / 2 : prev.tx - g.width / 2, y: prev.cy };
    }
    out.push({ runs: g.runs, cy: c.y, tx: c.x - g.width / 2, tw: g.width, x1: c.x + box.x1, x2: c.x + box.x2, y1: c.y + box.y1, y2: c.y + box.y2, hulls: shiftHulls(own, c.x, c.y) });
  }
  return out;
}

export function groupLabel(mol: Molecule, atom: Atom, style: DrawingStyle): GroupLabel | null {
  const group = atom.abbr ? abbreviation(atom.abbr) : undefined;
  if (!group) return freeLabel(mol, atom, style);
  const fs = style.fontSize;
  const reversed = bondsFromRight(mol, atom);
  let segs: Seg[];
  if (isParsed(group)) segs = reversed ? group.backward : group.forward;
  else {
    // Known group: the attachment atom is the first character, or the last one when reversed.
    const text = reversed ? (group.reversed ?? group.label) : group.label;
    segs = labelRuns(text, fs).map((r) => ({ text: r.text, kind: r.kind }));
    const k = reversed ? segs.length - 1 : 0;
    const t = segs[k].text;
    const anchorCh = reversed ? t[t.length - 1] : t[0];
    const rest = reversed ? t.slice(0, -1) : t.slice(1);
    const parts: Seg[] = [{ text: anchorCh, kind: segs[k].kind, anchor: true }];
    if (rest) parts[reversed ? 'unshift' : 'push']({ text: rest, kind: segs[k].kind });
    segs.splice(k, 1, ...parts);
  }
  return layoutSegs(segs, fs);
}

/**
 * A free text label on a terminal atom (p-Tol, Tol-p, Ar', [MCl4]): set like a group label, the
 * bond attached at its first character (brackets skipped), or at its last character when the bond comes from the right
 * (as in "p-Tol–N"). Italic markup (*p*-Tol) is read. Labels on more than one bond, element
 * symbols and short placeholders (R, X, M) stay centred on the atom.
 */
function freeLabel(mol: Molecule, atom: Atom, style: DrawingStyle): GroupLabel | null {
  if (isElementSymbol(atom.el) || symOf(atom).length < 3 || mol.bondsOf(atom.id).length !== 1) return null;
  const segs = textSegs(symOf(atom));
  const chars = segs.flatMap((sg, i) => [...sg.text].map((ch, j) => ({ ch, i, j })));
  const visible = chars.filter((c) => !/[\s[\]()-]/.test(c.ch));
  if (!visible.length) return null;
  const reversed = bondsFromRight(mol, atom);
  const pick = reversed ? visible[visible.length - 1] : visible[0];
  const out: Seg[] = [];
  segs.forEach((sg, i) => {
    if (i !== pick.i) return void out.push(sg);
    const t = [...sg.text];
    if (pick.j > 0) out.push({ ...sg, text: t.slice(0, pick.j).join('') });
    out.push({ ...sg, text: t[pick.j], anchor: true });
    if (pick.j < t.length - 1) out.push({ ...sg, text: t.slice(pick.j + 1).join('') });
  });
  return layoutSegs(out, style.fontSize);
}

/** Widths of display segments and where the attachment (anchor) symbol sits. */
export function layoutSegs(segs: Seg[], fs: number): GroupLabel {
  const runs: Run[] = [];
  let x = 0;
  let anchorX = 0;
  let anchorW = 0;
  let seen = false;
  for (const sg of segs) {
    const size = sg.kind === 'sub' || sg.kind === 'sup' ? subOf(fs) : fs;
    const width = textWidth(sg.text, size, sg.kind === 'italic', !!sg.bold);
    if (sg.anchor && !seen) {
      anchorX = x;
      anchorW = width;
      seen = true;
    }
    runs.push({ text: sg.text, kind: sg.kind, width, anchor: sg.anchor, ...(sg.bold ? { bold: true } : {}) });
    x += width;
  }
  if (!seen && runs.length) anchorW = runs[0].width;
  return { text: segs.map((r) => r.text).join(''), runs, startX: -(anchorX + anchorW / 2), width: x, anchorW };
}

/** Shortens segment p->q so it starts outside the label box around p. */
/**
 * Where a line from p towards q leaves an atom's label. With an outline hull (relative to the
 * atom at `center`) the line ends `gap` away from the letters; otherwise at the label box.
 */
function clipAt(p: Point, q: Point, box: LabelBox | null, center: Point = p): Point {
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

function clipAtSymbol(p: Point, q: Point, box: LabelBox, center: Point): Point {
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

function fmt(v: number): string {
  return (Math.round(v * 100) / 100).toString();
}

interface Extent {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

interface Ctx {
  mol: Molecule;
  o: RenderOptions;
  pos: (a: Atom) => Point;
  boxes: Map<number, LabelBox | null>;
  out: string[];
  rings: number[][];
  /** Bonds of rings shown with an aromatic circle (drawn as single lines). */
  aroBonds: Set<number>;
  /** Counter for unique gradient ids. */
  grad?: number;
  /** While a fully coloured bond is drawn with a fade at one end: the colour it fades into. */
  fade?: string;
  /** Extent of each drawn label (for highlights), and of its head atom alone. */
  ext?: Map<number, Extent & { head: Extent }>;
  /** Atoms whose (ionic) charge is written at the square bracket around their complex instead. */
  chargeOutside?: Set<number>;
}

/**
 * A short colour blend from p (colour cp) to q (colour cq) around the middle, as a paint
 * reference. User-space coordinates, so it also works on perfectly horizontal lines.
 */
function gradientPaint(ctx: Ctx, p: Point, q: Point, cp: string, cq: string): string {
  ctx.grad = (ctx.grad ?? 0) + 1;
  const id = `csz-g${ctx.grad}`;
  // A fade at the end of a fully coloured bond: the same blend length, at the far end.
  const [o1, o2] = ctx.fade === cq ? ['0.8', '1'] : ctx.fade === cp ? ['0', '0.2'] : ['0.4', '0.6'];
  ctx.out.push(
    `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="${fmt(p.x)}" y1="${fmt(p.y)}" x2="${fmt(q.x)}" y2="${fmt(q.y)}">` +
      `<stop offset="${o1}" stop-color="${cp}"/><stop offset="${o2}" stop-color="${cq}"/></linearGradient>`,
  );
  return `url(#${id})`;
}

/**
 * Rings drawn in Kekulé form that read as aromatic: six-membered with three alternating double
 * bonds, or five-membered with two double bonds and N, O, S or Se as the remaining atom.
 */
export function aromaticRings(mol: Molecule, rings = mol.rings()): number[][] {
  return rings.filter((ring) => {
    const bonds = ring.map((id, i) => mol.bondBetween(id, ring[(i + 1) % ring.length]));
    if (bonds.some((b) => !b || b.kind !== 'covalent' || b.stereo !== 'none' || b.order > 2)) return false;
    const doubles = bonds.map((b) => b!.order === 2);
    const n = ring.length;
    // No atom with two double bonds in the ring.
    if (doubles.some((d, i) => d && doubles[(i + 1) % n])) return false;
    const count = doubles.filter(Boolean).length;
    if (n === 6) return count === 3;
    if (n === 5 && count === 2) {
      const free = ring.find((_, i) => !doubles[i] && !doubles[(i + n - 1) % n]);
      return free !== undefined && ['N', 'O', 'S', 'Se'].includes(mol.atom(free).el);
    }
    return false;
  });
}

/** Per-ring circle override: true/false when every bond of the ring agrees, else undefined. */
export function ringCircleOverride(mol: Molecule, ring: number[]): boolean | undefined {
  const vals = ring.map((id, i) => mol.bondBetween(id, ring[(i + 1) % ring.length])?.aroCircle);
  return vals.every((v) => v === true) ? true : vals.every((v) => v === false) ? false : undefined;
}

/**
 * The delocalisation ring inside a polygon (vertices in ring order). A regular ring gets a
 * circle of `fraction` of its inradius; a distorted one an ellipse defined by the vertices
 * (axes from their second moments, same scale), shrunk until it keeps clear of every edge.
 * Returns null for a non-convex ring, where no sensible ellipse exists.
 */
export function ringEllipse(pts: Point[], fraction = 0.62): { cx: number; cy: number; rx: number; ry: number; angle: number } | null {
  const n = pts.length;
  const cx = pts.reduce((s, p) => s + p.x, 0) / n;
  const cy = pts.reduce((s, p) => s + p.y, 0) / n;
  // Convex: all turns the same way.
  let sign = 0;
  for (let i = 0; i < n; i++) {
    const [a, b, c] = [pts[i], pts[(i + 1) % n], pts[(i + 2) % n]];
    const z = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
    if (Math.abs(z) < 1e-9) continue;
    if (sign && Math.sign(z) !== sign) return null;
    sign = Math.sign(z);
  }
  let sxx = 0;
  let syy = 0;
  let sxy = 0;
  for (const p of pts) {
    sxx += (p.x - cx) ** 2;
    syy += (p.y - cy) ** 2;
    sxy += (p.x - cx) * (p.y - cy);
  }
  [sxx, syy, sxy] = [sxx / n, syy / n, sxy / n];
  const tr = (sxx + syy) / 2;
  const d = Math.sqrt(((sxx - syy) / 2) ** 2 + sxy ** 2);
  const l1 = tr + d;
  const l2 = Math.max(tr - d, 1e-12);
  const theta = 0.5 * Math.atan2(2 * sxy, sxx - syy);
  // A regular n-gon with circumradius R has l1 = l2 = R²/2: map that onto the usual circle.
  const scale = fraction * Math.cos(Math.PI / n) * Math.SQRT2;
  let rx = Math.sqrt(l1) * scale;
  let ry = Math.sqrt(l2) * scale;
  // Keep a margin to every edge (as in the regular case): shrink while the ellipse gets closer.
  const [c, s] = [Math.cos(theta), Math.sin(theta)];
  const reach = (nx: number, ny: number) => Math.hypot(rx * (nx * c + ny * s), ry * (-nx * s + ny * c)); // support function
  let factor = 1;
  for (let i = 0; i < n; i++) {
    const [a, b] = [pts[i], pts[(i + 1) % n]];
    let nx = b.y - a.y;
    let ny = a.x - b.x;
    const l = Math.hypot(nx, ny) || 1;
    [nx, ny] = [nx / l, ny / l];
    const dist = Math.abs((a.x - cx) * nx + (a.y - cy) * ny);
    const allowed = dist * fraction;
    factor = Math.min(factor, allowed / reach(nx, ny));
  }
  rx *= factor;
  ry *= factor;
  return { cx, cy, rx, ry, angle: (theta * 180) / Math.PI };
}

function ellipseSvg(e: { cx: number; cy: number; rx: number; ry: number; angle: number }, lw: number): string {
  if (Math.abs(e.rx - e.ry) < 0.02 * e.rx) {
    return `<circle cx="${fmt(e.cx)}" cy="${fmt(e.cy)}" r="${fmt((e.rx + e.ry) / 2)}" fill="none" stroke="#000" stroke-width="${fmt(lw)}"/>`;
  }
  return `<ellipse cx="${fmt(e.cx)}" cy="${fmt(e.cy)}" rx="${fmt(e.rx)}" ry="${fmt(e.ry)}" transform="rotate(${fmt(e.angle)} ${fmt(e.cx)} ${fmt(e.cy)})" fill="none" stroke="#000" stroke-width="${fmt(lw)}"/>`;
}

function drawRingCircle(ctx: Ctx, ring: number[]): void {
  const e = ringEllipse(ring.map((id) => ctx.pos(ctx.mol.atom(id))));
  if (e) ctx.out.push(ellipseSvg(e, ctx.o.style.lineWidth));
}

function color(ctx: Ctx, atom: Atom): string {
  if (atom.color && /^#[0-9a-fA-F]{6}$/.test(atom.color)) return atom.color;
  return elementColor(atom.el, ctx.o.colors);
}

/**
 * Colour of a bond half at `atom`. Bonds are black by default; with element colours an atom
 * can colour its bond halves (colorBonds), and a bond can override that (colored).
 */
function bondColor(ctx: Ctx, atom: Atom, bond?: Bond, other?: Atom): string {
  if (bond?.color && /^#[0-9a-fA-F]{6}$/.test(bond.color)) return bond.color;
  if (bond?.colored === 'full' && other) {
    // The bond itself asks for one colour: the chosen end, else a heteroatom over carbon,
    // else the first atom of the bond.
    const a = ctx.mol.atom(bond.a);
    const b = ctx.mol.atom(bond.b);
    const from = bond.colorFrom === b.id ? b : bond.colorFrom === a.id ? a : a.el === 'C' && b.el !== 'C' ? b : a;
    return color(ctx, from);
  }
  const mode = (x: Atom) => bond?.colored ?? x.colorBonds ?? ctx.o.bondColoring ?? 'no';
  const own = mode(atom);
  const theirs = other ? mode(other) : 'no';
  // A 'full' atom paints the whole bond; when both ends are 'full', a heteroatom wins over carbon.
  if (other && theirs === 'full' && (own !== 'full' || (atom.el === 'C' && other.el !== 'C'))) return color(ctx, other);
  return own !== 'no' ? color(ctx, atom) : '#000000';
}

/** Length of one half-wave of a wavy bond in pt: about the width of a wedge's wide end, never tiny. */
export function wavyHalfWave(s: DrawingStyle): number {
  return Math.max(Math.max(s.boldWidth, s.lineWidth) * 1.25, s.lineWidth * 3.5);
}

/** Line from p to q; split into two colour halves when the end colours differ. */
function line(ctx: Ctx, p: Point, q: Point, cp: string, cq: string, width = ctx.o.style.lineWidth, dash = '', cap?: 'butt'): void {
  const attrs = `stroke-width="${fmt(width)}" stroke-linecap="${dash || cap ? 'butt' : (ctx.o.style.lineCap ?? 'round')}"${dash}`;
  if (cp === cq) {
    ctx.out.push(`<line x1="${fmt(p.x)}" y1="${fmt(p.y)}" x2="${fmt(q.x)}" y2="${fmt(q.y)}" stroke="${cp}" ${attrs}/>`);
    return;
  }
  if (ctx.o.bondGradient) {
    const paint = gradientPaint(ctx, p, q, cp, cq);
    ctx.out.push(`<line x1="${fmt(p.x)}" y1="${fmt(p.y)}" x2="${fmt(q.x)}" y2="${fmt(q.y)}" stroke="${paint}" ${attrs}/>`);
    return;
  }
  const m = { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 };
  ctx.out.push(`<line x1="${fmt(p.x)}" y1="${fmt(p.y)}" x2="${fmt(m.x)}" y2="${fmt(m.y)}" stroke="${cp}" ${attrs}/>`);
  ctx.out.push(`<line x1="${fmt(m.x)}" y1="${fmt(m.y)}" x2="${fmt(q.x)}" y2="${fmt(q.y)}" stroke="${cq}" ${attrs}/>`);
}

/** Dashed line that starts and ends with a full dash (at least two dashes). */
function dashedLine(ctx: Ctx, pa: Point, pb: Point, ca: string, cb: string): void {
  const s = ctx.o.style;
  const l = Math.hypot(pb.x - pa.x, pb.y - pa.y);
  const dashLen = Math.min(s.lineWidth * 4, l / 2.7);
  const n = Math.max(2, Math.round((l + dashLen * 0.7) / (dashLen * 1.7)));
  const gap = (l - n * dashLen) / (n - 1);
  line(ctx, pa, pb, ca, cb, s.lineWidth, ` stroke-dasharray="${fmt(dashLen)} ${fmt(Math.max(gap, 0.1))}"`);
}

function ringFor(ctx: Ctx, bond: Bond): number[] | undefined {
  let best: number[] | undefined;
  for (const r of ctx.rings) {
    const i = r.indexOf(bond.a);
    const j = r.indexOf(bond.b);
    if (i < 0 || j < 0) continue;
    if (Math.abs(i - j) !== 1 && Math.abs(i - j) !== r.length - 1) continue;
    // Prefer the ring with more double bonds (keeps benzene lines inside the aromatic ring).
    if (!best || r.length < best.length) best = r;
  }
  return best;
}

/** +1 / -1: which side (relative to a->b normal) a double bond's second line goes; 0 = centred. */
function doubleBondSide(ctx: Ctx, bond: Bond): number {
  if (bond.position !== undefined) return bond.position;
  const { mol } = ctx;
  const a = mol.atom(bond.a);
  const b = mol.atom(bond.b);
  const pa = ctx.pos(a);
  const pb = ctx.pos(b);
  const nx = -(pb.y - pa.y);
  const ny = pb.x - pa.x;
  const ring = ringFor(ctx, bond);
  if (ring) {
    const c = mol.centroid(ring);
    const pc = ctx.pos({ ...a, x: c.x, y: c.y });
    return (pc.x - pa.x) * nx + (pc.y - pa.y) * ny > 0 ? 1 : -1;
  }
  const others = [...mol.neighbors(a.id).filter((n) => n.id !== b.id), ...mol.neighbors(b.id).filter((n) => n.id !== a.id)];
  const degA = mol.neighbors(a.id).length;
  const degB = mol.neighbors(b.id).length;
  // Terminal heteroatom (C=O) or both ends branched symmetrically: centre the bond. An
  // aldehyde (the other end has just one more bond) is the exception: the second line goes on
  // the inner side, towards that bond, so that the corner closes without a gap (Leon 2026-12-08).
  if ((degA === 1 && hasLabel(mol, a) && degB !== 2) || (degB === 1 && hasLabel(mol, b) && degA !== 2)) return 0;
  if (degA === 1 && degB === 1) return 0;
  if (degA === 3 || degB === 3) {
    if ((degA === 3 && degB !== 2) || (degB === 3 && degA !== 2)) return 0;
  }
  let side = 0;
  for (const n of others) {
    const pn = ctx.pos(n);
    side += Math.sign((pn.x - pa.x) * nx + (pn.y - pa.y) * ny);
  }
  // A terminal heteroatom in line with the other bond (O=C=O, nitrile-like): centred.
  if (side === 0 && ((degA === 1 && hasLabel(mol, a)) || (degB === 1 && hasLabel(mol, b)))) return 0;
  return side >= 0 ? 1 : -1;
}

/**
 * Wedge-shaped dative arrow: the wedge (or hash) widens from the acceptor towards the donor in
 * front of (behind) the plane, and a plain arrowhead at the acceptor end shows the direction.
 */
function drawDativeWedge(ctx: Ctx, bond: Bond): void {
  const s = ctx.o.style;
  const donor = ctx.mol.atom(bond.a);
  const acc = ctx.mol.atom(bond.b);
  const pd0 = ctx.pos(donor);
  const pm0 = ctx.pos(acc);
  const pd = clipAt(pd0, pm0, ctx.boxes.get(donor.id) ?? null);
  const pm = clipAt(pm0, pd0, ctx.boxes.get(acc.id) ?? null);
  const col = bondColor(ctx, donor, bond, acc);
  const len = Math.hypot(pd.x - pm.x, pd.y - pm.y) || 1;
  const ux = (pd.x - pm.x) / len;
  const uy = (pd.y - pm.y) / len;
  const nx = -uy;
  const ny = ux;
  const head = Math.max(3.2 * s.lineWidth, s.bondLength * 0.2);
  const hw = head * (2.2 / 5.5);
  const base = { x: pm.x + ux * head, y: pm.y + uy * head };
  if (bond.stereo === 'hash') {
    // Behind the plane: an open (unfilled) arrowhead, its outline inside the filled head's shape.
    const lw = s.lineWidth;
    const tipIn = (lw / 2) * Math.hypot(head, hw) / hw;
    const k = (head - tipIn - lw / 2) / head;
    const tip = { x: pm.x + ux * tipIn, y: pm.y + uy * tipIn };
    const b2 = { x: base.x - ux * (lw / 2), y: base.y - uy * (lw / 2) };
    const hw2 = hw * k;
    ctx.out.push(
      `<path d="M${fmt(tip.x)} ${fmt(tip.y)} L${fmt(b2.x + nx * hw2)} ${fmt(b2.y + ny * hw2)} L${fmt(b2.x - nx * hw2)} ${fmt(b2.y - ny * hw2)} Z" fill="none" stroke="${col}" stroke-width="${fmt(lw)}" stroke-linejoin="miter"/>`,
    );
  } else {
    ctx.out.push(
      `<path d="M${fmt(pm.x)} ${fmt(pm.y)} L${fmt(base.x + nx * hw)} ${fmt(base.y + ny * hw)} L${fmt(base.x - nx * hw)} ${fmt(base.y - ny * hw)} Z" fill="${col}"/>`,
    );
  }
  // The body starts just inside the head and widens to the bold width at the donor.
  const start = { x: base.x - ux * head * 0.27, y: base.y - uy * head * 0.27 };
  const w0 = s.lineWidth / 2;
  const w1 = Math.max(s.boldWidth, s.lineWidth) / 2;
  if (bond.stereo === 'wedge') {
    ctx.out.push(
      `<path d="M${fmt(start.x + nx * w0)} ${fmt(start.y + ny * w0)} L${fmt(pd.x + nx * w1)} ${fmt(pd.y + ny * w1)} ` +
        `L${fmt(pd.x - nx * w1)} ${fmt(pd.y - ny * w1)} L${fmt(start.x - nx * w0)} ${fmt(start.y - ny * w0)} Z" fill="${col}"/>`,
    );
    return;
  }
  const l = Math.hypot(pd.x - base.x, pd.y - base.y);
  const n = Math.max(2, Math.round(l / s.hashSpacing));
  for (let i = 1; i <= n; i++) {
    const t = i / n;
    const w = w0 + (w1 - w0) * t;
    const cx = base.x + (pd.x - base.x) * t;
    const cy = base.y + (pd.y - base.y) * t;
    ctx.out.push(
      `<line x1="${fmt(cx + nx * w)}" y1="${fmt(cy + ny * w)}" x2="${fmt(cx - nx * w)}" y2="${fmt(cy - ny * w)}" stroke="${col}" stroke-width="${fmt(s.lineWidth)}"/>`,
    );
  }
}

let gapCounter = 0;

/**
 * White space on each side of the upper bond where bonds cross, and between an η2 line and the
 * bond it points at (Leon 2026-12-07: the same gap for both, a little smaller than before).
 */
function crossClearance(s: DrawingStyle): number {
  return Math.max(s.lineWidth * 1.3, s.bondLength * 0.05);
}

/**
 * Line width and spacing of a bond's lines: a bold double or triple bond (Leon 2026-12-15) draws
 * every line at the bold width and spaces them so that the white gap between them stays as
 * wide as between normal lines.
 */
function bondLines(s: DrawingStyle, b: Bond): { width: number; spacing: number } {
  const d = s.bondSpacing * s.bondLength;
  if (b.stereo !== 'bold' || b.order === 1 || b.kind !== 'covalent') return { width: s.lineWidth, spacing: d };
  const width = Math.max(s.boldWidth, s.lineWidth);
  return { width, spacing: d + width - s.lineWidth };
}

/** Stacking rank of a bond where two bonds cross: higher lies on top. */
function crossRank(b: Bond): number {
  if (b.depth === 'front') return 4;
  if (b.depth === 'back') return 0;
  if (b.stereo === 'bold' || b.stereo === 'wedge') return 3;
  if (b.stereo === 'hash' || b.kind === 'dashed' || b.kind === 'dotted') return 1;
  return 2;
}

/**
 * Bonds that cross another bond (not at a shared atom) and lie below it: for each, the upper
 * bonds to cut out along, with the width of the gap (the upper bond's drawn width plus a
 * clearance on both sides). Ties: the bond drawn later lies on top.
 */
function crossingGaps(ctx: Ctx): Map<number, { p: Point; q: Point; width: number }[]> {
  const { mol, o } = ctx;
  const s = o.style;
  const out = new Map<number, { p: Point; q: Point; width: number }[]>();
  const bonds = [...mol.bonds.values()];
  const seg = bonds.map((b) => [ctx.pos(mol.atom(b.a)), ctx.pos(mol.atom(b.b))]);
  const cross = (u: Point, v: Point) => u.x * v.y - u.y * v.x;
  const width = (b: Bond) => {
    const lw = s.lineWidth;
    if ((b.stereo === 'bold' && b.order === 1) || b.stereo === 'wedge') return Math.max(s.boldWidth, lw);
    if (b.order > 1 && !ctx.aroBonds.has(b.id)) {
      const bl = bondLines(s, b);
      return (b.order - 1) * bl.spacing + bl.width;
    }
    return lw;
  };
  /** Offset from the bond line to the middle of what is drawn (one-sided double bonds). */
  const bandShift = (b: Bond, sg: Point[]): Point => {
    if (b.order !== 2 || ctx.aroBonds.has(b.id) || b.stereo === 'wedge') return { x: 0, y: 0 };
    const side = doubleBondSide(ctx, b);
    const l = Math.hypot(sg[1].x - sg[0].x, sg[1].y - sg[0].y) || 1;
    const h = (side * bondLines(s, b).spacing) / 2;
    return { x: (-(sg[1].y - sg[0].y) / l) * h, y: ((sg[1].x - sg[0].x) / l) * h };
  };
  // Atoms drawn (almost) on top of each other count as one corner: bonds meeting there do not
  // cross (two rings drawn over each other, a vertex of one on a vertex of the other).
  const nearR = 0.25 * s.bondLength;
  const nearCache = new Map<string, boolean>();
  const near = (x: number, y: number): boolean => {
    if (x === y) return true;
    const key = x < y ? `${x},${y}` : `${y},${x}`;
    let v = nearCache.get(key);
    if (v === undefined) {
      const [px, py] = [ctx.pos(mol.atom(x)), ctx.pos(mol.atom(y))];
      v = !ctx.boxes.get(x) && !ctx.boxes.get(y) && Math.hypot(px.x - py.x, px.y - py.y) < nearR;
      nearCache.set(key, v);
    }
    return v;
  };
  const meet = (b1: Bond, b2: Bond) => near(b1.a, b2.a) || near(b1.a, b2.b) || near(b1.b, b2.a) || near(b1.b, b2.b);
  const shifted = bonds.map((b, i) => {
    const sh = bandShift(b, seg[i]);
    return seg[i].map((q) => ({ x: q.x + sh.x, y: q.y + sh.y }));
  });
  // Pairs already settled by a vertex lying on a bond: "lower:upper".
  const under = new Set<string>();
  // An unlabelled atom that lies on (or right next to) another bond: its bonds run under that
  // bond, so all of them get the gap, not only the one that crosses it. Otherwise the vertex
  // would touch the upper bond and look bonded to it.
  // Atoms on a grid of cells one bond length wide, to find those near a bond quickly.
  const atomList = [...mol.atoms.values()];
  const cell = s.bondLength || 1;
  const grid = new Map<string, number[]>();
  atomList.forEach((at, i) => {
    const q = ctx.pos(at);
    const key = `${Math.floor(q.x / cell)},${Math.floor(q.y / cell)}`;
    const list = grid.get(key);
    if (list) list.push(i);
    else grid.set(key, [i]);
  });
  /** Atoms in the box (pt), in the order of `mol.atoms`. */
  const atomsIn = (x1: number, y1: number, x2: number, y2: number): Atom[] => {
    const found: number[] = [];
    for (let gx = Math.floor(x1 / cell); gx <= Math.floor(x2 / cell); gx++)
      for (let gy = Math.floor(y1 / cell); gy <= Math.floor(y2 / cell); gy++) for (const i of grid.get(`${gx},${gy}`) ?? []) found.push(i);
    return found.sort((p, q) => p - q).map((i) => atomList[i]);
  };
  for (const [ui, up] of bonds.entries()) {
    // The drawn band of the upper bond (beside the bond line for a one-sided double bond).
    const [pa, pb] = shifted[ui];
    const lu = Math.hypot(pb.x - pa.x, pb.y - pa.y) || 1;
    const e = { x: (pb.x - pa.x) / lu, y: (pb.y - pa.y) / lu };
    const gap = width(up) + 2 * crossClearance(s);
    // Only atoms within gap / 2 of the band can lie on it.
    const r = gap / 2 + 1e-6;
    for (const at of atomsIn(Math.min(pa.x, pb.x) - r, Math.min(pa.y, pb.y) - r, Math.max(pa.x, pb.x) + r, Math.max(pa.y, pb.y) + r)) {
      if (near(at.id, up.a) || near(at.id, up.b) || ctx.boxes.get(at.id)) continue;
      const q = ctx.pos(at);
      const along = (q.x - pa.x) * e.x + (q.y - pa.y) * e.y;
      if (along <= 0.05 * lu || along >= 0.95 * lu) continue;
      const off = Math.abs(cross(e, { x: q.x - pa.x, y: q.y - pa.y }));
      if (off >= gap / 2) continue;
      const X = { x: pa.x + e.x * along, y: pa.y + e.y * along };
      for (const lb of mol.bondsOf(at.id)) {
        if (meet(lb, up)) continue;
        if (crossRank(lb) > crossRank(up)) continue;
        const o = ctx.pos(mol.atom(lb.a === at.id ? lb.b : lb.a));
        const lo = Math.hypot(o.x - q.x, o.y - q.y) || 1;
        const sin0 = Math.abs(cross(e, { x: (o.x - q.x) / lo, y: (o.y - q.y) / lo }));
        // A bond lying along the upper one (two rings drawn over each other) is not cut: both
        // would vanish where they overlap. They are drawn on top of each other instead.
        if (sin0 < 0.2) continue;
        const sin = Math.max(0.3, sin0);
        const half = (width(lb) / 2 + gap / 2) / sin + off + s.lineWidth;
        const hp = { x: X.x - e.x * half, y: X.y - e.y * half };
        const hq = { x: X.x + e.x * half, y: X.y + e.y * half };
        out.set(lb.id, [...(out.get(lb.id) ?? []), { p: hp, q: hq, width: gap }]);
        under.add(`${lb.id}:${up.id}`);
      }
    }
  }
  // Pairs of bonds whose bands' boxes overlap (only those can cross), found by a sweep along x
  // and then taken in the order of `mol.bonds`.
  const box = shifted.map(([p, q]) => ({ x1: Math.min(p.x, q.x), x2: Math.max(p.x, q.x), y1: Math.min(p.y, q.y), y2: Math.max(p.y, q.y) }));
  const byX = box.map((_, i) => i).sort((p, q) => box[p].x1 - box[q].x1);
  const pairs: [number, number][] = [];
  for (let m = 0; m < byX.length; m++) {
    const bm = box[byX[m]];
    for (let n = m + 1; n < byX.length && box[byX[n]].x1 <= bm.x2; n++) {
      const bn = box[byX[n]];
      if (bn.y1 > bm.y2 || bn.y2 < bm.y1) continue;
      pairs.push(byX[m] < byX[n] ? [byX[m], byX[n]] : [byX[n], byX[m]]);
    }
  }
  pairs.sort((p, q) => p[0] - q[0] || p[1] - q[1]);
  for (const [i, j] of pairs) {
    {
      const [bi, bj] = [bonds[i], bonds[j]];
      if (meet(bi, bj)) continue;
      // A vertex of one lying on the other already ran it underneath (one consistent order).
      if (under.has(`${bi.id}:${bj.id}`) || under.has(`${bj.id}:${bi.id}`)) continue;
      // Where the drawn bands cross: a one-sided double bond is a band beside its bond line.
      const [p, p2] = shifted[i];
      const [q, q2] = shifted[j];
      const r = { x: p2.x - p.x, y: p2.y - p.y };
      const d = { x: q2.x - q.x, y: q2.y - q.y };
      const den = cross(r, d);
      if (Math.abs(den) < 1e-9) continue;
      const w = { x: q.x - p.x, y: q.y - p.y };
      const t = cross(w, d) / den;
      const u = cross(w, r) / den;
      if (t <= 0.02 || t >= 0.98 || u <= 0.02 || u >= 0.98) continue;
      const iOnTop = crossRank(bi) > crossRank(bj);
      const tie = crossRank(bi) === crossRank(bj);
      const [lower, upper, us] = iOnTop ? [bj, bi, seg[i]] : tie || !iOnTop ? [bi, bj, seg[j]] : [bi, bj, seg[j]];
      const gap = width(upper) + 2 * crossClearance(s);
      // The hole is a short piece of the upper bond centred on the crossing, just long enough to
      // cut straight through the lower bond. Running the hole along the whole upper bond would
      // end it at the upper bond's atom: a crossing near that end was then cut at a slant.
      const X = { x: p.x + r.x * t, y: p.y + r.y * t };
      const lu = Math.hypot(us[1].x - us[0].x, us[1].y - us[0].y) || 1;
      const e = { x: (us[1].x - us[0].x) / lu, y: (us[1].y - us[0].y) / lu };
      const ls = lower === bi ? seg[i] : seg[j];
      const ll = Math.hypot(ls[1].x - ls[0].x, ls[1].y - ls[0].y) || 1;
      const sin = Math.abs(cross(e, { x: (ls[1].x - ls[0].x) / ll, y: (ls[1].y - ls[0].y) / ll })) || 1;
      // A double bond with its second line on one side is a band beside the bond line: the hole
      // follows the upper band, and is long enough for the lower band on either side.
      const C = X;
      const half = (width(lower) + gap / 2) / sin + s.lineWidth;
      const hp = { x: C.x - e.x * half, y: C.y - e.y * half };
      const hq = { x: C.x + e.x * half, y: C.y + e.y * half };
      out.set(lower.id, [...(out.get(lower.id) ?? []), { p: hp, q: hq, width: gap }]);
      // The second line of a lower one-sided double bond is shorter than the bond: a crossing
      // close to one end would leave a stub of it beyond the hole. Cut it away to that end.
      const ish = bandShift(lower, ls);
      if (ish.x || ish.y) {
        const L = ls.map((q) => ({ x: q.x + 2 * ish.x, y: q.y + 2 * ish.y }));
        const dl = { x: L[1].x - L[0].x, y: L[1].y - L[0].y };
        const den2 = cross(e, dl);
        if (Math.abs(den2) > 1e-9) {
          const wv = { x: L[0].x - X.x, y: L[0].y - X.y };
          const v = cross(e, wv) / -den2;
          const at = (f: number) => ({ x: L[0].x + dl.x * f, y: L[0].y + dl.y * f });
          const reach = (0.3 * s.bondLength) / ll;
          const thin = 3 * s.lineWidth;
          if (v > 0 && v < reach) out.get(lower.id)!.push({ p: at(-0.05), q: at(v), width: thin });
          else if (v < 1 && v > 1 - reach) out.get(lower.id)!.push({ p: at(v), q: at(1.05), width: thin });
        }
      }
    }
  }
  return out;
}

/** Convex hull (Andrew's monotone chain), counter-clockwise. */
function convexHull(points: Point[]): Point[] {
  const p = [...points].sort((a, b) => a.x - b.x || a.y - b.y);
  if (p.length < 3) return p;
  const cross = (o: Point, a: Point, b: Point) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const lower: Point[] = [];
  for (const q of p) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], q) <= 0) lower.pop();
    lower.push(q);
  }
  const upper: Point[] = [];
  for (const q of [...p].reverse()) {
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], q) <= 0) upper.pop();
    upper.push(q);
  }
  return [...lower.slice(0, -1), ...upper.slice(0, -1)];
}

/** Whether `bond` is a side edge of a ring drawn in perspective (next to its bold front edge). */
function perspectiveSide(ctx: Ctx, bond: Bond): boolean {
  for (const h of ctx.mol.haptics.values()) {
    const ring = ctx.rings.find((r) => r.length === h.atoms.length && r.every((x) => h.atoms.includes(x)));
    if (!ring || !ring.includes(bond.a) || !ring.includes(bond.b)) continue;
    const edges = ring.map((id, i) => ctx.mol.bondBetween(id, ring[(i + 1) % ring.length]));
    if (edges.some((e) => e?.stereo === 'bold')) return true;
  }
  return false;
}

/**
 * A filled outline; with `grow` > 0 also stroked in its own colour with round joins, which
 * widens it by `grow` on every side and rounds all its corners (round line-end style).
 */
function filledOutline(pts: Point[], fill: string, grow: number): string {
  const d = `M${pts.map((q) => `${fmt(q.x)} ${fmt(q.y)}`).join(' L')} Z`;
  return grow > 0
    ? `<path d="${d}" fill="${fill}" stroke="${fill}" stroke-width="${fmt(2 * grow)}" stroke-linejoin="round"/>`
    : `<path d="${d}" fill="${fill}"/>`;
}

/**
 * Square line ends: lines that meet at a bare vertex would leave a notch on the outer side of
 * the corner. Each such corner is filled to a sharp mitre (bevelled when very acute), so the
 * lines join in one corner.
 */
function drawMitreJoins(ctx: Ctx): void {
  const { mol } = ctx;
  const h = ctx.o.style.lineWidth / 2;
  const plain = (b: Bond) => b.order === 1 && b.kind === 'covalent' && b.stereo === 'none' && b.depth !== 'back';
  for (const at of mol.atoms.values()) {
    if (ctx.boxes.get(at.id)) continue;
    const bonds = mol.bondsOf(at.id);
    const lines = bonds.filter((b) => plain(b) || ctx.aroBonds.has(b.id));
    if (lines.length < 2) continue;
    const p = ctx.pos(at);
    const dirs = lines
      .map((b) => {
        const q = ctx.pos(mol.atom(b.a === at.id ? b.b : b.a));
        const l = Math.hypot(q.x - p.x, q.y - p.y) || 1;
        return { x: (q.x - p.x) / l, y: (q.y - p.y) / l, t: Math.atan2(q.y - p.y, q.x - p.x), b };
      })
      .sort((u, v) => u.t - v.t);
    // Every bond at the atom, in angular order: only neighbouring plain lines with nothing between them join.
    const all = bonds.map((b) => {
      const q = ctx.pos(mol.atom(b.a === at.id ? b.b : b.a));
      return Math.atan2(q.y - p.y, q.x - p.x);
    });
    for (let i = 0; i < dirs.length; i++) {
      const d1 = dirs[i];
      const d2 = dirs[(i + 1) % dirs.length];
      if (d1 === d2) continue;
      let gap = d2.t - d1.t;
      if (gap <= 0) gap += 2 * Math.PI;
      if (gap >= Math.PI - 1e-6) continue; // the outer side of this pair faces the other way
      if (all.some((t) => {
        let g = t - d1.t;
        if (g <= 1e-9) g += 2 * Math.PI;
        return g < gap - 1e-9;
      })) continue;
      // The outer side lies opposite the bisector.
      const bis = { x: d1.x + d2.x, y: d1.y + d2.y };
      const norm = (d: Point) => {
        const m = { x: -d.y, y: d.x };
        return m.x * bis.x + m.y * bis.y > 0 ? { x: -m.x, y: -m.y } : m;
      };
      const m1 = norm(d1);
      const m2 = norm(d2);
      const e1 = { x: p.x + m1.x * h, y: p.y + m1.y * h };
      const e2 = { x: p.x + m2.x * h, y: p.y + m2.y * h };
      const den = d1.x * d2.y - d1.y * d2.x;
      let pts = [p, e1, e2];
      if (Math.abs(den) > 1e-9) {
        const t = ((e2.x - e1.x) * d2.y - (e2.y - e1.y) * d2.x) / den;
        const x = { x: e1.x + d1.x * t, y: e1.y + d1.y * t };
        if (Math.hypot(x.x - p.x, x.y - p.y) <= 4 * h) pts = [p, e1, x, e2];
      }
      const col = bondColor(ctx, at, d1.b, mol.atom(d1.b.a === at.id ? d1.b.b : d1.b.a));
      ctx.out.push(`<path d="M${pts.map((q) => `${fmt(q.x)} ${fmt(q.y)}`).join(' L')} Z" fill="${col}"/>`);
    }
  }
}

/** Whether another bond at `atom` is a bold single bond (perspective front edge). */
/**
 * A bond drawn with a bold band on its axis: a bold single bond, and the axis line of a bold
 * triple or off-centre bold double bond. Lines and bands meet such a band in mitred corners.
 */
function boldBand(ctx: Ctx, b: Bond): boolean {
  if (b.stereo !== 'bold' || b.kind !== 'covalent') return false;
  if (b.order === 1 || b.order === 3) return true;
  return b.order === 2 && doubleBondSide(ctx, b) !== 0;
}

function meetsBold(ctx: Ctx, atom: number, bondId: number): boolean {
  return ctx.mol.bondsOf(atom).some((b) => b.id !== bondId && boldBand(ctx, b));
}

function drawBond(ctx: Ctx, bond: Bond): void {
  // A dative bond drawn in perspective: a wedge/hash starting at the acceptor (the metal, the
  // stereocentre), with the arrowhead at its narrow end when arrows are shown.
  if (bond.kind === 'dative' && (bond.stereo === 'wedge' || bond.stereo === 'hash') && bond.order === 1) {
    if (!ctx.o.dativeArrows) return drawBond(ctx, { ...bond, a: bond.b, b: bond.a, kind: 'covalent' });
    return drawDativeWedge(ctx, bond);
  }
  // A fully coloured bond between atoms of different colours can fade into the other atom's
  // colour at that atom's end: drawn as a two-coloured bond whose gradient sits at the end.
  const end = endFade(ctx, bond);
  if (!end) return drawBondLines(ctx, bond);
  const o = ctx.o;
  ctx.o = { ...o, bondGradient: true };
  ctx.fade = end.color;
  try {
    drawBondLines(ctx, bond, end);
  } finally {
    ctx.o = o;
    ctx.fade = undefined;
  }
}

/** The atom end where a fully coloured bond fades into that atom's own colour, if it does. */
function endFade(ctx: Ctx, bond: Bond): { atom: number; color: string } | null {
  if (!ctx.o.endGradient || bond.color || bond.kind === 'dative' || bond.kind === 'dotted') return null;
  const a = ctx.mol.atom(bond.a);
  const b = ctx.mol.atom(bond.b);
  const c = bondColor(ctx, a, bond, b);
  if (c !== bondColor(ctx, b, bond, a)) return null;
  const ka = color(ctx, a);
  const kb = color(ctx, b);
  if (ka === kb) return null;
  if (ka === c) return { atom: b.id, color: kb };
  if (kb === c) return { atom: a.id, color: ka };
  return null;
}

function drawBondLines(ctx: Ctx, bond: Bond, fade?: { atom: number; color: string }): void {
  const { mol, o } = ctx;
  const s = o.style;
  const a = mol.atom(bond.a);
  const b = mol.atom(bond.b);
  const pa0 = ctx.pos(a);
  const pb0 = ctx.pos(b);
  const ba = ctx.boxes.get(a.id) ?? null;
  const bb = ctx.boxes.get(b.id) ?? null;
  const pa = clipAt(pa0, pb0, ba);
  const pb = clipAt(pb0, pa0, bb);
  const ca = fade?.atom === a.id ? fade.color : bondColor(ctx, a, bond, b);
  const cb = fade?.atom === b.id ? fade.color : bondColor(ctx, b, bond, a);
  const len = Math.hypot(pb0.x - pa0.x, pb0.y - pa0.y) || 1;
  const ux = (pb0.x - pa0.x) / len;
  const uy = (pb0.y - pa0.y) / len;
  const nx = -uy;
  const ny = ux;
  // Line spacing and width: wider for bold double and triple bonds.
  const { spacing: d, width: lw } = bondLines(s, bond);

  // A hidden edge of a cage drawn in perspective: dashed like the back edges in the IUPAC drawings.
  if (bond.depth === 'back' && bond.kind === 'covalent' && bond.order === 1 && bond.stereo === 'none') return dashedLine(ctx, pa, pb, ca, cb);

  if (bond.kind === 'dashed' || bond.kind === 'dotted') {
    // Dashes start and end with a full dash; dots are round dots of line width.
    const l = Math.hypot(pb.x - pa.x, pb.y - pa.y);
    if (bond.kind === 'dashed') return dashedLine(ctx, pa, pb, ca, cb);
    const n = Math.max(2, Math.round(l / (s.lineWidth * 3)));
    const step = l / n;
    return void ctx.out.push(
      `<line x1="${fmt(pa.x)}" y1="${fmt(pa.y)}" x2="${fmt(pb.x)}" y2="${fmt(pb.y)}" stroke="${ca}" stroke-width="${fmt(s.lineWidth * 1.3)}" stroke-linecap="round" stroke-dasharray="0 ${fmt(step)}"/>`,
    );
  }

  if (bond.kind === 'dative') {
    if (!o.dativeArrows) return line(ctx, pa, pb, ca, cb);
    const head = Math.max(3.2 * s.lineWidth, s.bondLength * 0.2);
    // Same shape as the toolbar pictogram: a plain filled triangle, half-width : length = 2.2 : 5.5.
    const hw = head * (2.2 / 5.5);
    const base = { x: pb.x - ux * head, y: pb.y - uy * head };
    line(ctx, pa, { x: base.x + ux * head * 0.27, y: base.y + uy * head * 0.27 }, ca, ca);
    ctx.out.push(
      `<path d="M${fmt(pb.x)} ${fmt(pb.y)} L${fmt(base.x + nx * hw)} ${fmt(base.y + ny * hw)} ` +
        `L${fmt(base.x - nx * hw)} ${fmt(base.y - ny * hw)} Z" fill="${ca}"/>`,
    );
    return;
  }

  if (bond.stereo === 'bold' && bond.order === 1) {
    // Bold bond: a filled band whose ends are cut along the adjacent bonds, so nothing sticks out.
    // With round line ends the band is drawn half a line width narrower and stroked with round
    // joins: every corner (free ends and where it meets other lines) is rounded like a line cap.
    const sh = (s.lineCap ?? 'round') === 'round' ? s.lineWidth / 2 : 0;
    const w = Math.max(s.boldWidth, s.lineWidth) / 2 - sh;
    const [a1, a2, am] = boldEnd(ctx, a, b, pa, ba ? null : bond.id, w, sh);
    const [b2, b1, bm] = boldEnd(ctx, b, a, pb, bb ? null : bond.id, w, sh);
    const extra = (q: Point | null) => (q ? [q] : []);
    const poly = (pts: Point[], fill: string) => ctx.out.push(filledOutline(pts, fill, sh));
    if (ca === cb) poly([a1, b1, ...extra(bm), b2, a2, ...extra(am)], ca);
    else if (o.bondGradient) poly([a1, b1, ...extra(bm), b2, a2, ...extra(am)], gradientPaint(ctx, pa, pb, ca, cb));
    else {
      const mid = (p: Point, q: Point) => ({ x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 });
      poly([a1, mid(a1, b1), mid(a2, b2), a2, ...extra(am)], ca);
      poly([mid(a1, b1), b1, ...extra(bm), b2, mid(a2, b2)], cb);
    }
    return;
  }

  if (bond.stereo === 'wavy' && bond.order === 1) {
    // Wavy bond (IUPAC ST-1.2, configuration unknown): a row of alternating half circles
    // along the bond, starting at atom a. Whole half-waves, so both ends lie on the bond axis.
    const l = Math.hypot(pb.x - pa.x, pb.y - pa.y);
    const n = Math.max(2, Math.round(l / wavyHalfWave(s)));
    const amp = wavyHalfWave(s) * 0.55;
    const step = l / n;
    let d = `M${fmt(pa.x)} ${fmt(pa.y)}`;
    for (let i = 0; i < n; i++) {
      const sgn = i % 2 ? -1 : 1;
      const t0 = i * step;
      const c1 = { x: pa.x + ux * (t0 + step * 0.05) + nx * amp * sgn * 1.33, y: pa.y + uy * (t0 + step * 0.05) + ny * amp * sgn * 1.33 };
      const c2 = { x: pa.x + ux * (t0 + step * 0.95) + nx * amp * sgn * 1.33, y: pa.y + uy * (t0 + step * 0.95) + ny * amp * sgn * 1.33 };
      const e = { x: pa.x + ux * (t0 + step), y: pa.y + uy * (t0 + step) };
      d += ` C${fmt(c1.x)} ${fmt(c1.y)} ${fmt(c2.x)} ${fmt(c2.y)} ${fmt(e.x)} ${fmt(e.y)}`;
    }
    const paint = ca === cb ? ca : gradientPaint(ctx, pa, pb, ca, cb);
    ctx.out.push(`<path d="${d}" fill="none" stroke="${paint}" stroke-width="${fmt(s.lineWidth)}" stroke-linecap="round" stroke-linejoin="round"/>`);
    return;
  }

  if (bond.stereo === 'wedge' && bond.order === 1) {
    // The narrow end is exactly as wide as a normal line, never thinner; the wide end is the bold width.
    const w0 = s.lineWidth / 2;
    const w1 = Math.max(s.boldWidth, s.lineWidth) / 2;
    const at = (t: number, sgn: number): Point => {
      const w = w0 + (w1 - w0) * t;
      return { x: pa.x + (pb.x - pa.x) * t + nx * w * sgn, y: pa.y + (pb.y - pa.y) * t + ny * w * sgn };
    };
    const poly = (pts: Point[], fill: string) =>
      ctx.out.push(`<path d="M${pts.map((q) => `${fmt(q.x)} ${fmt(q.y)}`).join(' L')} Z" fill="${fill}"/>`);
    // The wide end at a bare vertex with other bonds is cut along them like a bold bond, so the
    // wedge and the lines there form clean corners (no flat end with notches beside it).
    let wide: Point[] = [at(1, 1), at(1, -1)];
    if (!bb && ctx.mol.bondsOf(b.id).length > 1) {
      const [b2, b1, bm] = boldEnd(ctx, b, a, pb, bond.id, w1);
      wide = [b1, ...(bm ? [bm] : []), b2];
    }
    // Two colours: a short gradient like the other bonds, or two halves.
    if (ca === cb) poly([at(0, 1), ...wide, at(0, -1)], ca);
    else if (o.bondGradient) poly([at(0, 1), ...wide, at(0, -1)], gradientPaint(ctx, pa, pb, ca, cb));
    else {
      poly([at(0, 1), at(0.5, 1), at(0.5, -1), at(0, -1)], ca);
      poly([at(0.5, 1), ...wide, at(0.5, -1)], cb);
    }
    return;
  }
  if (bond.stereo === 'hash' && bond.order === 1) {
    const l = Math.hypot(pb.x - pa.x, pb.y - pa.y);
    const n = Math.max(2, Math.round(l / s.hashSpacing));
    const paint = ca !== cb && o.bondGradient ? gradientPaint(ctx, pa, pb, ca, cb) : null;
    // A hash at both ends, where the plain wedge would start and end.
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      // Hash lines grow from the normal line width (never thinner) to the bold width.
      const w = s.lineWidth / 2 + (Math.max(s.boldWidth, s.lineWidth) / 2 - s.lineWidth / 2) * t;
      const cx = pa.x + (pb.x - pa.x) * t;
      const cy = pa.y + (pb.y - pa.y) * t;
      const c = paint ?? (t < 0.5 ? ca : cb);
      ctx.out.push(
        `<line x1="${fmt(cx + nx * w)}" y1="${fmt(cy + ny * w)}" x2="${fmt(cx - nx * w)}" y2="${fmt(cy - ny * w)}" stroke="${c}" stroke-width="${fmt(s.lineWidth)}"/>`,
      );
    }
    return;
  }

  if (bond.order === 1) {
    // Where the line meets a bold bond at a bare vertex, it ends flat at the atom, so that the
    // bold band's mitred end forms the corner (one inner and one outer corner, no round cap
    // beside the band).
    // Only a true corner (the atom has just this line and the band) or a side edge of a ring
    // in perspective joins the band; at a branched atom the other lines stay plain lines, they
    // must never widen into pseudo-wedges (Leon 2026-12-11, spiro atom).
    const joins = (at: Atom) => meetsBold(ctx, at.id, bond.id) && (ctx.mol.bondsOf(at.id).length === 2 || !!perspectiveSide(ctx, bond));
    const jointA = !ba && joins(a);
    const jointB = !bb && joins(b);
    if (!jointA && !jointB) return line(ctx, pa, pb, ca, cb);
    const sh = (s.lineCap ?? 'round') === 'round' ? s.lineWidth / 2 : 0;
    if (ca !== cb) {
      line(ctx, pa, pb, ca, cb, s.lineWidth, '', 'butt');
      if (sh && !jointA) ctx.out.push(`<circle cx="${fmt(pa.x)}" cy="${fmt(pa.y)}" r="${fmt(sh)}" fill="${ca}"/>`);
      if (sh && !jointB) ctx.out.push(`<circle cx="${fmt(pb.x)}" cy="${fmt(pb.y)}" r="${fmt(sh)}" fill="${cb}"/>`);
    } else {
      // The line as a filled outline: at a joint end it reaches the bold band's outer corner
      // (mitre, or bevel at an acute joint), so line and band form one corner on each side.
      // In a ring drawn in perspective, the side edges running back from the bold front edge
      // are wedges: as wide as the band at the front, a normal line at the back. With round line
      // ends the outline is drawn narrower and stroked with round joins (rounded corners and ends).
      const taper = perspectiveSide(ctx, bond);
      const w = Math.max(s.boldWidth, s.lineWidth) / 2 - sh;
      const end = (p: Point, q: Point, joint: boolean, at: Atom): Point[] => {
        const h = joint && taper ? w : s.lineWidth / 2 - sh;
        const l = Math.hypot(q.x - p.x, q.y - p.y) || 1;
        const m = { x: -(q.y - p.y) / l, y: (q.x - p.x) / l };
        const side = [{ x: p.x + m.x * h, y: p.y + m.y * h }, { x: p.x - m.x * h, y: p.y - m.y * h }];
        if (!joint) return side;
        const bold = ctx.mol.bondsOf(at.id).find((x) => x.id !== bond.id && boldBand(ctx, x))!;
        const other = ctx.mol.atom(bold.a === at.id ? bold.b : bold.a);
        const [c1, c2] = boldEnd(ctx, at, other, p, bold.id, w, sh);
        // Only the band's corner on this line's side belongs to its outline: the corner on the
        // far side is the band's joint with another bond, and would widen this line into a
        // wedge towards the band.
        const d = { x: (q.x - p.x) / l, y: (q.y - p.y) / l };
        const mine = [c1, c2].filter((c) => (c.x - p.x) * d.x + (c.y - p.y) * d.y > -s.lineWidth / 2);
        return [...side, ...(taper || !mine.length ? [c1, c2] : mine)];
      };
      ctx.out.push(filledOutline(convexHull([...end(pa, pb, jointA, a), ...end(pb, pa, jointB, b)]), ca, sh));
    }
    return;
  }

  // Bold double and triple bonds (Leon 2026-12-15): every line a filled band with the ends of a
  // bold single bond, the line on the bond axis cut along the adjacent bonds like one.
  const boldMulti = bond.stereo === 'bold' && bond.kind === 'covalent' && bond.order > 1;
  const seg = (p: Point, q: Point, axis = false): void => {
    if (!boldMulti) return line(ctx, p, q, ca, cb, lw);
    const sh = (s.lineCap ?? 'round') === 'round' ? s.lineWidth / 2 : 0;
    const w = lw / 2 - sh;
    let a1: Point, a2: Point, b1: Point, b2: Point;
    let am: Point | null = null;
    let bm: Point | null = null;
    if (axis) {
      [a1, a2, am] = boldEnd(ctx, a, b, p, ba ? null : bond.id, w, sh);
      [b2, b1, bm] = boldEnd(ctx, b, a, q, bb ? null : bond.id, w, sh);
    } else {
      const l = Math.hypot(q.x - p.x, q.y - p.y) || 1;
      const m = { x: (-(q.y - p.y) / l) * w, y: ((q.x - p.x) / l) * w };
      [a1, a2] = [{ x: p.x + m.x, y: p.y + m.y }, { x: p.x - m.x, y: p.y - m.y }];
      [b1, b2] = [{ x: q.x + m.x, y: q.y + m.y }, { x: q.x - m.x, y: q.y - m.y }];
    }
    const extra = (r: Point | null) => (r ? [r] : []);
    const poly = (pts: Point[], fill: string) => ctx.out.push(filledOutline(pts, fill, sh));
    if (ca === cb) poly([a1, b1, ...extra(bm), b2, a2, ...extra(am)], ca);
    else if (o.bondGradient) poly([a1, b1, ...extra(bm), b2, a2, ...extra(am)], gradientPaint(ctx, p, q, ca, cb));
    else {
      const mid = (u: Point, v: Point) => ({ x: (u.x + v.x) / 2, y: (u.y + v.y) / 2 });
      poly([a1, mid(a1, b1), mid(a2, b2), a2, ...extra(am)], ca);
      poly([mid(a1, b1), b1, ...extra(bm), b2, mid(a2, b2)], cb);
    }
  };

  if (bond.order === 3) {
    seg(pa, pb, true);
    for (const sign of [1, -1]) {
      const off = { x: nx * d * sign, y: ny * d * sign };
      // Parallel to the middle line, each end cut at its label.
      const p = clipAt({ x: pa0.x + off.x, y: pa0.y + off.y }, { x: pb0.x + off.x, y: pb0.y + off.y }, ba, pa0);
      const q = clipAt({ x: pb0.x + off.x, y: pb0.y + off.y }, { x: pa0.x + off.x, y: pa0.y + off.y }, bb, pb0);
      seg(p, q);
    }
    return;
  }

  // Double bond.
  let side = doubleBondSide(ctx, bond);
  // The inner line is shortened at unlabelled ends so that it stays inside the ring/angle and
  // keeps a small gap to the neighbouring bonds on its side (acute angles, e.g. cyclopropene).
  let trimA = 0;
  let trimB = 0;
  if (side !== 0) {
    const nIn = { x: nx * side, y: ny * side };
    trimA = ba ? 0 : innerTrim(ctx, bond, a, { x: ux, y: uy }, nIn, d);
    trimB = bb ? 0 : innerTrim(ctx, bond, b, { x: -ux, y: -uy }, nIn, d);
    // Too little left of the inner line: a centred double bond reads better.
    if (len - trimA - trimB < len * 0.3) side = 0;
  }
  if (side === 0) {
    for (const sign of [0.5, -0.5]) {
      const off = { x: nx * d * sign, y: ny * d * sign };
      const p = clipAt({ x: pa0.x + off.x, y: pa0.y + off.y }, { x: pb0.x + off.x, y: pb0.y + off.y }, ba, pa0);
      const q = clipAt({ x: pb0.x + off.x, y: pb0.y + off.y }, { x: pa0.x + off.x, y: pa0.y + off.y }, bb, pb0);
      seg(p, q);
    }
    return;
  }
  seg(pa, pb, true);
  const off = { x: nx * d * side, y: ny * d * side };
  let p = { x: pa0.x + off.x, y: pa0.y + off.y };
  let q = { x: pb0.x + off.x, y: pb0.y + off.y };
  p = ba ? clipAt(p, q, ba, pa0) : { x: p.x + ux * trimA, y: p.y + uy * trimA };
  q = bb ? clipAt(q, p, bb, pb0) : { x: q.x - ux * trimB, y: q.y - uy * trimB };
  seg(p, q);
}

/** Smallest gap between the inner line of a double bond and a neighbouring bond (pt, edge to edge). */
export function innerLineGap(s: DrawingStyle): number {
  return Math.max(s.lineWidth * 0.6, s.bondLength * 0.03);
}

/**
 * How far (pt) the inner line of a double bond is shortened at atom `at`: at least 0.9 × the
 * line spacing, and enough that its end keeps innerLineGap to every other bond at that atom on
 * the inner side. `u`: unit vector along the bond away from `at`; `nIn`: unit normal towards the
 * inner line; `d`: the line spacing.
 */
function innerTrim(ctx: Ctx, bond: Bond, at: Atom, u: Point, nIn: Point, d: number): number {
  const s = ctx.o.style;
  const p0 = ctx.pos(at);
  let t = d * 0.9;
  for (const nb of ctx.mol.bondsOf(at.id)) {
    if (nb.id === bond.id) continue;
    const q = ctx.pos(ctx.mol.atom(nb.a === at.id ? nb.b : nb.a));
    const l = Math.hypot(q.x - p0.x, q.y - p0.y);
    if (l < 1e-6) continue;
    const v = { x: (q.x - p0.x) / l, y: (q.y - p0.y) / l };
    const sin = v.x * nIn.x + v.y * nIn.y;
    if (sin < 0.05) continue;
    const cos = v.x * u.x + v.y * u.y;
    // Half widths of both lines plus the gap; wide stereo bonds take more room.
    const wide = nb.stereo === 'bold' || nb.stereo === 'wedge' ? Math.max(s.boldWidth, s.lineWidth) / 2 : s.lineWidth / 2;
    const g = s.lineWidth / 2 + wide + innerLineGap(s);
    // Distance of the end point (t along u, d along nIn) from the neighbour's line: t·sin − d·cos.
    t = Math.max(t, (g + d * cos) / sin);
  }
  return t;
}

function drawHaptic(ctx: Ctx, h: { metal: number; atoms: number[] }): void {
  const { mol, o } = ctx;
  const metal = mol.atom(h.metal);
  const c = mol.centroid(h.atoms);
  const pc = ctx.pos({ ...metal, x: c.x, y: c.y });
  const pm0 = ctx.pos(metal);
  const pm = clipAt(pm0, pc, ctx.boxes.get(metal.id) ?? null);
  // A closed ring drawn with single bonds only is shown as a delocalised π system.
  const ring = ctx.rings.find((r) => r.length === h.atoms.length && r.every((x) => h.atoms.includes(x)));
  const delocalised = !!ring && ring.every((id, i) => mol.bondBetween(id, ring[(i + 1) % ring.length])?.order === 1);
  const ellipse = delocalised ? ringEllipse(ring.map((id) => ctx.pos(mol.atom(id)))) : null;
  if (delocalised && (hapticMode(o) !== 'circle' || !ellipse)) {
    // Without the circle, a line to the ring centre would read as a bond to nothing:
    // dashed lines to every ring atom instead.
    const col = bondColor(ctx, metal);
    for (const id of ring) {
      const pa = ctx.pos(mol.atom(id));
      const from = clipAt(pm0, pa, ctx.boxes.get(metal.id) ?? null);
      const box = ctx.boxes.get(id) ?? null;
      dashedLine(ctx, from, box ? clipAt(pa, from, box) : pa, col, col);
    }
    return;
  }
  const col = bondColor(ctx, metal);
  // η2 to a bond (alkene, alkyne, CO2): the line ends just before the bond's nearest line, with
  // a gap like at a crossing, only a little smaller (as drawn in the Red Book).
  const pi = h.atoms.length === 2 ? mol.bondBetween(h.atoms[0], h.atoms[1]) : undefined;
  if (pi) {
    const s = o.style;
    const pa = ctx.pos(mol.atom(pi.a));
    const pb = ctx.pos(mol.atom(pi.b));
    const bl = Math.hypot(pb.x - pa.x, pb.y - pa.y) || 1;
    const n = { x: -(pb.y - pa.y) / bl, y: (pb.x - pa.x) / bl };
    const d = s.bondSpacing * s.bondLength;
    const offsets =
      pi.order === 3 ? [-d, 0, d] : pi.order === 2 && !ctx.aroBonds.has(pi.id) ? (doubleBondSide(ctx, pi) === 0 ? [-d / 2, d / 2] : [0, d * doubleBondSide(ctx, pi)]) : [0];
    // Side of the bond the metal is on; the nearest drawn line on that side.
    const sm = Math.sign((pm.x - pc.x) * n.x + (pm.y - pc.y) * n.y) || 1;
    const edge = Math.max(...offsets.map((x) => x * sm));
    const wide = pi.stereo === 'bold' || pi.stereo === 'wedge' ? Math.max(s.boldWidth, s.lineWidth) / 2 : s.lineWidth / 2;
    const gap = crossClearance(s);
    const len = Math.hypot(pc.x - pm.x, pc.y - pm.y) || 1;
    const v = { x: (pc.x - pm.x) / len, y: (pc.y - pm.y) / len };
    const sin = Math.abs(v.x * n.x + v.y * n.y) || 1;
    const back = (edge + wide + gap + s.lineWidth / 2) / sin;
    if (len - back > s.lineWidth) line(ctx, pm, { x: pc.x - v.x * back, y: pc.y - v.y * back }, col, col);
    return;
  }
  // A ring in perspective: the η line passes behind the bold front edge, with a gap.
  const front = ring ? frontCrossing(ctx, ring, pm, pc) : null;
  if (front !== null) {
    const len = Math.hypot(pc.x - pm.x, pc.y - pm.y);
    const gap = (Math.max(o.style.boldWidth, o.style.lineWidth) / 2 + 2 * o.style.lineWidth) / len;
    const at = (t: number) => ({ x: pm.x + (pc.x - pm.x) * t, y: pm.y + (pc.y - pm.y) * t });
    if (front - gap > 0) line(ctx, pm, at(front - gap), col, col);
    if (front + gap < 1) line(ctx, at(front + gap), pc, col, col);
  } else line(ctx, pm, pc, col, col);
  if (hapticMode(o) === 'circle' && delocalised) {
    ctx.out.push(ellipseSvg(ellipse!, o.style.lineWidth));
  }
}

/** Where (0..1 along p -> q) the segment crosses a bold bond of `ring`, or null. */
function frontCrossing(ctx: Ctx, ring: number[], p: Point, q: Point): number | null {
  const { mol } = ctx;
  let best: number | null = null;
  ring.forEach((id, i) => {
    const b = mol.bondBetween(id, ring[(i + 1) % ring.length]);
    if (b?.stereo !== 'bold') return;
    const a = ctx.pos(mol.atom(b.a));
    const c = ctx.pos(mol.atom(b.b));
    const d = { x: q.x - p.x, y: q.y - p.y };
    const e = { x: c.x - a.x, y: c.y - a.y };
    const den = d.x * e.y - d.y * e.x;
    if (Math.abs(den) < 1e-9) return;
    const t = ((a.x - p.x) * e.y - (a.y - p.y) * e.x) / den;
    const u = ((a.x - p.x) * d.y - (a.y - p.y) * d.x) / den;
    if (t > 0 && t < 1 && u >= 0 && u <= 1 && (best === null || t < best)) best = t;
  });
  return best;
}

/** Charge label: formal charges circled (⊕ ⊖), ionic charges plain (+ −). */
function chargeText(mol: Molecule, atom: Atom): string {
  const charge = atom.charge;
  if (!charge) return '';
  const n = Math.abs(charge);
  const sign = chargeKind(mol, atom) === 'formal' ? (charge > 0 ? '⊕' : '⊖') : charge > 0 ? '+' : '−';
  return (n > 1 ? String(n) : '') + sign;
}

/** tspans for label runs: subscripts lowered, superscripts raised, isomer prefixes italic. */
export function segTspans(runs: Run[], fs: number, anchorFill?: string): string {
  let dy = 0;
  return runs
    .map((r) => {
      const shift = (r.kind === 'sub' ? fs * 0.22 : r.kind === 'sup' ? -fs * 0.38 : 0) - dy;
      dy += shift;
      const attrs = [
        shift ? `dy="${fmt(shift)}"` : '',
        r.kind === 'sub' || r.kind === 'sup' ? `font-size="${fmt(subOf(fs))}"` : '',
        r.kind === 'italic' ? 'font-style="italic"' : '',
        r.bold ? 'font-weight="bold"' : '',
        anchorFill && r.anchor ? `fill="${anchorFill}"` : r.fill ? `fill="${r.fill}"` : '',
      ].filter(Boolean);
      return `<tspan${attrs.length ? ' ' + attrs.join(' ') : ''}>${esc(r.text)}</tspan>`;
    })
    .join('');
}

function drawGroupLabel(ctx: Ctx, atom: Atom, g: GroupLabel): void {
  const s = ctx.o.style;
  const fs = s.fontSize;
  const p = ctx.pos(atom);
  const col = color(ctx, atom);
  // Only the attachment atom carries the element colour (like the H of NH2); the rest is black.
  // A label with a colour of its own is coloured as a whole.
  const colorize = (r: Run[]) =>
    atom.color ? r.map((x) => ({ ...x, fill: col })) : colorsWholeLabel(atom) && ctx.o.colors === 'jmol' ? colorRuns(r, ctx.o.colors, !!atom.colorH) : r;
  const placed = placedGroupUnits(ctx.mol, atom, s);
  if (placed) {
    // Turned label: each unit upright, set round the head.
    const head = placed[0];
    ctx.ext?.set(atom.id, {
      x1: p.x + Math.min(...placed.map((u) => u.x1)),
      x2: p.x + Math.max(...placed.map((u) => u.x2)),
      y1: p.y + Math.min(...placed.map((u) => u.y1)) - fs * 0.1,
      y2: p.y + Math.max(...placed.map((u) => u.y2)) + fs * 0.1,
      head: { x1: p.x + head.x1, x2: p.x + head.x2, y1: p.y - fs * 0.5, y2: p.y + fs * 0.5 },
    });
    for (const u of placed) {
      const cy = u.cy;
      ctx.out.push(
        `<text x="${fmt(p.x + u.tx)}" y="${fmt(p.y + cy + capHalf(fs))}" font-size="${fmt(fs)}" font-family="${s.fontFamily}" fill="#000"${u.head ? ` data-abbr="${esc(atom.abbr!)}"` : ''}>${segTspans(colorize(u.runs), fs, u.head && !/^#0+$/.test(col) ? col : undefined)}</text>`,
      );
    }
    return;
  }
  const runs = colorize(g.runs);
  const spans = [segTspans(runs, fs, /^#0+$/.test(col) ? undefined : col)];
  const y1 = p.y - fs * 0.5;
  const y2 = p.y + fs * 0.5;
  ctx.ext?.set(atom.id, { x1: p.x + g.startX, x2: p.x + g.startX + g.width, y1, y2, head: { x1: p.x - g.anchorW / 2, x2: p.x + g.anchorW / 2, y1, y2 } });
  ctx.out.push(
    `<text x="${fmt(p.x + g.startX)}" y="${fmt(p.y + capHalf(fs))}" font-size="${fmt(fs)}" font-family="${s.fontFamily}" fill="#000"${atom.abbr ? ` data-abbr="${esc(atom.abbr)}"` : ''}>${spans.join('')}</text>`,
  );
}

/**
 * Editor-only mark for an atom that breaks the valence rules: a dashed red circle around the
 * label, or around the bare vertex of an unlabelled carbon (smaller, so it does not hide the bonds).
 */
function drawValenceWarning(ctx: Ctx, atom: Atom): void {
  const s = ctx.o.style;
  const p = ctx.pos(atom);
  const e = ctx.ext?.get(atom.id);
  const r = e ? Math.max(s.fontSize * 0.75, (e.x2 - e.x1) / 2 + s.fontSize * 0.15) : s.fontSize * 0.55;
  const cx = e ? (e.x1 + e.x2) / 2 : p.x;
  ctx.out.push(
    `<circle class="valence-warning" cx="${fmt(cx)}" cy="${fmt(p.y)}" r="${fmt(r)}" fill="none" stroke="#d00" stroke-width="${fmt(s.lineWidth)}" stroke-dasharray="1 1"/>`,
  );
}

/**
 * Where the H of a label goes: away from the bonds horizontally (right by default, left when
 * the bonds point right); when bonds leave on both sides, above or below, whichever is freer.
 */
export function hSide(mol: Molecule, atom: Atom): 'left' | 'right' | 'up' | 'down' {
  if (atom.hAngle !== undefined) {
    // A free angle counts as above or below for the rest of the layout (H takes no width beside the symbol).
    return cardinal(atom.hAngle) ?? (Math.sin((atom.hAngle * Math.PI) / 180) >= 0 ? 'down' : 'up');
  }
  const neighbors = mol.neighbors(atom.id);
  if (neighbors.length === 0 && mol.hapticsOf(atom.id).length === 0) {
    return ['O', 'S', 'Se', 'Te', 'F', 'Cl', 'Br', 'I'].includes(atom.el) ? 'left' : 'right';
  }
  const angles = neighbors.map((n) => Math.atan2(n.y - atom.y, n.x - atom.x));
  for (const h of mol.hapticsOf(atom.id)) {
    const c = mol.centroid(h.atoms);
    angles.push(Math.atan2(c.y - atom.y, c.x - atom.x));
  }
  const clearance = (dir: number) => Math.min(...angles.map((a) => Math.abs(Math.atan2(Math.sin(a - dir), Math.cos(a - dir)))));
  const blocked = (dir: number) => clearance(dir) < (50 * Math.PI) / 180;
  const right = blocked(0);
  const left = blocked(Math.PI);
  // The mass number is written upper left of the symbol: an H on the left would collide with it.
  if (atom.isotope && labelHydrogens(mol, atom) > 0 && (right || (neighbors.reduce((acc, n) => acc + (n.x - atom.x), 0) > 0.01))) {
    return clearance(Math.PI / 2) >= clearance(-Math.PI / 2) ? 'down' : 'up';
  }
  if (right && !left) return 'left';
  if (left && !right) return 'right';
  if (right && left && neighbors.length >= 2) return clearance(-Math.PI / 2) >= clearance(Math.PI / 2) ? 'up' : 'down';
  const mx = neighbors.reduce((acc, n) => acc + (n.x - atom.x), 0);
  return mx > 0.01 ? 'left' : 'right';
}

function drawLabel(ctx: Ctx, atom: Atom): void {
  const { mol, o } = ctx;
  const s = o.style;
  const fs = s.fontSize;
  const p = ctx.pos(atom);
  const group = groupLabel(mol, atom, s);
  if (group) return drawGroupLabel(ctx, atom, group);
  const col = color(ctx, atom);
  const h = labelHydrogens(mol, atom);
  const side = hSide(mol, atom);
  const hLeft = side === 'left';
  const base = p.y + capHalf(fs);
  const sub = subOf(fs);
  const elW = textWidth(symOf(atom), fs);
  const font = `font-family="${s.fontFamily}"`;
  const parts: string[] = [];
  // Element symbol, centred on the atom.
  if (/[_^]/.test(atom.el)) {
    // Free text with markup (L_{ax}, R^1): sub- and superscripts, centred on the atom.
    const g = layoutSegs(markupSegs(symOf(atom)), fs);
    parts.push(`<text x="${fmt(p.x - g.width / 2)}" y="${fmt(base)}" font-size="${fmt(fs)}" ${font} fill="${col}">${segTspans(g.runs, fs)}</text>`);
  } else parts.push(`<text x="${fmt(p.x)}" y="${fmt(base)}" text-anchor="middle" font-size="${fmt(fs)}" ${font} fill="${col}">${esc(symOf(atom))}</text>`);
  let right = p.x + elW / 2;
  let left = p.x - elW / 2;
  if (h > 0) {
    // By default only the element symbol carries the element colour; the attached H stays
    // black unless the atom asks for it (colorH).
    const hCol = atom.colorH || atom.color ? col : '#000';
    const hText = `<tspan>H</tspan>${h > 1 ? `<tspan font-size="${fmt(sub)}" dy="${fmt(fs * 0.22)}">${h}</tspan>` : ''}`;
    const hW = textWidth('H', fs) + (h > 1 ? textWidth(String(h), sub) : 0);
    const free = freeHAngle(atom);
    if (free !== null) {
      // Put by hand at any angle round the symbol.
      const q = hydrogenPosition(mol, atom, s)!;
      const k = s.bondLength;
      parts.push(`<text x="${fmt(q.x * k - hW / 2)}" y="${fmt(q.y * k + capHalf(fs))}" font-size="${fmt(fs)}" ${font} fill="${hCol}">${hText}</text>`);
    } else if (side === 'up' || side === 'down') {
      // Bonds on both sides: H above or below the symbol, centred.
      const y = base + (side === 'up' ? -1 : 1) * fs * 0.95;
      parts.push(`<text x="${fmt(p.x - textWidth('H', fs) / 2)}" y="${fmt(y)}" font-size="${fmt(fs)}" ${font} fill="${hCol}">${hText}</text>`);
    } else if (hLeft) {
      // A mass number stays at its symbol, so the H goes in front of it: H¹⁵N.
      const isoW = atom.isotope ? isotopeWidth(atom, fs) : 0;
      parts.push(`<text x="${fmt(left - isoW - hW)}" y="${fmt(base)}" font-size="${fmt(fs)}" ${font} fill="${hCol}">${hText}</text>`);
      left -= hW + isoW;
    } else {
      parts.push(`<text x="${fmt(right)}" y="${fmt(base)}" font-size="${fmt(fs)}" ${font} fill="${hCol}">${hText}</text>`);
      right += hW;
    }
  }
  if (atom.charge && !ctx.chargeOutside?.has(atom.id)) {
    // Upper right of the symbol (after H when H is on the right), or the first free corner.
    const c = chargeSpot(mol, atom, s);
    parts.push(`<text x="${fmt(p.x + c.x)}" y="${fmt(p.y + c.baseline)}" text-anchor="${c.anchor}" font-size="${fmt(sub)}" ${font} fill="${col}">${esc(chargeText(mol, atom))}</text>`);
  }
  if (atom.isotope) {
    const b = isotopeBox(atom, s);
    parts.push(`<text x="${fmt(p.x + b.x2)}" y="${fmt(p.y + b.y2)}" text-anchor="end" font-size="${fmt(sub)}" ${font} fill="${col}">${esc(String(atom.isotope))}</text>`);
  }
  // Extent of the symbol and the H beside it (charges and isotopes stay outside a highlight).
  const freeH = freeHAngle(atom) !== null;
  const vUp = side === 'up' && h > 0 && !freeH ? fs * 0.95 : 0;
  const vDown = side === 'down' && h > 0 && !freeH ? fs * 0.95 : 0;
  const headW = /[_^]/.test(atom.el) ? layoutSegs(markupSegs(symOf(atom)), fs).width : elW;
  ctx.ext?.set(atom.id, {
    x1: left,
    x2: right,
    y1: p.y - fs * 0.5 - vUp,
    y2: p.y + fs * 0.5 + vDown,
    head: { x1: p.x - headW / 2, x2: p.x + headW / 2, y1: p.y - fs * 0.5, y2: p.y + fs * 0.5 },
  });
  ctx.out.push(...parts);
}

/**
 * Lone pairs and unpaired electrons around an atom, placed in the free directions: away from
 * bonds, from the H of the label and from the charge at the upper right.
 */
/**
 * Symmetric directions for n electron items around an atom: the items go into
 * the free gaps between the taken directions, each gap split evenly, so that
 * e.g. the two lone pairs of a carbonyl O sit at 120° to the bond.
 */
export function electronAngles(taken: number[], n: number): number[] {
  if (n === 0) return [];
  const TAU = Math.PI * 2;
  if (!taken.length) return Array.from({ length: n }, (_, i) => -Math.PI / 2 + (i * TAU) / n);
  const norm = (a: number) => ((a % TAU) + TAU) % TAU;
  const t = taken.map(norm).sort((a, b) => a - b);
  const gaps = t.map((a, i) => ({ start: a, size: i + 1 < t.length ? t[i + 1] - a : t[0] + TAU - a, count: 0 }));
  for (let k = 0; k < n; k++) {
    let best = gaps[0];
    for (const g of gaps) {
      const d = g.size / (g.count + 1) - best.size / (best.count + 1);
      // Near ties go to the larger gap, so pairs stay together on the open side.
      const tie = 0.25;
      if (g.size > best.size + 1e-6 ? d > -tie : d > tie) best = g;
    }
    best.count++;
  }
  const out: number[] = [];
  for (const g of gaps) for (let k = 1; k <= g.count; k++) out.push(g.start + (g.size * k) / (g.count + 1));
  return out;
}

/** Whether a curved arrow starts at this atom (its electrons move: the pairs are shown). */
function isCurveSource(mol: Molecule, id: number): boolean {
  for (const c of mol.curves.values()) if ('atom' in c.from && c.from.atom === id) return true;
  return false;
}

/** An unpaired electron or a lone pair drawn at an atom: its centre (pt) and direction from the atom. */
interface ElectronSpot {
  kind: 'pair' | 'single';
  x: number;
  y: number;
  ux: number;
  uy: number;
}

function electronSpots(mol: Molecule, atom: Atom, s: DrawingStyle, mode: 'off' | 'dots' | 'bar', k: number): ElectronSpot[] {
  // Pairs are shown with the view setting, by the atom's own choice, or where a curved arrow
  // starts: electrons that move are drawn, and the arrow leaves from them.
  const showPairs = atom.lonePairs ?? (mode !== 'off' || isCurveSource(mol, atom.id));
  const pairs = showPairs ? lonePairCount(mol, atom) : 0;
  const singles = atom.radical ?? 0;
  if (!pairs && !singles) return [];
  const p = { x: atom.x * k, y: atom.y * k };
  const fs = s.fontSize;
  const labelled = hasLabel(mol, atom);
  // Directions already taken (screen angles, y down).
  const taken: number[] = [];
  for (const n of mol.neighbors(atom.id)) taken.push(Math.atan2(n.y - atom.y, n.x - atom.x));
  for (const h of mol.hapticsOf(atom.id)) {
    const c = mol.centroid(h.atoms);
    taken.push(Math.atan2(c.y - atom.y, c.x - atom.x));
  }
  if (labelled && labelHydrogens(mol, atom) > 0) {
    taken.push(freeHAngle(atom) ?? { right: 0, left: Math.PI, up: -Math.PI / 2, down: Math.PI / 2 }[hSide(mol, atom)]);
  }
  // The charge sits upper right or at a free corner; with no bonds the even layout already leaves that free.
  if (atom.charge && taken.length) taken.push(labelled ? chargeSpot(mol, atom, s).angle : -Math.PI / 4);
  // The isotope sits upper left, the partial charge where it was put (or the freest side).
  if (atom.isotope && labelled) taken.push((-3 * Math.PI) / 4);
  if (atom.partial) taken.push((partialPosition(mol, atom, s).angle * Math.PI) / 180);
  const items: ('pair' | 'single')[] = [...Array(singles).fill('single'), ...Array(pairs).fill('pair')];
  const angles = electronAngles(taken, items.length);
  return items.map((kind, idx) => {
    const ux = Math.cos(angles[idx]);
    const uy = Math.sin(angles[idx]);
    // Outside the symbol box (wider than high), or close to a bare vertex.
    const box = labelled ? { hw: textWidth(symOf(atom), fs) / 2, hh: capHalf(fs) } : { hw: s.lineWidth, hh: s.lineWidth };
    const t = Math.min(Math.abs(ux) > 1e-6 ? box.hw / Math.abs(ux) : Infinity, Math.abs(uy) > 1e-6 ? box.hh / Math.abs(uy) : Infinity);
    const r = t + fs * 0.2;
    return { kind, x: p.x + ux * r, y: p.y + uy * r, ux, uy };
  });
}

/**
 * Lone pairs drawn at an atom (model units), for curved arrows that start at one of them. Empty
 * when the atom shows none.
 */
export function lonePairSpots(mol: Molecule, atom: Atom, style: DrawingStyle, mode: 'off' | 'dots' | 'bar' = 'off'): Point[] {
  cur = style;
  const k = style.bondLength;
  return electronSpots(mol, atom, style, mode, k)
    .filter((e) => e.kind === 'pair')
    .map((e) => ({ x: e.x / k, y: e.y / k }));
}

function drawElectrons(ctx: Ctx, atom: Atom): void {
  const { mol, o } = ctx;
  const s = o.style;
  const mode = o.lonePairs ?? 'off';
  const fs = s.fontSize;
  for (const e of electronSpots(mol, atom, s, mode, s.bondLength)) {
    const c = { x: e.x, y: e.y };
    const [ux, uy] = [e.ux, e.uy];
    const dot = s.lineWidth * 0.95;
    const gap = fs * 0.14;
    if (e.kind === 'single' || mode !== 'bar') {
      const offsets = e.kind === 'single' ? [0] : [-gap, gap];
      for (const k of offsets) ctx.out.push(`<circle cx="${fmt(c.x - uy * k)}" cy="${fmt(c.y + ux * k)}" r="${fmt(dot)}" fill="#000"/>`);
    } else {
      const half = fs * 0.24;
      ctx.out.push(
        `<line x1="${fmt(c.x - uy * half)}" y1="${fmt(c.y + ux * half)}" x2="${fmt(c.x + uy * half)}" y2="${fmt(c.y - ux * half)}" stroke="#000" stroke-width="${fmt(s.lineWidth)}" stroke-linecap="round"/>`,
      );
    }
  }
}

/** Shortest angle between two directions, in degrees (0..180). */
const angleDiff = (a: number, b: number) => Math.abs((((a - b) % 360) + 540) % 360 - 180);

/**
 * The freest direction around an atom (degrees, 0 = right, 90 = down) for an annotation such as
 * a partial charge: as far as possible from bonds, η bonds, the label's H, charge and isotope and
 * the R/S label. Among equally free directions the upper right wins.
 */
export function freestAngle(mol: Molecule, atom: Atom, cip = false): number {
  const busy: number[] = [];
  const deg = (dx: number, dy: number) => (Math.atan2(dy, dx) * 180) / Math.PI;
  for (const n of mol.neighbors(atom.id)) busy.push(deg(n.x - atom.x, n.y - atom.y));
  for (const h of mol.hapticsOf(atom.id)) {
    const c = mol.centroid(h.atoms);
    busy.push(deg(c.x - atom.x, c.y - atom.y));
  }
  const labelled = hasLabel(mol, atom) && !groupLabelText(atom);
  if (labelled && labelHydrogens(mol, atom) > 0) busy.push(freeHAngle(atom) !== null ? atom.hAngle! : { right: 0, left: 180, up: -90, down: 90 }[hSide(mol, atom)]);
  if (atom.charge) busy.push(hasLabel(mol, atom) ? (chargeSpot(mol, atom, cur).angle * 180) / Math.PI : -30);
  if (atom.isotope) busy.push(-150);
  if (cip) {
    // The R/S label points away from the bonds.
    let vx = 0;
    let vy = 0;
    for (const n of mol.neighbors(atom.id)) {
      const l = Math.hypot(n.x - atom.x, n.y - atom.y) || 1;
      vx -= (n.x - atom.x) / l;
      vy -= (n.y - atom.y) / l;
    }
    busy.push(Math.hypot(vx, vy) < 0.3 ? -45 : deg(vx, vy));
  }
  if (!busy.length) return -45;
  let best = -45;
  let bestScore = -Infinity;
  for (let a = -180; a < 180; a += 5) {
    const free = Math.min(...busy.map((b) => angleDiff(a, b)));
    const score = free - 0.01 * angleDiff(a, -45);
    if (score > bestScore + 1e-9) {
      bestScore = score;
      best = a;
    }
  }
  return best;
}

/** Whether the atom is drawn as a group abbreviation (OMe, CO2Me...). */
function groupLabelText(atom: Atom): boolean {
  return !!atom.abbr;
}

/** Where the partial charge (δ+, δ−) of an atom sits, in model units: on a circle of fixed radius around the atom. */
export function partialPosition(mol: Molecule, atom: Atom, style: DrawingStyle, cip = false): Point & { angle: number } {
  const angle = atom.partialAngle ?? freestAngle(mol, atom, cip);
  const r = (hasLabel(mol, atom) ? style.fontSize * 1.0 : style.fontSize * 0.9) / style.bondLength;
  const rad = (angle * Math.PI) / 180;
  return { x: atom.x + Math.cos(rad) * r, y: atom.y + Math.sin(rad) * r, angle };
}

function drawAnnotations(ctx: Ctx): void {
  const { mol, o } = ctx;
  const s = o.style;
  const small = s.fontSize * 0.75;
  const font = `font-family="${s.fontFamily}"`;
  for (const atom of mol.atoms.values()) {
    const p = ctx.pos(atom);
    // Point away from the bonds.
    let vx = 0;
    let vy = 0;
    for (const n of mol.neighbors(atom.id)) {
      const q = ctx.pos(n);
      const l = Math.hypot(q.x - p.x, q.y - p.y) || 1;
      vx -= (q.x - p.x) / l;
      vy -= (q.y - p.y) / l;
    }
    const l = Math.hypot(vx, vy);
    const dir = l < 0.3 ? { x: 0.7, y: -0.7 } : { x: vx / l, y: vy / l };
    const r = s.fontSize * 0.95;
    const cip = o.atomCip?.get(atom.id);
    if (cip) {
      ctx.out.push(
        `<text x="${fmt(p.x + dir.x * r)}" y="${fmt(p.y + dir.y * r + small * 0.35)}" text-anchor="middle" font-size="${fmt(small)}" ${font} fill="#555">(<tspan font-style="italic">${esc(cip)}</tspan>)</text>`,
      );
    }
    if (atom.partial) {
      // On a circle of fixed radius around the atom: where the user dragged it, else the freest spot.
      const k = s.bondLength;
      const q = partialPosition(mol, atom, s, !!cip);
      ctx.out.push(
        `<text x="${fmt(q.x * k)}" y="${fmt(q.y * k + small * 0.35)}" text-anchor="middle" font-size="${fmt(small)}" ${font} fill="${color(ctx, atom)}">${esc(atom.partial)}</text>`,
      );
    }
  }
  for (const bond of mol.bonds.values()) {
    const cip = o.bondCip?.get(bond.id);
    if (!cip) continue;
    const pa = ctx.pos(mol.atom(bond.a));
    const pb = ctx.pos(mol.atom(bond.b));
    const side = doubleBondSide(ctx, bond) || 1;
    const len = Math.hypot(pb.x - pa.x, pb.y - pa.y) || 1;
    const nx = (-(pb.y - pa.y) / len) * -side;
    const ny = ((pb.x - pa.x) / len) * -side;
    const m = { x: (pa.x + pb.x) / 2 + nx * s.fontSize * 0.8, y: (pa.y + pb.y) / 2 + ny * s.fontSize * 0.8 };
    ctx.out.push(
      `<text x="${fmt(m.x)}" y="${fmt(m.y + small * 0.35)}" text-anchor="middle" font-size="${fmt(small)}" ${font} fill="#555">(<tspan font-style="italic">${esc(cip)}</tspan>)</text>`,
    );
  }
}

/**
 * The two corners of a bold bond at atom `at` (end point p, other atom `to`): [left, right] of
 * the direction into the bond, mitred with the adjacent bond; plain square end without one.
 */
function boldEnd(ctx: Ctx, at: Atom, to: Atom, p: Point, bondId: number | null, w: number, shrink = 0): [Point, Point, Point | null] {
  const p0 = ctx.pos(at);
  const q0 = ctx.pos(to);
  const l = Math.hypot(q0.x - p0.x, q0.y - p0.y) || 1;
  const u = { x: (q0.x - p0.x) / l, y: (q0.y - p0.y) / l };
  const n = { x: -u.y, y: u.x };
  const cross = (v: Point, d: Point) => v.x * d.y - v.y * d.x;
  // Neighbour directions with the half width of their line (bold neighbours are as wide as this band).
  const dirs: (Point & { half: number; wide: boolean; far: Point | null })[] = [];
  if (bondId !== null) {
    for (const nb of ctx.mol.bondsOf(at.id)) {
      if (nb.id === bondId) continue;
      const o = ctx.pos(ctx.mol.atom(nb.a === at.id ? nb.b : nb.a));
      const ld = Math.hypot(o.x - p0.x, o.y - p0.y) || 1;
      const d = { x: (o.x - p0.x) / ld, y: (o.y - p0.y) / ld };
      // A side edge of a perspective ring is a wedge, as wide as the band where they meet.
      const wide = boldBand(ctx, nb) || perspectiveSide(ctx, nb);
      const half = wide ? w : ctx.o.style.lineWidth / 2 - shrink;
      if (Math.abs(cross(u, d)) > 0.05) dirs.push({ ...d, half, wide, far: perspectiveSide(ctx, nb) ? o : null });
    }
  }
  // Another bold band at this atom: the two bands form the corner between themselves (one inner,
  // one outer corner), and the plain lines there only abut, they do not shape the band's end
  // (Leon 2026-12-11: two bold bonds of a three-membered ring at a branched atom).
  const bands = dirs.filter((d) => d.wide && !d.far);
  if (bands.length && bands.length < dirs.length) dirs.splice(0, dirs.length, ...bands);
  // Most acute neighbour on a side (largest u·d).
  type Dir = Point & { half: number; wide: boolean; far: Point | null };
  const closest = (list: Dir[]) => list.reduce<Dir | null>((best, d) => (!best || d.x * u.x + d.y * u.y > best.x * u.x + best.y * u.y ? d : best), null);
  // Mitre joint with the neighbouring line (half width h): the band's edge on a side meets the
  // facing edge of the neighbour on that side, or the far edge of the neighbour on the other
  // side, so the joint shows one inner and one outer corner like two normal bonds.
  // The outer corner can lie beyond where the neighbouring line ends; the outline then runs
  // along that line's outer edge from the atom to the corner (extra point).
  let extraPoint: Point | null = null;
  let ownSides = 0;
  const corner = (side: 1 | -1): Point => {
    const own = closest(dirs.filter((x) => Math.sign(cross(u, x)) === Math.sign(cross(u, n)) * side));
    const d = own ?? closest(dirs);
    if (own) ownSides++;
    let t = 0;
    if (d) {
      const h = d.half;
      const m = { x: -d.y, y: d.x };
      const facing = Math.sign(m.x * u.x + m.y * u.y) || 1;
      const tau = own ? facing : -facing;
      // Mitre limit on the outer corner: at an acute joint (a perspective ring seen from a
      // vertex) the mitre would stick out as a spike, so it is bevelled instead.
      // Against a wide neighbour (another band, a perspective wedge) the corner stays a mitre,
      // so it shows the same small rounding (or sharp corner) as every other joint.
      const wideNb = d.wide;
      const lim = (wideNb ? 6 : 4) * w;
      if (d.far) {
        // A perspective wedge narrows away from the joint: its edge runs from half the band's
        // width at the atom to half a line width at its far end.
        const hf = ctx.o.style.lineWidth / 2 - shrink;
        const e0 = { x: p.x + tau * m.x * h, y: p.y + tau * m.y * h };
        const fp = d.far;
        const E = { x: fp.x + tau * m.x * hf - e0.x, y: fp.y + tau * m.y * hf - e0.y };
        const b0 = { x: p.x + side * n.x * w, y: p.y + side * n.y * w };
        const den = cross(u, E);
        t = Math.abs(den) < 1e-9 ? 0 : cross({ x: e0.x - b0.x, y: e0.y - b0.y }, E) / den;
        t = Math.max(-lim, Math.min(lim, t));
      } else t = Math.max(-lim, Math.min(lim, (-tau * h - side * w * cross(n, d)) / cross(u, d)));
      if (!own && wideNb && !d.far && d.x * u.x + d.y * u.y > 0.2) {
        // Outer corner between two bands at an acute angle (a three-membered ring): a full
        // mitre would stick out as a spike, so both bands end in one common bevel from this
        // band's outer edge to the other band's outer edge at the atom.
        t = 0;
        const mo = { x: -d.y, y: d.x };
        const sg = mo.x * u.x + mo.y * u.y > 0 ? -1 : 1;
        extraPoint = { x: p.x + sg * mo.x * h, y: p.y + sg * mo.y * h };
      } else if (!own && !wideNb && d.x * u.x + d.y * u.y > 0.1) {
        const sg = Math.sign((m.x * n.x + m.y * n.y) * side) || 1;
        extraPoint = { x: p.x + sg * m.x * h, y: p.y + sg * m.y * h };
        t = 0;
      } else if (!own && t > 0) extraPoint = { x: p.x + tau * m.x * h, y: p.y + tau * m.y * h };
    }
    return { x: p.x + side * n.x * w + t * u.x, y: p.y + side * n.y * w + t * u.y };
  };
  const left = corner(1);
  const right = corner(-1);
  // Neighbours on both sides: the end reaches back to the atom centre, so the space between the
  // neighbouring lines is filled instead of leaving a white gap at the atom.
  if (ownSides === 2) extraPoint = { x: p.x, y: p.y };
  return [left, right, extraPoint];
}

/** How η-bound rings are drawn (see RenderOptions.hapticStyle). */
const hapticMode = (o: RenderOptions) => o.hapticStyle ?? (o.aromaticCircles === false ? 'ionic' : 'circle');

/** Renders the molecule body (no <svg> wrapper) in pt coordinates: model (x, y) -> (x, y) * bondLength. */
export function renderBody(mol: Molecule, o: RenderOptions): string {
  return mol.indexed(() => renderIndexed(mol, o));
}

function renderIndexed(mol: Molecule, o: RenderOptions): string {
  cur = o.style;
  // Groups switched to their other form (N⊕–O⊖ as N=O...) are drawn from a converted copy;
  // valence is still judged on the real structure.
  const drawn = drawnMolecule(mol);
  if (drawn) return renderBody(drawn, { ...o, valenceOf: o.valenceOf ?? mol });
  if (hapticMode(o) === 'ionic') {
    const ionic = chargeSeparated(mol);
    if (ionic) {
      const k = o.style.bondLength;
      const fs = o.style.fontSize;
      const minus = ionic.centres.map(
        (c) => `<text x="${fmt(c.x * k)}" y="${fmt(c.y * k + capHalf(fs))}" font-size="${fmt(fs)}" font-family="${o.style.fontFamily}" text-anchor="middle" fill="#000">−</text>`,
      );
      return [renderBody(ionic.mol, { ...o, hapticStyle: 'dashed' }), ...minus].join('\n');
    }
  }
  const k = o.style.bondLength;
  const boxes = new Map<number, LabelBox | null>();
  for (const a of mol.atoms.values()) boxes.set(a.id, labelBox(mol, a, o.style));
  const rings = mol.rings();
  const ctx: Ctx = { mol, o, pos: (a) => ({ x: a.x * k, y: a.y * k }), boxes, out: [], rings, aroBonds: new Set() };
  // A ring too distorted for an ellipse keeps its drawn (Kekulé) double bonds instead.
  // A ring can override the global option from its context menu.
  const aro = aromaticRings(mol, rings).filter(
    (ring) =>
      (ringCircleOverride(mol, ring) ?? o.aromaticCircles !== false) && ringEllipse(ring.map((id) => ctx.pos(mol.atom(id)))) !== null,
  );
  for (const ring of aro) ring.forEach((id, i) => ctx.aroBonds.add(mol.bondBetween(id, ring[(i + 1) % ring.length])!.id));
  // Complex ions: ionic charges inside square brackets are written once, at the bracket.
  ctx.chargeOutside = new Set();
  for (const br of mol.brackets.values()) for (const id of bracketChargeAtoms(mol, br)) ctx.chargeOutside.add(id);
  // Labels are laid out first so that highlights (drawn first, under everything) know their size.
  ctx.ext = new Map();
  for (const a of mol.atoms.values()) if (boxes.get(a.id)) drawLabel(ctx, a);
  const labels = ctx.out.splice(0);
  // Shapes of the figure (frames, highlights, lines) under everything else, and whatever was
  // sent to the back; texts, arrows and curved arrows (and shapes brought to the front) on top.
  const layers = stackedLayers(mol, (kind, x) =>
    kind === 'shape' ? shapeSvg(x as Shape, o.style) : kind === 'text' ? textBoxSvg(x as TextBox, o.style) : kind === 'arrow' ? arrowSvg(x as Arrow, o.style) : curveSvg(mol, x as CurvedArrow, o.style),
  );
  ctx.out.push(...layers.under);
  // Ring fills at the very bottom, under highlights and bonds. A fill whose ring was broken
  // (a bond removed) is not drawn.
  for (const f of mol.ringFills.values()) {
    const closed = f.atoms.every((id, i) => mol.atoms.has(id) && mol.bondBetween(id, f.atoms[(i + 1) % f.atoms.length]));
    if (!closed) continue;
    // A smaller fill shrinks towards the ring's centre (atoms drawn as they are).
    const sc = f.scale ?? 1;
    const raw = f.atoms.map((id) => ctx.pos(mol.atom(id)));
    const cx = raw.reduce((t, q) => t + q.x, 0) / raw.length;
    const cy = raw.reduce((t, q) => t + q.y, 0) / raw.length;
    const pts = raw.map((q) => ({ x: cx + (q.x - cx) * sc, y: cy + (q.y - cy) * sc }));
    ctx.out.push(`<path class="ring-fill" d="M${pts.map((q) => `${fmt(q.x)} ${fmt(q.y)}`).join(' L')} Z" fill="${f.color}" stroke="none"/>`);
  }
  // Bond highlights first, under the atom highlights: broad bands with round ends, so the
  // highlights of neighbouring bonds join into one stroke.
  for (const b of mol.bonds.values()) {
    if (b.highlight) ctx.out.push(bondHighlightSvg(ctx.pos(mol.atom(b.a)), ctx.pos(mol.atom(b.b)), b.highlight, o.style.bondHighlight));
  }
  for (const a of mol.atoms.values()) {
    const e = a.highlight && ctx.ext.get(a.id);
    if (e) ctx.out.push(highlightSvg(a.highlightPart === 'head' ? e.head : e, a.highlight!, o.style.fontSize, o.style.atomHighlight));
  }
  for (const h of mol.haptics.values()) drawHaptic(ctx, h);
  const gaps = crossingGaps(ctx);
  // Area of the masks that cut crossing bonds: all atoms with a margin (worked out once).
  let maskBox: { x0: number; y0: number; w: number; h: number } | undefined;
  for (const b of mol.bonds.values()) {
    const cut = gaps.get(b.id);
    const start = ctx.out.length;
    drawBond(ctx, ctx.aroBonds.has(b.id) ? { ...b, order: 1, position: undefined } : b);
    if (cut) {
      // The lower of two crossing bonds is drawn through a mask with a gap along the upper one.
      const id = `csz-gap-${++gapCounter}`;
      maskBox ??= atomBox(mol, k);
      const { x0, y0, w, h } = maskBox;
      const holes = cut.map((c) => `<line x1="${fmt(c.p.x)}" y1="${fmt(c.p.y)}" x2="${fmt(c.q.x)}" y2="${fmt(c.q.y)}" stroke="#000" stroke-width="${fmt(c.width)}" stroke-linecap="butt"/>`);
      const body = ctx.out.splice(start);
      ctx.out.push(
        `<mask id="${id}" maskUnits="userSpaceOnUse" x="${fmt(x0)}" y="${fmt(y0)}" width="${fmt(w)}" height="${fmt(h)}"><rect x="${fmt(x0)}" y="${fmt(y0)}" width="${fmt(w)}" height="${fmt(h)}" fill="#fff"/>${holes.join('')}</mask>`,
        `<g mask="url(#${id})">${body.join('')}</g>`,
      );
    }
  }
  if ((o.style.lineCap ?? 'round') === 'butt') drawMitreJoins(ctx);
  for (const ring of aro) drawRingCircle(ctx, ring);
  ctx.out.push(...labels);
  for (const a of mol.atoms.values()) drawElectrons(ctx, a);
  if (o.editor) {
    const vm = o.valenceOf ?? mol;
    for (const a of mol.atoms.values()) {
      const real = vm.atoms.get(a.id);
      if (real && isOverValent(vm, real)) drawValenceWarning(ctx, a);
    }
  }
  drawAnnotations(ctx);
  for (const br of mol.brackets.values()) drawBracket(ctx, br);
  ctx.out.push(...layers.over);
  // Signs the fonts lack (⊕ ⊖, arrows) are drawn as outlines, the same as in an exported SVG.
  return outlineText(ctx.out.join('\n'), HAS_DRAWN_SIGN);
}

/** All atoms (pt) with a margin of two bond lengths: the area of a crossing mask. */
function atomBox(mol: Molecule, k: number): { x0: number; y0: number; w: number; h: number } {
  let [xMin, yMin, xMax, yMax] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const a of mol.atoms.values()) {
    const [x, y] = [a.x * k, a.y * k];
    if (x < xMin) xMin = x;
    if (x > xMax) xMax = x;
    if (y < yMin) yMin = y;
    if (y > yMax) yMax = y;
  }
  const pad = k * 2;
  const [x0, y0] = [xMin - pad, yMin - pad];
  return { x0, y0, w: xMax - x0 + pad, h: yMax - y0 + pad };
}

/** Highlighter band of the given width along a bond (from atom to atom, round ends). */
export function bondHighlightSvg(p: Point, q: Point, color: string, width: number): string {
  const stroke = /^#[0-9a-fA-F]{6}$/.test(color) ? color : '#fff176';
  return `<line x1="${fmt(p.x)}" y1="${fmt(p.y)}" x2="${fmt(q.x)}" y2="${fmt(q.y)}" stroke="${stroke}" stroke-width="${fmt(width)}" stroke-linecap="round"/>`;
}

/**
 * Highlighter behind a label, under the bonds: a circle around a short label (one symbol),
 * a box with clearly rounded corners around a wider one.
 */
export function highlightSvg(e: { x1: number; y1: number; x2: number; y2: number }, color: string, fs: number, padding = fs * 0.18): string {
  const fill = /^#[0-9a-fA-F]{6}$/.test(color) ? color : '#fff176';
  const pad = padding;
  const w = e.x2 - e.x1 + 2 * pad;
  const h = e.y2 - e.y1 + 2 * pad;
  if (w <= h * 1.25) {
    const cx = (e.x1 + e.x2) / 2;
    const cy = (e.y1 + e.y2) / 2;
    return `<circle cx="${fmt(cx)}" cy="${fmt(cy)}" r="${fmt(Math.max(w, h) / 2)}" fill="${fill}"/>`;
  }
  const r = Math.min(h / 2, fs * 0.45);
  return `<rect x="${fmt(e.x1 - pad)}" y="${fmt(e.y1 - pad)}" width="${fmt(w)}" height="${fmt(h)}" rx="${fmt(r)}" fill="${fill}"/>`;
}

/**
 * A pair of brackets: square (ions, complexes), round (repeating units) or curly, hooks pointing
 * inwards; superscript text (charge) at the top right, subscript text (n) at the bottom right.
 */
export function bracketSvg(b: Bracket, style: DrawingStyle, color = '#000', mol?: Molecule): string {
  const k = style.bondLength;
  const [x1, y1, x2, y2] = [b.x1 * k, b.y1 * k, b.x2 * k, b.y2 * k];
  const h = Math.min((y2 - y1) * 0.12, k * 0.22, (x2 - x1) / 4);
  const lw = style.lineWidth;
  const attrs = `fill="none" stroke="${color}" stroke-width="${fmt(lw)}" stroke-linecap="round" stroke-linejoin="round"`;
  const ym = (y1 + y2) / 2;
  const q = Math.min(h, (y2 - y1) / 4);
  const side = (x: number, dir: number) =>
    b.kind === 'curly'
      ? `M${fmt(x + dir * h)} ${fmt(y1)} Q${fmt(x)} ${fmt(y1)} ${fmt(x)} ${fmt(y1 + q)} L${fmt(x)} ${fmt(ym - q)} Q${fmt(x)} ${fmt(ym)} ${fmt(x - dir * h)} ${fmt(ym)} Q${fmt(x)} ${fmt(ym)} ${fmt(x)} ${fmt(ym + q)} L${fmt(x)} ${fmt(y2 - q)} Q${fmt(x)} ${fmt(y2)} ${fmt(x + dir * h)} ${fmt(y2)}`
      : b.kind === 'round'
      ? `M${fmt(x + dir * h)} ${fmt(y1)} C${fmt(x - dir * h * 0.25)} ${fmt(y1 + (y2 - y1) * 0.22)} ${fmt(x - dir * h * 0.25)} ${fmt(y2 - (y2 - y1) * 0.22)} ${fmt(x + dir * h)} ${fmt(y2)}`
      : `M${fmt(x + dir * h)} ${fmt(y1)} L${fmt(x)} ${fmt(y1)} L${fmt(x)} ${fmt(y2)} L${fmt(x + dir * h)} ${fmt(y2)}`;
  const out = [`<path d="${side(x1, 1)} ${side(x2, -1)}" ${attrs}/>`];
  const small = style.fontSize * 0.8;
  const font = `font-family="${style.fontFamily}"`;
  const text = (t: string, y: number) => {
    const g = layoutSegs(textSegs(t), small);
    return `<text x="${fmt(x2 + lw * 2)}" y="${fmt(y)}" font-size="${fmt(small)}" ${font} fill="${color}">${segTspans(g.runs, small)}</text>`;
  };
  const sup = bracketSup(b, mol);
  if (sup) out.push(text(sup, y1 + small * 0.55));
  if (b.sub) out.push(text(b.sub, y2 + small * 0.45));
  return out.join('');
}

/** Line height of text boxes, as a multiple of the font size. */
const TEXT_LINE = 1.25;

/** Width of a compound number (bold) in pt. */
function numberWidth(t: TextBox, style: DrawingStyle): number {
  return Math.max(style.fontSize * 0.3, measureText(style.fontFamily, t.text, style.fontSize, false, true));
}

/** Extent of a text box in pt (top left corner, width, height). */
export function textBoxExtent(t: TextBox, style: DrawingStyle): { x1: number; y1: number; x2: number; y2: number } {
  const fs = style.fontSize;
  if (t.kind === 'number') {
    const w = numberWidth(t, style);
    const cx = t.x * style.bondLength;
    const y1 = t.y * style.bondLength;
    return { x1: cx - w / 2, y1, x2: cx + w / 2, y2: y1 + fs * TEXT_LINE };
  }
  const lines = t.text.split('\n');
  const w = Math.max(fs * 0.3, ...lines.map((l) => layoutSegs(textSegs(l), fs).width));
  const x1 = t.x * style.bondLength;
  const y1 = t.y * style.bondLength;
  return { x1, y1, x2: x1 + w, y2: y1 + lines.length * fs * TEXT_LINE };
}

/** A free text box: one <text> per line, label markup for sub- and superscripts. A compound number: bold, centred. */
export function textBoxSvg(t: TextBox, style: DrawingStyle, color = '#000'): string {
  const fs = style.fontSize;
  const x = t.x * style.bondLength;
  const y = t.y * style.bondLength;
  if (t.kind === 'number')
    return `<text class="compound-number" x="${fmt(x)}" y="${fmt(y + fs * 0.95)}" font-size="${fmt(fs)}" font-family="${style.fontFamily}" font-weight="bold" text-anchor="middle" fill="${color}">${esc(t.text)}</text>`;
  return t.text
    .split('\n')
    .map((line, i) => {
      if (!line) return '';
      const g = layoutSegs(textSegs(line), fs);
      return `<text x="${fmt(x)}" y="${fmt(y + fs * (i * TEXT_LINE + 0.95))}" font-size="${fmt(fs)}" font-family="${style.fontFamily}" fill="${color}" xml:space="preserve">${segTspans(g.runs, fs)}</text>`;
    })
    .join('');
}

function drawBracket(ctx: Ctx, b: Bracket): void {
  ctx.out.push(bracketSvg(b, ctx.o.style, '#000', ctx.mol));
}

/**
 * Extent of each atom's drawn label (symbol, H, counts) in model units, for fitting brackets
 * around labelled atoms. Atoms without a label are left out.
 */
export function labelExtents(mol: Molecule, style: DrawingStyle): Map<number, { x1: number; y1: number; x2: number; y2: number }> {
  cur = style;
  const k = style.bondLength;
  const boxes = new Map<number, LabelBox | null>();
  for (const a of mol.atoms.values()) boxes.set(a.id, labelBox(mol, a, style));
  const ctx: Ctx = { mol, o: { style, colors: 'mono', dativeArrows: true }, pos: (a) => ({ x: a.x * k, y: a.y * k }), boxes, out: [], rings: [], aroBonds: new Set(), ext: new Map() };
  for (const a of mol.atoms.values()) if (boxes.get(a.id)) drawLabel(ctx, a);
  const out = new Map<number, { x1: number; y1: number; x2: number; y2: number }>();
  for (const [id, e] of ctx.ext!) out.set(id, { x1: e.x1 / k, y1: e.y1 / k, x2: e.x2 / k, y2: e.y2 / k });
  return out;
}

/**
 * Extent (model units) of one atom's drawn label, with its H, count and charge, or null for an
 * unlabelled vertex. Curved arrows stop at a fixed margin around it, like bonds.
 */
export function labelExtentOf(mol: Molecule, atom: Atom, style: DrawingStyle): { x1: number; y1: number; x2: number; y2: number } | null {
  cur = style;
  const box = labelBox(mol, atom, style);
  if (!box) return null;
  const k = style.bondLength;
  const ctx: Ctx = { mol, o: { style, colors: 'mono', dativeArrows: true }, pos: (a) => ({ x: a.x * k, y: a.y * k }), boxes: new Map([[atom.id, box]]), out: [], rings: [], aroBonds: new Set(), ext: new Map() };
  drawLabel(ctx, atom);
  const e = ctx.ext!.get(atom.id);
  if (!e) return null;
  const r = { x1: e.x1, y1: e.y1, x2: e.x2, y2: e.y2 };
  // The charge written beside the symbol counts too.
  if (atom.charge && !chargeAtBracket(mol, atom)) {
    const c = chargeSpot(mol, atom, style).box;
    r.x1 = Math.min(r.x1, atom.x * k + c.x1);
    r.y1 = Math.min(r.y1, atom.y * k + c.y1);
    r.x2 = Math.max(r.x2, atom.x * k + c.x2);
    r.y2 = Math.max(r.y2, atom.y * k + c.y2);
  }
  return { x1: r.x1 / k, y1: r.y1 / k, x2: r.x2 / k, y2: r.y2 / k };
}

/** Charge text such as "3+", "2−", "+" (IUPAC: number before the sign, no circle for ions). */
export function ionChargeText(charge: number): string {
  if (!charge) return '';
  return (Math.abs(charge) > 1 ? String(Math.abs(charge)) : '') + (charge > 0 ? '+' : '−');
}

/**
 * Net ionic charge of the atoms inside a square bracket (formal charges, drawn circled, stay
 * on their atoms): [Co(NH3)6]3+ rather than Co3+ inside the bracket. 0 for other brackets.
 */
export function bracketIonCharge(mol: Molecule, b: Bracket): number {
  if (b.kind !== 'square') return 0;
  let q = 0;
  for (const id of mol.atomsInBracket(b)) {
    const a = mol.atom(id);
    if (a.charge && chargeKind(mol, a) === 'ionic') q += a.charge;
  }
  return q;
}

/**
 * Atoms whose charge the bracket shows: the ionic charges inside, when the bracket's
 * superscript is automatic (empty) or the same charge typed by hand.
 */
export function bracketChargeAtoms(mol: Molecule, b: Bracket): number[] {
  const q = bracketIonCharge(mol, b);
  if (!q) return [];
  if (b.sup && b.sup.replace(/-/g, '−').replace(/[\^{}]/g, '') !== ionChargeText(q)) return [];
  return mol.atomsInBracket(b).filter((id) => {
    const a = mol.atom(id);
    return a.charge && chargeKind(mol, a) === 'ionic';
  });
}

/** What the bracket writes at its top right: the typed superscript, or the complex's charge. */
export function bracketSup(b: Bracket, mol?: Molecule): string | undefined {
  if (b.sup) return b.sup;
  return mol ? ionChargeText(bracketIonCharge(mol, b)) || undefined : undefined;
}

/**
 * Charge-separated view of η5-cyclopentadienyl complexes: each Cp ring (five C, single bonds
 * only) becomes a cyclopentadienide with two localised double bonds, its metal gets +1 per
 * ring. Returns null when there is no such ring. The ring centres carry the "−".
 */
export function chargeSeparated(mol: Molecule): { mol: Molecule; centres: Point[] } | null {
  const rings = mol.rings();
  const cp: { metal: number; id: number; ring: number[] }[] = [];
  for (const h of mol.haptics.values()) {
    if (h.atoms.length !== 5 || !h.atoms.every((id) => mol.atom(id).el === 'C' && !mol.atom(id).charge)) continue;
    const ring = rings.find((r) => r.length === 5 && r.every((x) => h.atoms.includes(x)));
    if (ring && ring.every((id, i) => mol.bondBetween(id, ring[(i + 1) % 5])?.order === 1)) cp.push({ metal: h.metal, id: h.id, ring });
  }
  if (!cp.length) return null;
  const out = mol.clone();
  const centres: Point[] = [];
  for (const { metal, id, ring } of cp) {
    centres.push(mol.centroid(ring));
    // The ring atom farthest from the metal keeps single bonds; the two double bonds sit
    // on the metal side, symmetric.
    const m = mol.atom(metal);
    const far = ring.reduce((a, b) => (dist(mol.atom(b), m) > dist(mol.atom(a), m) ? b : a));
    const i = ring.indexOf(far);
    const r = [...ring.slice(i + 1), ...ring.slice(0, i + 1)];
    out.haptics.delete(id);
    out.bondBetween(r[0], r[1])!.order = 2;
    out.bondBetween(r[2], r[3])!.order = 2;
    out.atom(metal).charge = (out.atom(metal).charge ?? 0) + 1;
  }
  return { mol: out, centres };
}

function dist(a: { x: number; y: number }, b: { x: number; y: number }): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/** Bounding box of the drawing in pt. */
export function bounds(mol: Molecule, style: DrawingStyle): { x: number; y: number; w: number; h: number } {
  mol = drawnMolecule(mol) ?? mol;
  cur = style;
  if (mol.atoms.size === 0 && mol.brackets.size === 0 && mol.texts.size === 0 && mol.arrows.size === 0 && mol.shapes.size === 0) return { x: 0, y: 0, w: 0, h: 0 };
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const b of mol.brackets.values()) {
    const k = style.bondLength;
    const textW = Math.max(bracketSup(b, mol)?.length ?? 0, b.sub?.length ?? 0) * style.fontSize * 0.6;
    minX = Math.min(minX, b.x1 * k - style.lineWidth * 2);
    maxX = Math.max(maxX, b.x2 * k + textW + style.lineWidth * 3);
    minY = Math.min(minY, b.y1 * k - style.fontSize * 0.5);
    maxY = Math.max(maxY, b.y2 * k + style.fontSize * 0.6);
  }
  for (const c of mol.curves.values()) {
    const e = curveExtent(mol, c);
    if (!e) continue;
    const k = style.bondLength;
    const r = style.lineWidth * 4;
    minX = Math.min(minX, e.x1 * k - r);
    maxX = Math.max(maxX, e.x2 * k + r);
    minY = Math.min(minY, e.y1 * k - r);
    maxY = Math.max(maxY, e.y2 * k + r);
  }
  const extents = [
    ...[...mol.texts.values()].map((t) => textBoxExtent(t, style)),
    ...[...mol.arrows.values()].map((a) => arrowExtent(a, style)),
    ...[...mol.shapes.values()].map((sh) => shapeExtent(sh, style)),
  ];
  for (const e of extents) {
    minX = Math.min(minX, e.x1);
    maxX = Math.max(maxX, e.x2);
    minY = Math.min(minY, e.y1);
    maxY = Math.max(maxY, e.y2);
  }
  for (const a of mol.atoms.values()) {
    const x = a.x * style.bondLength;
    const y = a.y * style.bondLength;
    const banded = mol.bondsOf(a.id).some((b) => b.highlight);
    const pad = hasLabel(mol, a) ? style.fontSize * 1.6 : banded ? (style.bondHighlight ?? style.bondLength * 0.286) / 2 : style.lineWidth * 2;
    const g = groupLabel(mol, a, style);
    const placed = g ? placedGroupUnits(mol, a, style) : null;
    if (placed) {
      for (const u of placed) {
        minX = Math.min(minX, x + u.x1 - pad / 2);
        maxX = Math.max(maxX, x + u.x2 + pad / 2);
        minY = Math.min(minY, y + u.y1 - pad / 2);
        maxY = Math.max(maxY, y + u.y2 + pad / 2);
      }
      continue;
    }
    minX = Math.min(minX, x - pad + (g ? Math.min(0, g.startX) : 0));
    maxX = Math.max(maxX, x + pad + (g ? Math.max(0, g.startX + g.width) : 0));
    minY = Math.min(minY, y - pad);
    maxY = Math.max(maxY, y + pad);
  }
  return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
}

/** Stand-alone SVG document, sized in pt, ready for export. */
export function renderSvgDocument(mol: Molecule, o: RenderOptions, metadata?: string, scale = o.scale ?? 1): string {
  const pad = o.padding ?? 4;
  const b = bounds(mol, o.style);
  // Export scale: the document size in pt (the drawing inside keeps its proportions).
  const k = scale > 0 ? scale : 1;
  const vb = `${fmt(b.x - pad)} ${fmt(b.y - pad)} ${fmt(b.w + 2 * pad)} ${fmt(b.h + 2 * pad)}`;
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${fmt((b.w + 2 * pad) * k)}pt" height="${fmt((b.h + 2 * pad) * k)}pt" viewBox="${vb}">`,
    metadata ?? '',
    renderBody(mol, { ...o, editor: false }),
    '</svg>',
    '',
  ].join('\n');
}

/** Effective placement of a double bond's second line (1, 0 or -1, see Bond.position). */
export function doubleBondPlacement(mol: Molecule, bond: Bond): number {
  const ctx: Ctx = { mol, o: {} as RenderOptions, pos: (a) => ({ x: a.x, y: a.y }), boxes: new Map(), out: [], rings: mol.rings(), aroBonds: new Set() };
  return doubleBondSide(ctx, bond);
}
