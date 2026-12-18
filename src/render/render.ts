import { drawnMolecule } from '../model/charge-form';
import { isOverValent } from '../model/chemistry';
import type { Arrow, Atom, Bond, BondColoring, CurvedArrow, Haptic, Molecule, Shape, TextBox } from '../model/molecule';
import { customElementColors } from '../model/elements';
import { stackedLayers } from '../model/stacking';
import { arrowExtent, arrowSvg } from './arrows';
import { curveExtent, curveSvg } from './curves';
import { shapeExtent, shapeSvg } from './shapes';
import { HAS_DRAWN_SIGN, outlineText } from './outline';
import type { DrawingStyle } from './style';
import { type LabelBox, hasLabel, labelBox, chargeAtBracket, chargeSpot, capHalf } from './labels';
import { setCur, fmt, hapticMode, labelColorDefault, type Ctx, type Extent } from './state';
import { placedGroupUnits, groupLabel } from './group-labels';
import { doubleBondSide, drawMitreJoins, drawBond, drawHaptic } from './bonds';
import { aromaticRings, ringCircleOverride, ringEllipse, drawRingCircle } from './rings';
import { crossingGaps } from './crossings';
import { drawValenceWarning, drawLabel, drawElectrons, drawAnnotations, isCurveSource } from './atoms';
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
  return renderBodyParts(mol, o).join('\n');
}

/**
 * What the structures of a drawing drew, kept between renders (the editor) so that only what
 * changed is drawn again. Each structure (atoms joined by bonds or η bonds) is stored under a key
 * made of everything its drawing depends on; ids of gradients and masks stay unique across renders.
 */
export class RenderCache {
  parts = new Map<string, Parts>();
  ringKey = '';
  rings: number[][] = [];
  grad = 0;
}

/** What one structure drew, per element (atom, bond, η bond, aromatic ring). */
interface Parts {
  ext: Map<number, Extent & { head: Extent }>;
  labels: Map<number, string[]>;
  haptics: Map<number, string[]>;
  bonds: Map<number, string[]>;
  mitres: Map<number, string[]>;
  circles: Map<string, string[]>;
  electrons: Map<number, string[]>;
}

/**
 * The molecule body as a list of SVG pieces in drawing order (joined by newlines, the same as
 * renderBody). With a cache, structures that did not change reuse what they drew last time.
 */
export function renderBodyParts(mol: Molecule, o: RenderOptions, cache?: RenderCache): string[] {
  return mol.indexed(() => renderIndexed(mol, o, cache));
}

function renderIndexed(mol: Molecule, o: RenderOptions, cache?: RenderCache): string[] {
  setCur(o.style);
  // Groups switched to their other form (N⊕–O⊖ as N=O...) are drawn from a converted copy;
  // valence is still judged on the real structure.
  const drawn = drawnMolecule(mol);
  if (drawn) return renderBodyParts(drawn, { ...o, valenceOf: o.valenceOf ?? mol }, cache);
  if (hapticMode(o) === 'ionic') {
    const ionic = chargeSeparated(mol);
    if (ionic) {
      const k = o.style.bondLength;
      const fs = o.style.fontSize;
      const minus = ionic.centres.map(
        (c) => `<text x="${fmt(c.x * k)}" y="${fmt(c.y * k + capHalf(fs))}" font-size="${fmt(fs)}" font-family="${o.style.fontFamily}" text-anchor="middle" fill="#000">−</text>`,
      );
      return [...renderBodyParts(ionic.mol, { ...o, hapticStyle: 'dashed' }, cache), ...minus];
    }
  }
  const k = o.style.bondLength;
  const boxes = new Map<number, LabelBox | null>();
  for (const a of mol.atoms.values()) boxes.set(a.id, labelBox(mol, a, o.style));
  let rings: number[][];
  if (cache) {
    // Rings depend on the bonds only: kept while no bond is added, removed or reconnected.
    const ringKey = [...mol.bonds.values()].map((b) => `${b.id}:${b.a}-${b.b}`).join(',');
    if (ringKey !== cache.ringKey) [cache.ringKey, cache.rings] = [ringKey, mol.rings()];
    rings = cache.rings.map((r) => [...r]);
  } else rings = mol.rings();
  const ctx: Ctx = { mol, o, pos: (a) => ({ x: a.x * k, y: a.y * k }), boxes, out: [], rings, aroBonds: new Set(), grad: cache?.grad };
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
  const gaps = crossingGaps(ctx);
  // Signs the fonts lack (⊕ ⊖, arrows) are drawn as outlines, the same as in an exported SVG.
  const outlined = (x: string) => (x.includes('<text') ? outlineText(x, HAS_DRAWN_SIGN) : x);
  // Area of the masks that cut crossing bonds: all atoms with a margin (worked out once).
  let maskBox: { x0: number; y0: number; w: number; h: number } | undefined;

  /** Draws the atoms, bonds, η bonds and aromatic rings of one structure, element by element. */
  const drawPart = (atoms: Atom[], bonds: Bond[], haptics: Haptic[], circles: number[][]): Parts => {
    const parts: Parts = { ext: new Map(), labels: new Map(), haptics: new Map(), bonds: new Map(), mitres: new Map(), circles: new Map(), electrons: new Map() };
    const take = <K>(map: Map<K, string[]>, key: K, draw: () => void) => {
      const start = ctx.out.length;
      draw();
      if (ctx.out.length > start) map.set(key, ctx.out.splice(start).map(outlined));
    };
    // Labels are laid out first so that highlights (drawn first, under everything) know their size.
    ctx.ext = parts.ext;
    for (const a of atoms) if (boxes.get(a.id)) take(parts.labels, a.id, () => drawLabel(ctx, a));
    for (const h of haptics) take(parts.haptics, h.id, () => drawHaptic(ctx, h));
    for (const b of bonds) {
      take(parts.bonds, b.id, () => {
        const cut = gaps.get(b.id);
        const start = ctx.out.length;
        drawBond(ctx, ctx.aroBonds.has(b.id) ? { ...b, order: 1, position: undefined } : b);
        if (!cut) return;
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
      });
    }
    if ((o.style.lineCap ?? 'round') === 'butt') for (const a of atoms) take(parts.mitres, a.id, () => drawMitreJoins(ctx, [a]));
    for (const ring of circles) take(parts.circles, ring.join(','), () => drawRingCircle(ctx, ring));
    for (const a of atoms) take(parts.electrons, a.id, () => drawElectrons(ctx, a));
    return parts;
  };

  // The parts of each atom's structure: without a cache the whole drawing is one part.
  const partOf = new Map<number, Parts>();
  if (!cache) {
    const all = drawPart([...mol.atoms.values()], [...mol.bonds.values()], [...mol.haptics.values()], aro);
    for (const id of mol.atoms.keys()) partOf.set(id, all);
  } else {
    const used = new Map<string, Parts>();
    const global = JSON.stringify([o, labelColorDefault(), customElementColors(), [...mol.brackets.values()]], (key, v) => (v instanceof Map || key === 'valenceOf' ? undefined : v));
    for (const comp of structures(mol, aro)) {
      const cut = comp.bonds.filter((b) => gaps.has(b.id)).map((b) => [b.id, gaps.get(b.id)]);
      if (cut.length) maskBox ??= atomBox(mol, k);
      const key = JSON.stringify([
        global,
        comp.atoms,
        comp.bonds,
        comp.haptics,
        comp.circles,
        cut,
        cut.length ? maskBox : null,
        comp.bonds.filter((b) => ctx.aroBonds.has(b.id)).map((b) => b.id),
        comp.atoms.filter((a) => ctx.chargeOutside!.has(a.id) || isCurveSource(mol, a.id)).map((a) => [a.id, ctx.chargeOutside!.has(a.id), isCurveSource(mol, a.id)]),
      ]);
      const parts = used.get(key) ?? cache.parts.get(key) ?? drawPart(comp.atoms, comp.bonds, comp.haptics, comp.circles);
      used.set(key, parts);
      for (const a of comp.atoms) partOf.set(a.id, parts);
    }
    cache.parts = used;
    cache.grad = ctx.grad ?? 0;
  }
  const get = <K>(atom: number, pick: (p: Parts) => Map<K, string[]>, key: K): string[] => pick(partOf.get(atom)!).get(key) ?? [];
  ctx.ext = new Map();
  for (const a of mol.atoms.values()) {
    const e = partOf.get(a.id)!.ext.get(a.id);
    if (e) ctx.ext.set(a.id, e);
  }
  const out: string[] = [];
  const push = (xs: string[]) => {
    for (const x of xs) out.push(x);
  };
  // Shapes of the figure (frames, highlights, lines) under everything else, and whatever was
  // sent to the back; texts, arrows and curved arrows (and shapes brought to the front) on top.
  const layers = stackedLayers(mol, (kind, x) =>
    kind === 'shape' ? shapeSvg(x as Shape, o.style) : kind === 'text' ? textBoxSvg(x as TextBox, o.style) : kind === 'arrow' ? arrowSvg(x as Arrow, o.style) : curveSvg(mol, x as CurvedArrow, o.style),
  );
  push(layers.under.map(outlined));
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
    out.push(`<path class="ring-fill" d="M${pts.map((q) => `${fmt(q.x)} ${fmt(q.y)}`).join(' L')} Z" fill="${f.color}" stroke="none"/>`);
  }
  // Bond highlights first, under the atom highlights: broad bands with round ends, so the
  // highlights of neighbouring bonds join into one stroke.
  for (const b of mol.bonds.values()) {
    if (b.highlight) out.push(bondHighlightSvg(ctx.pos(mol.atom(b.a)), ctx.pos(mol.atom(b.b)), b.highlight, o.style.bondHighlight));
  }
  for (const a of mol.atoms.values()) {
    const e = a.highlight && ctx.ext.get(a.id);
    if (e) out.push(highlightSvg(a.highlightPart === 'head' ? e.head : e, a.highlight!, o.style.fontSize, o.style.atomHighlight));
  }
  for (const h of mol.haptics.values()) push(get(h.metal, (p) => p.haptics, h.id));
  for (const b of mol.bonds.values()) push(get(b.a, (p) => p.bonds, b.id));
  if ((o.style.lineCap ?? 'round') === 'butt') for (const a of mol.atoms.values()) push(get(a.id, (p) => p.mitres, a.id));
  for (const ring of aro) push(get(ring[0], (p) => p.circles, ring.join(',')));
  for (const a of mol.atoms.values()) push(get(a.id, (p) => p.labels, a.id));
  for (const a of mol.atoms.values()) push(get(a.id, (p) => p.electrons, a.id));
  ctx.out = [];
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
  push(ctx.out.map(outlined));
  return out;
}

/**
 * The structures of a drawing (atoms joined by bonds or η bonds), in the order of their first
 * atom, each with its bonds, η bonds and aromatic rings (in the drawing's order).
 */
function structures(mol: Molecule, aro: number[][]): { atoms: Atom[]; bonds: Bond[]; haptics: Haptic[]; circles: number[][] }[] {
  const root = new Map<number, number>();
  const find = (x: number): number => {
    let r = x;
    while (root.get(r) !== r) r = root.get(r)!;
    for (let y = x; root.get(y) !== r; ) {
      const next = root.get(y)!;
      root.set(y, r);
      y = next;
    }
    return r;
  };
  const join = (a: number, b: number) => {
    if (!root.has(a) || !root.has(b)) return;
    const [ra, rb] = [find(a), find(b)];
    if (ra !== rb) root.set(rb, ra);
  };
  for (const id of mol.atoms.keys()) root.set(id, id);
  for (const b of mol.bonds.values()) join(b.a, b.b);
  for (const h of mol.haptics.values()) for (const x of h.atoms) join(h.metal, x);
  const comps = new Map<number, { atoms: Atom[]; bonds: Bond[]; haptics: Haptic[]; circles: number[][] }>();
  const of = (id: number) => {
    const r = find(id);
    let c = comps.get(r);
    if (!c) comps.set(r, (c = { atoms: [], bonds: [], haptics: [], circles: [] }));
    return c;
  };
  for (const a of mol.atoms.values()) of(a.id).atoms.push(a);
  for (const b of mol.bonds.values()) if (root.has(b.a)) of(b.a).bonds.push(b);
  for (const h of mol.haptics.values()) if (root.has(h.metal)) of(h.metal).haptics.push(h);
  for (const r of aro) of(r[0]).circles.push(r);
  return [...comps.values()];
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
 * Where each of the given bonds changes colour from one half to the other (the middle of its
 * gradient), in model units; bonds drawn in one colour are left out. Used to put the HRMS
 * cleavage mark on the colour change (Leon 2026-12-18).
 */
export function bondSplitPoints(mol: Molecule, o: RenderOptions, ids: Iterable<number>): Map<number, { x: number; y: number }> {
  setCur(o.style);
  const k = o.style.bondLength;
  const out = new Map<number, { x: number; y: number }>();
  const bonds = [...ids].map((id) => mol.bonds.get(id)).filter((b): b is Bond => !!b);
  if (!bonds.length) return out;
  const boxes = new Map<number, LabelBox | null>();
  for (const a of mol.atoms.values()) boxes.set(a.id, labelBox(mol, a, o.style));
  const ctx: Ctx = { mol, o, pos: (a) => ({ x: a.x * k, y: a.y * k }), boxes, out: [], rings: mol.rings(), aroBonds: new Set(), ext: new Map() };
  for (const b of bonds) {
    ctx.split = { at: null };
    ctx.out = [];
    drawBond(ctx, b);
    if (ctx.split.at) out.set(b.id, { x: ctx.split.at.x / k, y: ctx.split.at.y / k });
  }
  return out;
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
