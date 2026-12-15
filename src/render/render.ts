import { drawnMolecule } from '../model/charge-form';
import { isOverValent } from '../model/chemistry';
import type { Arrow, Atom, Bond, BondColoring, CurvedArrow, Molecule, Shape, TextBox } from '../model/molecule';
import { stackedLayers } from '../model/stacking';
import { arrowExtent, arrowSvg } from './arrows';
import { curveExtent, curveSvg } from './curves';
import { shapeExtent, shapeSvg } from './shapes';
import { HAS_DRAWN_SIGN, outlineText } from './outline';
import type { DrawingStyle } from './style';
import { type LabelBox, hasLabel, labelBox, chargeAtBracket, chargeSpot, capHalf } from './labels';
import { setCur, fmt, hapticMode, type Ctx } from './state';
import { placedGroupUnits, groupLabel } from './group-labels';
import { doubleBondSide, drawMitreJoins, drawBond, drawHaptic } from './bonds';
import { aromaticRings, ringCircleOverride, ringEllipse, drawRingCircle } from './rings';
import { crossingGaps } from './crossings';
import { drawValenceWarning, drawLabel, drawElectrons, drawAnnotations } from './atoms';
import { bondHighlightSvg, highlightSvg, textBoxExtent, textBoxSvg, drawBracket, bracketChargeAtoms, bracketSup, chargeSeparated } from './objects';

// The renderer is split into modules; this one keeps the public API in one place.
export { colorsWholeLabel, labelHydrogens, cumulatedCarbon, hasLabel, labelBox, PART_ANGLE, labelPartPositions, hullsGap, hydrogenPosition, chargeSpot } from './labels';
export type { LabelBox, LabelPart } from './labels';
export { setLabelColorDefault } from './state';
export { placedGroupUnits, groupLabel, layoutSegs } from './group-labels';
export type { GroupLabel, PlacedUnit } from './group-labels';
export { aromaticRings, ringCircleOverride, ringEllipse } from './rings';
export { wavyHalfWave, innerLineGap } from './bonds';
export { segTspans, hSide, electronAngles, lonePairSpots, freestAngle, partialPosition } from './atoms';
export { bondHighlightSvg, highlightSvg, bracketSvg, textBoxExtent, textBoxSvg, ionChargeText, bracketIonCharge, bracketChargeAtoms, bracketSup, chargeSeparated } from './objects';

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

let gapCounter = 0;


/** Renders the molecule body (no <svg> wrapper) in pt coordinates: model (x, y) -> (x, y) * bondLength. */
export function renderBody(mol: Molecule, o: RenderOptions): string {
  return mol.indexed(() => renderIndexed(mol, o));
}

function renderIndexed(mol: Molecule, o: RenderOptions): string {
  setCur(o.style);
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

/**
 * Extent of each atom's drawn label (symbol, H, counts) in model units, for fitting brackets
 * around labelled atoms. Atoms without a label are left out.
 */
export function labelExtents(mol: Molecule, style: DrawingStyle): Map<number, { x1: number; y1: number; x2: number; y2: number }> {
  setCur(style);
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
  setCur(style);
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

/** Bounding box of the drawing in pt. */
export function bounds(mol: Molecule, style: DrawingStyle): { x: number; y: number; w: number; h: number } {
  mol = drawnMolecule(mol) ?? mol;
  setCur(style);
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
