import { abbreviation, attachmentElement, findAbbreviation } from '../model/abbreviations';
import { implicitHydrogens } from '../model/chemistry';
import { defaultOrder, stackedLayers } from '../model/stacking';
import { element, genericFromTyped, GENERIC_GROUPS, isElementSymbol, shownSymbol } from '../model/elements';
import { markupSegs, textSegs, type Seg } from '../model/label-parser';
import {
  isPair,
  Molecule,
  partsOf,
  ringFillPolygon,
  setParts,
  type Arrow,
  type ArrowPoint,
  type Atom,
  type Bond,
  type CurveEnd,
  type CurvedArrow,
  type HeadStyle,
  type Point,
  type Shape,
  type Grouped,
  type Stacked,
  type TextBox,
} from '../model/molecule';
import { arrowBeziers, arrowMetrics, conditionBoxes, shaftSpacing, type Cubic } from '../render/arrows';
import { bendThrough, bezierAt, curveGeometry } from '../render/curves';
import { cumulatedCarbon, doubleBondPlacement, groupLabel, hSide, labelHydrogens } from '../render/render';
import type { DrawingStyle } from '../render/style';
import { findAll, parseXml, writeXml, xml, type XmlElement } from './xml';

/**
 * ChemDraw XML (CDXML), the text form of the CDX format (CDX specification, CambridgeSoft /
 * Revvity). Writes and reads structures (fragments of nodes and bonds, group labels as
 * fragment nodes, η bonds as multi-attachment nodes), scheme arrows (straight and arcs as
 * <arrow>, free Bézier curves as <curve>), curved electron arrows (<curve>), text (<t>/<s>),
 * brackets, rectangles, ovals and lines (<graphic>), ring fills (closed filled curves) and
 * colours (<colortable>). Coordinates are in pt, y pointing down, as in CSZ.
 *
 * What ChemDraw cannot hold is written as the nearest thing it has: three stacked arrows
 * (several steps) as three arrows, the position of an equilibrium as a plain equilibrium,
 * dotted frames as dashed ones, highlights and lone pairs not at all.
 */

const fmt = (v: number) => String(Math.round(v * 100) / 100);

/** CDXML text face bits. */
const FACE = { bold: 1, italic: 2, sub: 32, sup: 64, formula: 96 } as const;

// ------------------------------------------------------------------------------------ writer

export interface CdxmlOptions {
  style: DrawingStyle;
  /** The full structure of a group label (OMe, CO2Et...), written inside its node so ChemDraw knows the chemistry. */
  groups?: (label: string) => Molecule | null;
  /** Program name and version for the CreationProgram attribute. */
  program?: string;
}

/** ChemDraw font for a built-in CSZ font: Arimo has the metrics of Arial, Tinos those of Times New Roman. */
function fontName(css: string): string {
  return /tinos|times|serif/i.test(css) && !/sans/i.test(css) ? 'Times New Roman' : 'Arial';
}

class Writer {
  private next = 1;
  readonly colors: string[] = [];
  readonly k: number;
  ox = 0;
  oy = 0;
  constructor(readonly style: DrawingStyle) {
    this.k = style.bondLength;
  }
  id(): number {
    return this.next++;
  }
  /** Colour index for #rrggbb (black: none, the default). */
  color(c: string | undefined): number | undefined {
    if (!c || !/^#[0-9a-f]{6}$/i.test(c)) return undefined;
    const v = c.toLowerCase();
    if (v === '#000000') return undefined;
    if (v === '#ffffff') return 2;
    let i = this.colors.indexOf(v);
    if (i < 0) i = this.colors.push(v) - 1;
    // Table: white, black, then the drawing's colours; indices count from 2.
    return i + 4;
  }
  x(v: number): number {
    return v * this.k + this.ox;
  }
  y(v: number): number {
    return v * this.k + this.oy;
  }
  p(q: Point): string {
    return `${fmt(this.x(q.x))} ${fmt(this.y(q.y))}`;
  }
  p3(q: Point): string {
    return `${this.p(q)} 0`;
  }
  /** pt (already scaled) to page coordinates. */
  pt(q: Point): string {
    return `${fmt(q.x + this.ox)} ${fmt(q.y + this.oy)}`;
  }
  box(pts: Point[]): string {
    const xs = pts.map((q) => this.x(q.x));
    const ys = pts.map((q) => this.y(q.y));
    return `${fmt(Math.min(...xs))} ${fmt(Math.min(...ys))} ${fmt(Math.max(...xs))} ${fmt(Math.max(...ys))}`;
  }
}

interface Run {
  text: string;
  face: number;
}

/** Runs of display segments as CDXML faces. */
function segRuns(segs: Seg[], base = 0): Run[] {
  return segs.map((sg) => ({
    text: sg.text,
    face: base | (sg.kind === 'sub' ? FACE.sub : sg.kind === 'sup' ? FACE.sup : sg.kind === 'italic' ? FACE.italic : 0) | (sg.bold ? FACE.bold : 0),
  }));
}

function tElement(w: Writer, p: string, runs: Run[], attrs: Record<string, string | number | undefined> = {}, color?: number): XmlElement {
  const fs = w.style.fontSize;
  const merged: Run[] = [];
  for (const r of runs) {
    const last = merged[merged.length - 1];
    if (last && last.face === r.face) last.text += r.text;
    else if (r.text) merged.push({ ...r });
  }
  return xml(
    't',
    { id: w.id(), p, ...attrs },
    merged.map((r) => xml('s', { font: 3, size: fmt(fs), color, face: r.face }, [], r.text)),
  );
}

const chargeText = (c: number) => (c ? `${Math.abs(c) > 1 ? Math.abs(c) : ''}${c > 0 ? '+' : '-'}` : '');

/** The label of an atom drawn with one (heteroatoms, labelled carbons), as CDXML runs, and its justification. */
function atomLabel(mol: Molecule, a: Atom, style: DrawingStyle): { runs: Run[]; right: boolean } | null {
  const shown =
    a.el !== 'C' ||
    a.abbr ||
    a.showLabel ||
    (a.showLabel === undefined && cumulatedCarbon(mol, a)) ||
    a.charge ||
    a.isotope ||
    a.hCount !== undefined ||
    (mol.bondsOf(a.id).length === 0 && mol.hapticsOf(a.id).length === 0) ||
    (style.carbons === 'all' && !mol.hapticsOf(a.id).length) ||
    (style.carbons === 'terminal' && mol.bondsOf(a.id).length === 1);
  if (!shown || (a.el === 'C' && a.showLabel === false)) return null;
  if (a.abbr || !isElementSymbol(a.el)) {
    const g = groupLabel(mol, a, style);
    if (g) {
      const runs = g.runs.map((r) => ({ text: r.text, face: r.kind === 'sub' ? FACE.sub : r.kind === 'sup' ? FACE.sup : r.kind === 'italic' ? FACE.italic : 0 }));
      return { runs, right: g.width > g.anchorW * 1.5 && g.startX + g.width < g.anchorW * 0.75 };
    }
    return { runs: segRuns(markupSegs(shownSymbol(a.abbr ?? a.el))), right: false };
  }
  // The hydrogens written in the label, as on screen (Settings → Hydrogens, style); NumHydrogens keeps the chemical count.
  const h = labelHydrogens(mol, a, style);
  const hRuns: Run[] = h ? [{ text: 'H', face: FACE.formula }, ...(h > 1 ? [{ text: String(h), face: FACE.sub }] : [])] : [];
  const el: Run = { text: a.el, face: FACE.formula };
  const iso: Run[] = a.isotope ? [{ text: String(a.isotope), face: FACE.sup }] : [];
  const charge: Run[] = a.charge ? [{ text: chargeText(a.charge), face: FACE.sup }] : [];
  const left = h > 0 && hSide(mol, a) === 'left';
  return { runs: left ? [...hRuns, ...iso, el, ...charge] : [...iso, el, ...hRuns, ...charge], right: left };
}

/** Connected parts of the drawing (bonds and η bonds), each one ChemDraw fragment. */
function components(mol: Molecule): number[][] {
  const parent = new Map<number, number>();
  const find = (x: number): number => {
    while (parent.get(x) !== x) x = parent.get(x)!;
    return x;
  };
  const join = (a: number, b: number) => parent.set(find(a), find(b));
  for (const id of mol.atoms.keys()) parent.set(id, id);
  for (const b of mol.bonds.values()) join(b.a, b.b);
  for (const h of mol.haptics.values()) for (const x of h.atoms) join(h.metal, x);
  const out = new Map<number, number[]>();
  for (const id of mol.atoms.keys()) {
    const r = find(id);
    if (!out.has(r)) out.set(r, []);
    out.get(r)!.push(id);
  }
  return [...out.values()];
}

/** Inner fragment of a group node: the group's atoms round the node, and the connection point towards the rest. */
function groupFragment(w: Writer, mol: Molecule, a: Atom, group: Molecule): XmlElement | null {
  const gAtoms = [...group.atoms.values()];
  if (!gAtoms.length) return null;
  const anchor = gAtoms[0];
  const others = gAtoms.slice(1);
  const gc = others.length ? group.centroid(others.map((x) => x.id)) : { x: anchor.x + 1, y: anchor.y };
  const gAngle = Math.atan2(gc.y - anchor.y, gc.x - anchor.x);
  const nb = mol.neighbors(a.id);
  const nc = nb.length ? mol.centroid(nb.map((x) => x.id)) : { x: a.x - 1, y: a.y };
  const away = Math.atan2(a.y - nc.y, a.x - nc.x);
  const rot = away - gAngle;
  const [c, s] = [Math.cos(rot), Math.sin(rot)];
  const ids = new Map<number, number>();
  const kids: XmlElement[] = [];
  for (const ga of gAtoms) {
    const dx = ga.x - anchor.x;
    const dy = ga.y - anchor.y;
    const q = { x: a.x + dx * c - dy * s, y: a.y + dx * s + dy * c };
    const id = w.id();
    ids.set(ga.id, id);
    const el = element(ga.el);
    kids.push(xml('n', { id, p: w.p(q), Element: el && el.number !== 6 ? el.number : undefined, Charge: ga.charge || undefined }));
  }
  for (const gb of group.bonds.values()) kids.push(xml('b', { id: w.id(), B: ids.get(gb.a), E: ids.get(gb.b), Order: gb.order > 1 ? gb.order : undefined }));
  // The connection point sits where the outer bond comes from.
  const ecp = w.id();
  kids.push(xml('n', { id: ecp, p: w.p(nb[0] ?? nc), NodeType: 'ExternalConnectionPoint' }));
  kids.push(xml('b', { id: w.id(), B: ecp, E: ids.get(anchor.id) }));
  return xml('fragment', { id: w.id() }, kids);
}

function headName(h: HeadStyle, flip = false): string | undefined {
  return h === 'none' ? undefined : h === 'half' || h === 'halfOpen' ? (flip ? 'HalfRight' : 'HalfLeft') : 'Full';
}

/** Cubic segments as ChemDraw curve points: every knot with its incoming and outgoing control point. */
function curvePoints(w: Writer, cubics: Cubic[]): string {
  const pts: Point[] = [cubics[0].p0, cubics[0].p0];
  cubics.forEach((c, i) => {
    pts.push(c.c1, c.c2, c.p3);
    if (i === cubics.length - 1) pts.push(c.p3);
  });
  return pts.map((q) => w.p(q)).join(' ');
}

const HEAD_ATTRS = { HeadSize: 1000, ArrowheadCenterSize: 875, ArrowheadWidth: 250 };

/** Circle through the ends and the single through point of an arc arrow, or null. */
function arcOf(a: Arrow): { c: Point; r: number; sweep: number } | null {
  if (a.via?.length !== 1 || a.t1 || a.t2 || a.via[0].hx !== undefined) return null;
  const [p0, m, p3] = [{ x: a.x1, y: a.y1 }, a.via[0], { x: a.x2, y: a.y2 }];
  const d = 2 * (p0.x * (m.y - p3.y) + m.x * (p3.y - p0.y) + p3.x * (p0.y - m.y));
  if (Math.abs(d) < 1e-6) return null;
  const sq = (q: Point) => q.x * q.x + q.y * q.y;
  const c = {
    x: (sq(p0) * (m.y - p3.y) + sq(m) * (p3.y - p0.y) + sq(p3) * (p0.y - m.y)) / d,
    y: (sq(p0) * (p3.x - m.x) + sq(m) * (p0.x - p3.x) + sq(p3) * (m.x - p0.x)) / d,
  };
  const r = Math.hypot(p0.x - c.x, p0.y - c.y);
  const dir = Math.sign((m.x - p0.x) * (p3.y - m.y) - (m.y - p0.y) * (p3.x - m.x)) || 1;
  const ang = (q: Point) => Math.atan2(q.y - c.y, q.x - c.x);
  let s = (ang(p3) - ang(p0)) * dir;
  while (s < 0) s += 2 * Math.PI;
  while (s >= 2 * Math.PI) s -= 2 * Math.PI;
  // Screen sweep (y down, positive = clockwise on screen) in degrees.
  return { c, r, sweep: (s * dir * 180) / Math.PI };
}

function arrowElements(w: Writer, a: Arrow, z: () => number): XmlElement[] {
  const parts = partsOf(a);
  const lw = w.style.lineWidth;
  const m = arrowMetrics(w.style);
  const color = w.color(a.color);
  const common = {
    FillType: 'None',
    ArrowheadType: parts.head === 'halfOpen' || parts.tail === 'halfOpen' ? 'Angle' : parts.head === 'open' || parts.tail === 'open' ? (parts.lines === 2 && !isPair(parts) ? 'Hollow' : 'Angle') : 'Solid',
    ...HEAD_ATTRS,
    LineType: parts.line === 'dashed' ? 'Dashed' : undefined,
    NoGo: parts.mark === 'x' ? 'Cross' : parts.mark === '//' ? 'Hash' : undefined,
    ArrowShaftSpacing: parts.lines === 2 ? Math.round((shaftSpacing(parts, w.style) / lw) * 100) : undefined,
    color,
  };
  const heads = { ArrowheadHead: headName(parts.head), ArrowheadTail: headName(parts.tail) };
  const arc = arcOf(a);
  const curved = !!a.via?.length && !arc;
  if (curved) {
    // A free curve: ChemDraw's Bézier curve with heads (one line).
    const cubics = arrowBeziers(a);
    const pts = cubics.flatMap((c) => [c.p0, c.c1, c.c2, c.p3]);
    return [xml('curve', { id: w.id(), Z: z(), BoundingBox: w.box(pts), ...heads, ...common, CurvePoints: curvePoints(w, cubics) })];
  }
  const out: XmlElement[] = [];
  const copies = parts.stack === 3 ? 3 : 1;
  const len = Math.hypot(a.x2 - a.x1, a.y2 - a.y1) || 1;
  const d = { x: (a.x2 - a.x1) / len, y: (a.y2 - a.y1) / len };
  const n = { x: -d.y, y: d.x };
  for (let i = 0; i < copies; i++) {
    // Several steps: three arrows under one another, each a head length further on.
    const off = copies > 1 ? (i - 1) * ((m.width * 3) / w.k) : 0;
    const shift = copies > 1 ? (i * m.head) / w.k / 2 : 0;
    const t = { x: a.x1 + n.x * off + d.x * shift, y: a.y1 + n.y * off + d.y * shift };
    const h = { x: a.x2 + n.x * off + d.x * shift, y: a.y2 + n.y * off + d.y * shift };
    const geo: Record<string, string | number> = { Head3D: w.p3(h), Tail3D: w.p3(t) };
    let pts: Point[] = [t, h];
    if (arc) {
      geo.Center3D = w.p3(arc.c);
      geo.MajorAxisEnd3D = w.p3({ x: arc.c.x + arc.r, y: arc.c.y });
      geo.MinorAxisEnd3D = w.p3({ x: arc.c.x, y: arc.c.y + arc.r });
      // ChemDraw counts the angle in the y-up sense.
      geo.AngularSize = fmt(-arc.sweep);
      pts = [t, h, a.via![0]];
    }
    out.push(xml('arrow', { id: w.id(), Z: z(), BoundingBox: w.box(pts), ...heads, ...common, ...geo }));
  }
  return out;
}

function shapeElement(w: Writer, sh: Shape, z: number): XmlElement {
  const color = w.color(sh.color);
  const bg = w.color(sh.fill);
  const dashed = sh.dashed || sh.dotted;
  if (sh.kind === 'line') {
    return xml('graphic', {
      id: w.id(),
      Z: z,
      BoundingBox: `${w.p({ x: sh.x2, y: sh.y2 })} ${w.p({ x: sh.x1, y: sh.y1 })}`,
      GraphicType: 'Line',
      LineType: [dashed ? 'Dashed' : '', sh.bold ? 'Bold' : ''].filter(Boolean).join(' ') || undefined,
      color,
    });
  }
  const [x1, x2] = [Math.min(sh.x1, sh.x2), Math.max(sh.x1, sh.x2)];
  const [y1, y2] = [Math.min(sh.y1, sh.y2), Math.max(sh.y1, sh.y2)];
  const box = w.box([{ x: x1, y: y1 }, { x: x2, y: y2 }]);
  if (sh.kind === 'ellipse') {
    const c = { x: (x1 + x2) / 2, y: (y1 + y2) / 2 };
    return xml('graphic', {
      id: w.id(),
      Z: z,
      BoundingBox: box,
      GraphicType: 'Oval',
      OvalType: [sh.fill ? 'Filled' : '', dashed ? 'Dashed' : '', sh.bold ? 'Bold' : ''].filter(Boolean).join(' ') || undefined,
      Center3D: w.p3(c),
      MajorAxisEnd3D: w.p3({ x: x2, y: c.y }),
      MinorAxisEnd3D: w.p3({ x: c.x, y: y2 }),
      color,
      bgcolor: bg,
    });
  }
  const radius = sh.radius ?? (sh.kind === 'roundrect' ? Math.min(x2 - x1, y2 - y1, 1.2) * 0.25 : 0);
  return xml('graphic', {
    id: w.id(),
    Z: z,
    BoundingBox: box,
    GraphicType: 'Rectangle',
    RectangleType: [radius ? 'RoundEdge' : '', sh.fill ? 'Filled' : '', dashed ? 'Dashed' : '', sh.bold ? 'Bold' : ''].filter(Boolean).join(' ') || undefined,
    // Per the CDX specification in percent of the line width (6 × line width = 600).
    CornerRadius: radius ? Math.round(((radius * w.k) / w.style.lineWidth) * 100) : undefined,
    color,
    bgcolor: bg,
  });
}

/** Runs of a free text (several lines, label markup). */
function textRuns(text: string): Run[] {
  const out: Run[] = [];
  text.split('\n').forEach((line, i) => {
    if (i) out.push({ text: '\n', face: out[out.length - 1]?.face ?? 0 });
    out.push(...segRuns(textSegs(line)));
  });
  return out;
}

/** Bounds of the drawing's points in model units (atoms, arrows, shapes, texts). */
function modelBounds(mol: Molecule): { x: number; y: number } {
  const xs: number[] = [];
  const ys: number[] = [];
  const add = (x: number, y: number) => (xs.push(x), ys.push(y));
  for (const a of mol.atoms.values()) add(a.x, a.y);
  for (const a of mol.arrows.values()) {
    add(a.x1, a.y1);
    add(a.x2, a.y2);
    for (const v of a.via ?? []) add(v.x, v.y);
  }
  for (const s of mol.shapes.values()) (add(s.x1, s.y1), add(s.x2, s.y2));
  for (const t of mol.texts.values()) add(t.x, t.y);
  for (const b of mol.brackets.values()) add(b.x1, b.y1);
  return { x: xs.length ? Math.min(...xs) : 0, y: ys.length ? Math.min(...ys) : 0 };
}

export function toCdxml(mol: Molecule, o: CdxmlOptions): string {
  return `<?xml version="1.0" encoding="UTF-8" ?>\n<!DOCTYPE CDXML SYSTEM "http://www.cambridgesoft.com/xml/cdxml.dtd" >\n${writeXml(toCdxmlTree(mol, o))}\n`;
}

/**
 * Gathers the elements of each group into one <group> object, at the place of its first member.
 * ChemDraw stacks by Z, so the order on the page stays as written.
 */
function groupPage(w: Writer, page: XmlElement[], grouped: Map<XmlElement, number>): void {
  const groups = new Map<number, XmlElement>();
  const out: XmlElement[] = [];
  for (const el of page) {
    const g = grouped.get(el);
    if (g === undefined) {
      out.push(el);
      continue;
    }
    let ge = groups.get(g);
    if (!ge) {
      ge = xml('group', { id: w.id(), Z: el.attrs.Z }, []);
      groups.set(g, ge);
      out.push(ge);
    }
    ge.children.push(el);
  }
  // A group of a single element is written as that element.
  page.splice(0, page.length, ...out.map((el) => (el.name === 'group' && el.children.length === 1 ? el.children[0] : el)));
}

/** The CDXML document as an element tree (also the object tree of a binary CDX file, see cdx.ts). */
export function toCdxmlTree(mol: Molecule, o: CdxmlOptions): XmlElement {
  const st = o.style;
  const w = new Writer(st);
  // The drawing starts one inch from the page's top left corner.
  const b0 = modelBounds(mol);
  w.ox = 72 - b0.x * w.k;
  w.oy = 72 - b0.y * w.k;
  const fs = st.fontSize;
  let zc = 0;
  const z = () => ++zc;
  const page: XmlElement[] = [];
  // Objects grouped in CSZ go into one <group> each (see groupPage); `grouped` notes the group of
  // every element on the page.
  const grouped = new Map<XmlElement, number>();
  const tag = (g: number | undefined, from: number): void => {
    if (g === undefined) return;
    for (let i = from; i < page.length; i++) grouped.set(page[i], g);
  };

  // Text boxes and compound numbers.
  const emitText = (t: TextBox): void => {
    if (t.kind === 'number') {
      page.push(tElement(w, w.pt({ x: t.x * w.k, y: t.y * w.k + fs * 0.95 }), [{ text: t.text, face: FACE.bold }], { Z: z(), Justification: 'Center' }));
      return;
    }
    page.push(tElement(w, w.pt({ x: t.x * w.k, y: t.y * w.k + fs * 0.95 }), textRuns(t.text), { Z: z(), LineHeight: fmt(fs * 1.25) }));
  };

  // Scheme arrows and their conditions (a reaction step each, so ChemDraw keeps the text with the arrow).
  const steps: XmlElement[] = [];
  const emitArrow = (a: Arrow): void => {
    const els = arrowElements(w, a, z);
    page.push(...els);
    const above: number[] = [];
    const below: number[] = [];
    for (const box of conditionBoxes(a, st)) {
      const x = box.anchor === 'start' ? box.x1 : box.anchor === 'end' ? box.x2 : (box.x1 + box.x2) / 2;
      const t = tElement(w, w.pt({ x, y: box.y1 + fs * 0.95 }), textRuns(box.lines.join('\n')), {
        Z: z(),
        Justification: box.anchor === 'start' ? 'Left' : box.anchor === 'end' ? 'Right' : 'Center',
        LineHeight: fmt(fs * 1.25),
      });
      page.push(t);
      (box.side === 'above' ? above : below).push(Number(t.attrs.id));
    }
    steps.push(
      xml('step', {
        id: w.id(),
        ReactionStepArrows: els.map((e) => e.attrs.id).join(' '),
        ReactionStepObjectsAboveArrow: above.join(' ') || undefined,
        ReactionStepObjectsBelowArrow: below.join(' ') || undefined,
      }),
    );
  };

  // Curved electron arrows.
  const emitCurve = (c: CurvedArrow): void => {
    const g = curveGeometry(mol, c, st);
    if (!g) return;
    page.push(
      xml('curve', {
        id: w.id(),
        Z: z(),
        BoundingBox: w.box([g.p0, g.c1, g.c2, g.p3]),
        ArrowheadHead: c.kind === 'pair' ? 'Full' : g.side > 0 ? 'HalfLeft' : 'HalfRight',
        ArrowheadType: 'Solid',
        ...HEAD_ATTRS,
        HeadSize: Math.round(1000 * 0.85),
        color: w.color(c.color),
        CurvePoints: curvePoints(w, [g]),
      }),
    );
  };

  // In stacking order (Bring to front / Send to back): the objects under the structures, ring
  // fills, the structures, brackets, then the objects over them. Z follows the document order.
  const layers = stackedLayers(mol, (kind, o) => ({ kind, o }));
  const emit = ({ kind, o }: { kind: 'text' | 'arrow' | 'shape' | 'curve'; o: Stacked }): void => {
    const from = page.length;
    if (kind === 'shape') page.push(shapeElement(w, o as Shape, z()));
    else if (kind === 'text') emitText(o as TextBox);
    else if (kind === 'arrow') emitArrow(o as Arrow);
    else emitCurve(o as CurvedArrow);
    tag(o.group, from);
  };
  layers.under.forEach(emit);

  for (const f of mol.ringFills.values()) {
    const poly = ringFillPolygon(mol, f);
    const cubics: Cubic[] = poly.map((p, i) => {
      const q = poly[(i + 1) % poly.length];
      return { p0: p, c1: p, c2: q, p3: q };
    });
    const c = w.color(f.color);
    page.push(xml('curve', { id: w.id(), Z: z(), BoundingBox: w.box(poly), Closed: 'yes', FillType: 'Solid', color: c, bgcolor: c, CurvePoints: curvePoints(w, cubics) }));
  }

  const nodeId = new Map<number, number>();
  const bondId = new Map<number, number>();
  for (const comp of components(mol)) {
    const set = new Set(comp);
    const kids: XmlElement[] = [];
    for (const id of comp) {
      const a = mol.atom(id);
      const nid = w.id();
      nodeId.set(id, nid);
      const el = isElementSymbol(a.el) ? element(a.el) : undefined;
      const group = a.abbr ? abbreviation(a.abbr) : undefined;
      const label = atomLabel(mol, a, st);
      const attrs: Record<string, string | number | undefined> = { id: nid, p: w.p(a), Z: z() };
      const inner: XmlElement[] = [];
      if (a.abbr) {
        const gm = group ? o.groups?.(a.abbr) : null;
        const frag = gm ? groupFragment(w, mol, a, gm) : null;
        attrs.NodeType = frag ? 'Fragment' : 'Nickname';
        if (frag) inner.push(frag);
        else if (group) {
          const head = element(attachmentElement(group));
          if (head && head.number !== 6) attrs.Element = head.number;
        }
      } else if (!el) {
        attrs.NodeType = 'GenericNickname';
        attrs.GenericNickname = shownSymbol(a.el).replace(/[_^{}]/g, '');
      } else {
        if (el.number !== 6) attrs.Element = el.number;
        if (label) attrs.NumHydrogens = implicitHydrogens(mol, a);
      }
      if (a.charge) attrs.Charge = a.charge;
      if (a.isotope) attrs.Isotope = a.isotope;
      if (a.radical) attrs.Radical = a.radical === 1 ? 'Doublet' : 'Triplet';
      const col = w.color(a.color);
      if (col !== undefined) attrs.color = col;
      if (label) {
        // The text starts at the node and runs to the right, or ends there (H on the left, reversed groups).
        const t = tElement(w, w.pt({ x: a.x * w.k + (label.right ? fs * 0.3 : -fs * 0.3), y: a.y * w.k + fs * 0.35 }), label.runs, {
          LabelJustification: label.right ? 'Right' : 'Left',
          LabelAlignment: label.right ? 'Right' : 'Left',
        }, col);
        inner.push(t);
      }
      kids.push(xml('n', attrs, inner));
    }
    // η bonds: a multi-attachment node in the middle of the π system, bonded to the metal.
    for (const h of mol.haptics.values()) {
      if (!set.has(h.metal)) continue;
      const mid = w.id();
      kids.push(xml('n', { id: mid, p: w.p(mol.centroid(h.atoms)), NodeType: 'MultiAttachment', Attachments: h.atoms.map((x) => nodeId.get(x)).join(' ') }));
      kids.push(xml('b', { id: w.id(), Z: z(), B: nodeId.get(h.metal), E: mid }));
    }
    for (const b of mol.bonds.values()) {
      if (!set.has(b.a)) continue;
      const bid = w.id();
      bondId.set(b.id, bid);
      kids.push(xml('b', bondAttrs(mol, b, bid, nodeId, w, z())));
    }
    page.push(xml('fragment', { id: w.id(), Z: z() }, kids));
    // A structure belongs to a group when all its atoms do.
    const g = mol.atom(comp[0]).group;
    if (g !== undefined && comp.every((x) => mol.atom(x).group === g)) tag(g, page.length - 1);
  }

  // Brackets with their charge or repeat count.
  for (const b of mol.brackets.values()) {
    page.push(
      xml('graphic', {
        id: w.id(),
        Z: z(),
        BoundingBox: w.box([{ x: b.x1, y: b.y1 }, { x: b.x2, y: b.y2 }]),
        GraphicType: 'Bracket',
        BracketType: b.kind === 'round' ? 'RoundPair' : b.kind === 'curly' ? 'CurlyPair' : 'SquarePair',
      }),
    );
    const small = fs * 0.8;
    if (b.sup) page.push(tElement(w, w.pt({ x: b.x2 * w.k + st.lineWidth * 2, y: b.y1 * w.k + small * 0.55 }), segRuns(markupSegs(b.sup))));
    if (b.sub) page.push(tElement(w, w.pt({ x: b.x2 * w.k + st.lineWidth * 2, y: b.y2 * w.k + small * 0.45 }), segRuns(markupSegs(b.sub))));
  }

  layers.over.forEach(emit);
  groupPage(w, page, grouped);
  if (steps.length) page.push(xml('scheme', { id: w.id() }, steps));

  const colortable = xml('colortable', {}, [
    xml('color', { r: 1, g: 1, b: 1 }),
    xml('color', { r: 0, g: 0, b: 0 }),
    ...w.colors.map((c) => {
      const v = (i: number) => String(Math.round((parseInt(c.slice(i, i + 2), 16) / 255) * 1e4) / 1e4);
      return xml('color', { r: v(1), g: v(3), b: v(5) });
    }),
  ]);
  const font = fontName(st.fontFamily);
  const fonttable = xml('fonttable', {}, [xml('font', { id: 3, charset: 'iso-8859-1', name: font })]);
  const root = xml(
    'CDXML',
    {
      CreationProgram: o.program ?? 'CSZ',
      BondLength: fmt(st.bondLength),
      LineWidth: fmt(st.lineWidth),
      BoldWidth: fmt(st.boldWidth),
      BondSpacing: fmt(st.bondSpacing * 100),
      MarginWidth: fmt(st.margin),
      HashSpacing: fmt(st.hashSpacing),
      ChainAngle: fmt(st.chainAngle),
      LabelFont: 3,
      LabelSize: fmt(fs),
      LabelFace: FACE.formula,
      CaptionFont: 3,
      CaptionSize: fmt(fs),
      CaptionFace: 0,
      LineStartPoint: undefined,
      color: 0,
      bgcolor: 1,
    },
    [colortable, fonttable, xml('page', { id: w.id(), BoundingBox: '0 0 540 720', HeaderPosition: 36, FooterPosition: 36, PrintTrimMarks: 'yes', HeightPages: 1, WidthPages: 1 }, page)],
  );
  return root;
}

function bondAttrs(mol: Molecule, b: Bond, id: number, nodeId: Map<number, number>, w: Writer, z: number): Record<string, string | number | undefined> {
  const attrs: Record<string, string | number | undefined> = { id, Z: z, B: nodeId.get(b.a), E: nodeId.get(b.b) };
  if (b.kind === 'dative') attrs.Order = 'dative';
  else if (b.kind === 'dashed' || b.kind === 'dotted') {
    attrs.Order = 'hydrogen';
    attrs.Display = b.kind === 'dashed' ? 'Dash' : 'Dot';
  } else if (b.order > 1) attrs.Order = b.order;
  if (b.kind === 'covalent') {
    const disp = { none: undefined, wedge: 'WedgeBegin', hash: 'WedgedHashBegin', wavy: 'Wavy', bold: 'Bold' }[b.stereo];
    if (disp) attrs.Display = disp;
    // A bold double or triple bond: ChemDraw's second line is bold too.
    if (b.stereo === 'bold' && b.order > 1) attrs.Display2 = 'Bold';
  }
  if (b.order === 2 && b.kind === 'covalent') {
    const p = b.position ?? doubleBondPlacement(mol, b);
    attrs.DoublePosition = p === 0 ? 'Center' : p > 0 ? 'Left' : 'Right';
  }
  attrs.color = w.color(b.color);
  return attrs;
}

// ------------------------------------------------------------------------------------ reader

interface Ctx {
  mol: Molecule;
  /** pt per model unit. */
  k: number;
  colors: string[];
  /** CDXML id → CSZ atom id. */
  atoms: Map<string, number>;
  bonds: Map<string, number>;
  /** CDXML ids of texts and arrows. */
  texts: Map<string, number>;
  arrows: Map<string, number>;
  fontSize: number;
  /** Line width of the document in pt (corner radii count in it). */
  lineWidth: number;
  style: DrawingStyle | null;
}

const nums = (s: string | undefined): number[] => (s ? s.trim().split(/[\s,]+/).map(Number).filter((v) => Number.isFinite(v)) : []);

function pointOf(ctx: Ctx, s: string | undefined): Point | null {
  const v = nums(s);
  return v.length >= 2 ? { x: v[0] / ctx.k, y: v[1] / ctx.k } : null;
}

function colorOf(ctx: Ctx, idx: string | undefined): string | undefined {
  if (idx === undefined) return undefined;
  const i = Number(idx);
  if (i === 0 || !Number.isFinite(i)) return undefined;
  if (i === 1) return '#ffffff';
  const c = ctx.colors[i - 2];
  return c && c !== '#000000' ? c : undefined;
}

/** Text of a <t> as CSZ label markup (sub-/superscripts, italics, bold). */
function markupOf(t: XmlElement, formula = false): { text: string; bold: boolean; size?: number } {
  let out = '';
  const ss = t.children.filter((c) => c.name === 's');
  const allBold = ss.length > 0 && ss.every((s) => Number(s.attrs.face ?? 0) & FACE.bold || !s.text.trim());
  let size: number | undefined;
  for (const s of ss) {
    const face = Number(s.attrs.face ?? 0);
    size ??= s.attrs.size ? Number(s.attrs.size) : undefined;
    const lines = s.text.split(/\r?\n|\r/);
    lines.forEach((line, i) => {
      if (i) out += '\n';
      if (!line) return;
      if ((face & FACE.formula) === FACE.formula || (formula && !(face & FACE.formula))) {
        // Formula face: counts after a symbol or bracket are subscripts, a trailing charge superscript.
        const f = line.replace(/([A-Za-z)\]])(\d+)/g, '$1_{$2}').replace(/(\d*[+-])$/, '^{$1}');
        out += f.replace(/_\{(\d)\}/g, '_$1');
        return;
      }
      let piece = line;
      if (face & FACE.sub) piece = piece.length === 1 ? `_${piece}` : `_{${piece}}`;
      else if (face & FACE.sup) piece = piece.length === 1 ? `^${piece}` : `^{${piece}}`;
      if (face & FACE.italic) piece = `*${piece}*`;
      // Bold parts of a text (a compound number in a note); a text bold throughout is marked as a whole.
      if (face & FACE.bold && !allBold && piece.trim()) piece = `**${piece}**`;
      out += piece;
    });
  }
  if (!ss.length) out = t.text.trim();
  return { text: out, bold: allBold, size };
}

/** Plain characters of a <t> (no markup). */
const plainOf = (t: XmlElement) =>
  t.children
    .filter((c) => c.name === 's')
    .map((s) => s.text)
    .join('')
    .trim();

function labelOfNode(n: XmlElement): XmlElement | undefined {
  return n.children.find((c) => c.name === 't');
}

/** Element or label of a node from its label text (group labels, generic groups, free text). */
function labelAtom(text: string, plain: string, isGeneric = false): Partial<Atom> & { el: string } {
  const typed = plain.replace(/\s+/g, '');
  const gen = isGeneric ? genericFromTyped(typed) : undefined;
  if (gen) return { el: gen };
  const group = findAbbreviation(typed);
  if (group && !isElementSymbol(typed)) return { el: attachmentElement(group), abbr: group.label };
  if (isElementSymbol(typed)) return { el: typed };
  const generic = genericFromTyped(typed) ?? GENERIC_GROUPS.find((g) => shownSymbol(g.el).replace(/[_^{}]/g, '') === typed)?.el;
  if (generic) return { el: generic };
  return { el: text || typed || '?' };
}

function readNode(ctx: Ctx, n: XmlElement, multi: XmlElement[]): void {
  const type = n.attrs.NodeType;
  if (type === 'ExternalConnectionPoint') return;
  if (type === 'MultiAttachment') {
    multi.push(n);
    return;
  }
  const p = pointOf(ctx, n.attrs.p);
  if (!p) return;
  const t = labelOfNode(n);
  let el = 'C';
  let extra: Partial<Atom> = {};
  const z = n.attrs.Element ? Number(n.attrs.Element) : 6;
  const isLabelNode = type && type !== 'Element' && type !== 'Unspecified';
  if (isLabelNode || (type === 'Unspecified' && t)) {
    const { text } = t ? markupOf(t) : { text: n.attrs.GenericNickname ?? '' };
    const plain = t ? plainOf(t) : (n.attrs.GenericNickname ?? '');
    const r = labelAtom(text, plain, type === 'GenericNickname');
    el = r.el;
    extra = r;
  } else {
    const sym = elementSymbol(z);
    el = sym ?? 'C';
  }
  const atom = ctx.mol.addAtom(el, p.x, p.y, extra.abbr ? { abbr: extra.abbr } : {});
  if (n.attrs.Charge && !atom.abbr) atom.charge = Number(n.attrs.Charge) || 0;
  if (n.attrs.Isotope) atom.isotope = Number(n.attrs.Isotope) || undefined;
  if (n.attrs.Radical === 'Doublet') atom.radical = 1;
  else if (n.attrs.Radical === 'Triplet' || n.attrs.Radical === 'Singlet') atom.radical = 2;
  const col = colorOf(ctx, n.attrs.color);
  if (col && t) atom.color = col;
  // A carbon written with its label (CH3 at a chain end) keeps it.
  if (el === 'C' && t && !atom.abbr) atom.showLabel = true;
  if (n.attrs.NumHydrogens !== undefined && isElementSymbol(el) && !atom.abbr) (atom as Atom & { _h?: number })._h = Number(n.attrs.NumHydrogens);
  ctx.atoms.set(n.attrs.id, atom.id);
}

let SYMBOLS: Map<number, string> | null = null;
function elementSymbol(z: number): string | undefined {
  if (!SYMBOLS) {
    SYMBOLS = new Map();
    for (const sym of ALL_SYMBOLS) {
      const e = element(sym);
      if (e) SYMBOLS.set(e.number, sym);
    }
  }
  return SYMBOLS.get(z);
}

// prettier-ignore
const ALL_SYMBOLS = ['H','He','Li','Be','B','C','N','O','F','Ne','Na','Mg','Al','Si','P','S','Cl','Ar','K','Ca','Sc','Ti','V','Cr','Mn','Fe','Co','Ni','Cu','Zn','Ga','Ge','As','Se','Br','Kr','Rb','Sr','Y','Zr','Nb','Mo','Tc','Ru','Rh','Pd','Ag','Cd','In','Sn','Sb','Te','I','Xe','Cs','Ba','La','Ce','Pr','Nd','Pm','Sm','Eu','Gd','Tb','Dy','Ho','Er','Tm','Yb','Lu','Hf','Ta','W','Re','Os','Ir','Pt','Au','Hg','Tl','Pb','Bi','Po','At','Rn','Fr','Ra','Ac','Th','Pa','U','Np','Pu','Am','Cm','Bk','Cf','Es','Fm','Md','No','Lr','Rf','Db','Sg','Bh','Hs','Mt','Ds','Rg','Cn','Nh','Fl','Mc','Lv','Ts','Og'];

function readBond(ctx: Ctx, b: XmlElement): void {
  const a = ctx.atoms.get(b.attrs.B);
  const e = ctx.atoms.get(b.attrs.E);
  if (a === undefined || e === undefined || a === e) return;
  const order = b.attrs.Order ?? '1';
  const disp = b.attrs.Display ?? 'Solid';
  const extra: Partial<Bond> = {};
  let o: 1 | 2 | 3 = 1;
  if (order === 'dative') extra.kind = 'dative';
  else if (order === 'hydrogen' || order === 'ionic' || order === '0.5' || disp === 'Dash' || disp === 'Dot' || disp === 'DashDot') {
    extra.kind = disp === 'Dot' ? 'dotted' : 'dashed';
  } else {
    const v = Number(order.split(/\s+/)[0]);
    o = v >= 2.5 ? 3 : v >= 2 ? 2 : 1;
  }
  let [from, to] = [a, e];
  const stereo: Record<string, Bond['stereo']> = {
    WedgeBegin: 'wedge', WedgeEnd: 'wedge', WedgedHashBegin: 'hash', WedgedHashEnd: 'hash', Hash: 'hash', Wavy: 'wavy', Bold: 'bold', HollowWedgeBegin: 'wedge', HollowWedgeEnd: 'wedge',
  };
  if (!extra.kind && stereo[disp]) {
    extra.stereo = stereo[disp];
    if (disp.endsWith('End')) [from, to] = [e, a];
  }
  if (o === 2) {
    const dp = b.attrs.DoublePosition;
    if (dp === 'Center') extra.position = 0;
    else if (dp === 'Left') extra.position = 1;
    else if (dp === 'Right') extra.position = -1;
  }
  const col = colorOf(ctx, b.attrs.color);
  if (col) extra.color = col;
  const bond = ctx.mol.addBond(from, to, o, extra);
  ctx.bonds.set(b.attrs.id, bond.id);
}

function headOf(v: string | undefined, type: string | undefined): HeadStyle {
  if (!v || v === 'None') return 'none';
  if (v.startsWith('Half')) return type === 'Angle' ? 'halfOpen' : 'half';
  return type === 'Angle' || type === 'Hollow' ? 'open' : 'filled';
}

/** Curve points as cubic segments (knot triples as ChemDraw writes them, or a plain p0 c1 c2 p3 c1 c2 p3... list). */
function cubicsOf(ctx: Ctx, s: string | undefined): Cubic[] {
  const v = nums(s);
  const pts: Point[] = [];
  for (let i = 0; i + 1 < v.length; i += 2) pts.push({ x: v[i] / ctx.k, y: v[i + 1] / ctx.k });
  const out: Cubic[] = [];
  if (pts.length >= 6 && pts.length % 3 === 0) {
    for (let i = 1; i + 3 < pts.length; i += 3) out.push({ p0: pts[i], c1: pts[i + 1], c2: pts[i + 2], p3: pts[i + 3] });
  } else if (pts.length >= 4) {
    for (let i = 0; i + 3 < pts.length; i += 3) out.push({ p0: pts[i], c1: pts[i + 1], c2: pts[i + 2], p3: pts[i + 3] });
  }
  return out;
}

function splitCubic(c: Cubic, t: number): [Cubic, Cubic] {
  const l = (p: Point, q: Point) => ({ x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t });
  const [a, b, d] = [l(c.p0, c.c1), l(c.c1, c.c2), l(c.c2, c.p3)];
  const [e, f] = [l(a, b), l(b, d)];
  const m = l(e, f);
  return [
    { p0: c.p0, c1: a, c2: e, p3: m },
    { p0: m, c1: f, c2: d, p3: c.p3 },
  ];
}

/** A scheme arrow along Bézier segments: the knots become through points with their own controls. */
function arrowFromCubics(cubics: Cubic[]): Pick<Arrow, 'x1' | 'y1' | 'x2' | 'y2' | 'via' | 't1' | 't2'> {
  if (cubics.length === 1) cubics = splitCubic(cubics[0], 0.5);
  const first = cubics[0];
  const last = cubics[cubics.length - 1];
  const via: ArrowPoint[] = [];
  for (let i = 1; i < cubics.length; i++) {
    const k = cubics[i].p0;
    via.push({ x: k.x, y: k.y, hx: cubics[i].c1.x - k.x, hy: cubics[i].c1.y - k.y, ix: cubics[i - 1].c2.x - k.x, iy: cubics[i - 1].c2.y - k.y });
  }
  return {
    x1: first.p0.x,
    y1: first.p0.y,
    x2: last.p3.x,
    y2: last.p3.y,
    via,
    t1: { x: first.c1.x - first.p0.x, y: first.c1.y - first.p0.y },
    t2: { x: last.c2.x - last.p3.x, y: last.c2.y - last.p3.y },
  };
}

function nearestEnd(mol: Molecule, p: Point, reach: number): CurveEnd | null {
  let best: CurveEnd | null = null;
  let bd = reach;
  for (const a of mol.atoms.values()) {
    const d = Math.hypot(a.x - p.x, a.y - p.y);
    if (d < bd) [bd, best] = [d, { atom: a.id }];
  }
  for (const b of mol.bonds.values()) {
    const [p1, p2] = [mol.atom(b.a), mol.atom(b.b)];
    const d = Math.hypot((p1.x + p2.x) / 2 - p.x, (p1.y + p2.y) / 2 - p.y);
    if (d < bd * 0.9) [bd, best] = [d, { bond: b.id }];
  }
  return best;
}

function readCurve(ctx: Ctx, c: XmlElement): void {
  const cubics = cubicsOf(ctx, c.attrs.CurvePoints);
  if (!cubics.length) return;
  const head = headOf(c.attrs.ArrowheadHead, c.attrs.ArrowheadType);
  const tail = headOf(c.attrs.ArrowheadTail, c.attrs.ArrowheadType);
  const color = colorOf(ctx, c.attrs.color);
  // A closed, filled curve round a ring: a ring fill.
  if (c.attrs.Closed === 'yes' || (c.attrs.FillType && c.attrs.FillType !== 'None' && head === 'none')) {
    readFill(ctx, cubics, colorOf(ctx, c.attrs.bgcolor) ?? color);
    return;
  }
  const p0 = cubics[0].p0;
  const p3 = cubics[cubics.length - 1].p3;
  // An electron arrow: from an atom, lone pair or bond to an atom or bond, with one head.
  if (cubics.length === 1 && head !== 'none' && tail === 'none') {
    const from = nearestEnd(ctx.mol, p0, 0.6);
    const to = nearestEnd(ctx.mol, p3, 0.7);
    if (from || to) {
      const curve = ctx.mol.addCurve(head === 'half' ? 'single' : 'pair', from ?? { x: p0.x, y: p0.y }, to ?? { x: p3.x, y: p3.y }, color ? { color } : {});
      curve.bend = fitBend(ctx.mol, curve, bezierAt(cubics[0], 0.5), ctx.style);
      return;
    }
  }
  const geo = arrowFromCubics(cubics);
  const arrow = ctx.mol.addArrow('forward', geo.x1, geo.y1, geo.x2, geo.y2, { via: geo.via, t1: geo.t1, t2: geo.t2, ...(color ? { color } : {}) });
  setArrowParts(arrow, c, head, tail);
  ctx.arrows.set(c.attrs.id, arrow.id);
}

/** The bend whose drawn curve (ends trimmed as CSZ draws them) passes closest to p at its middle. */
function fitBend(mol: Molecule, c: CurvedArrow, p: Point, style: DrawingStyle | null): number {
  const miss = (bend: number) => {
    c.bend = bend;
    const g = curveGeometry(mol, c, style);
    if (!g) return Infinity;
    const q = bezierAt(g, 0.5);
    return Math.hypot(q.x - p.x, q.y - p.y);
  };
  let best = bendThrough(mol, c, p) ?? 0.3;
  let bd = miss(best);
  for (let b = -2; b <= 2; b += 0.05) {
    const d = miss(b);
    if (d < bd) [bd, best] = [d, b];
  }
  for (let step = 0.025; step > 0.0005; step /= 2) {
    for (const b of [best - step, best + step]) {
      const d = miss(b);
      if (d < bd) [bd, best] = [d, b];
    }
  }
  return Math.round(best * 1000) / 1000;
}

function setArrowParts(arrow: Arrow, el: XmlElement, head: HeadStyle, tail: HeadStyle): void {
  const spacing = Number(el.attrs.ArrowShaftSpacing ?? 0);
  const lines: 1 | 2 = spacing > 0 ? 2 : 1;
  const parts = {
    head,
    tail,
    line: /Dash/.test(el.attrs.LineType ?? '') ? ('dashed' as const) : ('solid' as const),
    lines,
    mark: el.attrs.NoGo === 'Cross' ? ('x' as const) : el.attrs.NoGo === 'Hash' ? ('//' as const) : ('none' as const),
    stack: 1 as const,
  };
  // Retrosynthesis: a hollow head on a double shaft.
  if (lines === 2 && el.attrs.ArrowheadType === 'Hollow' && head !== 'none') parts.head = 'open';
  // setParts picks the matching preset (equilibrium, retro...) or keeps the differences.
  setParts(arrow, parts);
}

function readArrow(ctx: Ctx, el: XmlElement): void {
  const h = pointOf(ctx, el.attrs.Head3D);
  const t = pointOf(ctx, el.attrs.Tail3D);
  if (!h || !t) return;
  const head = headOf(el.attrs.ArrowheadHead, el.attrs.ArrowheadType);
  const tail = headOf(el.attrs.ArrowheadTail, el.attrs.ArrowheadType);
  const color = colorOf(ctx, el.attrs.color);
  const arrow = ctx.mol.addArrow('forward', t.x, t.y, h.x, h.y, color ? { color } : {});
  const ang = Number(el.attrs.AngularSize ?? 0);
  const c = pointOf(ctx, el.attrs.Center3D);
  if (c && Math.abs(ang) > 0.5) {
    // An arc: its middle point (half way round from the tail, the way the angle runs).
    const r = Math.hypot(t.x - c.x, t.y - c.y);
    const a0 = Math.atan2(t.y - c.y, t.x - c.x);
    const am = a0 + ((-ang / 2) * Math.PI) / 180;
    arrow.via = [{ x: c.x + r * Math.cos(am), y: c.y + r * Math.sin(am) }];
  }
  setArrowParts(arrow, el, head, tail);
  ctx.arrows.set(el.attrs.id, arrow.id);
}

function readFill(ctx: Ctx, cubics: Cubic[], color: string | undefined): void {
  if (!color) return;
  const poly = cubics.map((c) => c.p0);
  const cx = poly.reduce((s, q) => s + q.x, 0) / poly.length;
  const cy = poly.reduce((s, q) => s + q.y, 0) / poly.length;
  // The ring whose centre is the fill's centre and whose atoms lie on the rays to the corners.
  for (const ring of ctx.mol.rings()) {
    if (ring.length !== poly.length) continue;
    const c = ctx.mol.centroid(ring);
    if (Math.hypot(c.x - cx, c.y - cy) > 0.1) continue;
    const r1 = Math.hypot(ctx.mol.atom(ring[0]).x - c.x, ctx.mol.atom(ring[0]).y - c.y);
    const r2 = Math.hypot(poly[0].x - cx, poly[0].y - cy);
    const scale = Math.round((r2 / r1) * 100) / 100;
    ctx.mol.setRingFill(ring, color);
    const f = ctx.mol.ringFillOf(ring)!;
    if (scale < 0.97) f.scale = Math.max(0.15, scale);
    return;
  }
}

function flagSet(v: string | undefined): Set<string> {
  return new Set((v ?? '').split(/\s+/).filter(Boolean));
}

function readGraphic(ctx: Ctx, g: XmlElement): void {
  if (g.attrs.SupersededBy) return;
  const v = nums(g.attrs.BoundingBox).map((x) => x / ctx.k);
  const type = g.attrs.GraphicType;
  const color = colorOf(ctx, g.attrs.color);
  const fill = colorOf(ctx, g.attrs.bgcolor);
  if (type === 'Line' && v.length === 4) {
    const arrowType = g.attrs.ArrowType;
    if (arrowType && arrowType !== 'NoHead') {
      // Old-style arrow: the box runs from the head to the tail.
      const head: HeadStyle = /HalfHead|Equilibrium/.test(arrowType) ? 'half' : 'filled';
      const arrow = ctx.mol.addArrow('forward', v[2], v[3], v[0], v[1], color ? { color } : {});
      const tail: HeadStyle = /Resonance/.test(arrowType) ? 'filled' : /Equilibrium/.test(arrowType) ? 'half' : 'none';
      setParts(arrow, { head, tail, line: 'solid', lines: /Equilibrium/.test(arrowType) ? 2 : 1, mark: 'none', stack: 1 });
      ctx.arrows.set(g.attrs.id, arrow.id);
      return;
    }
    const f = flagSet(g.attrs.LineType);
    ctx.mol.addShape('line', v[2], v[3], v[0], v[1], { ...(f.has('Dashed') ? { dashed: true } : {}), ...(f.has('Bold') ? { bold: true } : {}), ...(color ? { color } : {}) });
    return;
  }
  if (type === 'Bracket' && v.length === 4) {
    const bt = g.attrs.BracketType ?? 'SquarePair';
    const kind = /Round/.test(bt) ? 'round' : /Curly/.test(bt) ? 'curly' : 'square';
    ctx.mol.addBracket(kind, v[0], v[1], v[2], v[3]);
    return;
  }
  if (type === 'Rectangle' && v.length === 4) {
    const f = flagSet(g.attrs.RectangleType);
    // Percent of the line width (CDX specification).
    const r = ((Number(g.attrs.CornerRadius ?? 0) / 100) * ctx.lineWidth) / ctx.k;
    ctx.mol.addShape('rect', v[0], v[1], v[2], v[3], {
      ...(f.has('Dashed') ? { dashed: true } : {}),
      ...(f.has('Bold') ? { bold: true } : {}),
      ...(color ? { color } : {}),
      ...((f.has('Filled') || f.has('Shaded')) && (fill || color) ? { fill: fill ?? color } : {}),
      ...(f.has('RoundEdge') ? { radius: r > 0 ? r : 0.2 } : {}),
    });
    return;
  }
  if (type === 'Oval') {
    const f = flagSet(g.attrs.OvalType);
    const c = pointOf(ctx, g.attrs.Center3D);
    const ma = pointOf(ctx, g.attrs.MajorAxisEnd3D);
    const mi = pointOf(ctx, g.attrs.MinorAxisEnd3D);
    let box: number[] | null = v.length === 4 ? v : null;
    if (c && ma && mi) {
      const rx = Math.max(Math.abs(ma.x - c.x), Math.abs(mi.x - c.x));
      const ry = Math.max(Math.abs(ma.y - c.y), Math.abs(mi.y - c.y));
      box = [c.x - rx, c.y - ry, c.x + rx, c.y + ry];
    }
    if (!box) return;
    ctx.mol.addShape('ellipse', box[0], box[1], box[2], box[3], {
      ...(f.has('Dashed') ? { dashed: true } : {}),
      ...(f.has('Bold') ? { bold: true } : {}),
      ...(color ? { color } : {}),
      ...(f.has('Filled') && (fill || color) ? { fill: fill ?? color } : {}),
    });
  }
}

/** A text on the page: a free text box, or a compound number under a structure. */
function readText(ctx: Ctx, t: XmlElement): void {
  const p = pointOf(ctx, t.attrs.p);
  if (!p) return;
  const { text, bold, size } = markupOf(t);
  if (!text.trim()) return;
  const fs = (size ?? ctx.fontSize) / ctx.k;
  const just = t.attrs.Justification ?? 'Left';
  const bb = nums(t.attrs.BoundingBox).map((x) => x / ctx.k);
  const plain = text.replace(/\*\*/g, '');
  if (bold && /^[0-9]{1,3}[a-z]?['′″]*$/.test(plain)) {
    const cx = just === 'Center' ? p.x : bb.length === 4 ? (bb[0] + bb[2]) / 2 : p.x;
    const box = ctx.mol.addText(cx, p.y - fs * 0.95, plain);
    box.kind = 'number';
    ctx.texts.set(t.attrs.id, box.id);
    return;
  }
  // Left edge: from the bounding box where centred or right-aligned text has one.
  const x = just !== 'Left' && bb.length === 4 ? bb[0] : p.x;
  const box = ctx.mol.addText(x, p.y - fs * 0.95, bold ? `**${text}**` : text);
  ctx.texts.set(t.attrs.id, box.id);
}

/** Reads a CDXML document into a CSZ drawing (model units: the median bond length is 1). */
export function parseCdxml(src: string, style: DrawingStyle | null = null): Molecule {
  return parseCdxmlTree(parseXml(src), style);
}

/** Reads a CDXML element tree (from CDXML text or a binary CDX file, see cdx.ts). */
export function parseCdxmlTree(root: XmlElement, style: DrawingStyle | null = null): Molecule {
  if (root.name !== 'CDXML') throw new Error('Not a CDXML document');
  const colors: string[] = [];
  const ct = root.children.find((c) => c.name === 'colortable');
  for (const c of ct?.children ?? []) {
    if (c.name !== 'color') continue;
    const v = (k: string) => Math.max(0, Math.min(255, Math.round(Number(c.attrs[k] ?? 0) * 255)));
    colors.push(`#${[v('r'), v('g'), v('b')].map((x) => x.toString(16).padStart(2, '0')).join('')}`);
  }
  const pages = root.children.filter((c) => c.name === 'page');
  const top = pages.length ? pages.flatMap((p) => p.children) : root.children;
  // Scale: the median bond length of the drawing (ChemDraw documents use any bond length).
  const topFragments = collectFragments(top);
  const pos = new Map<string, Point>();
  for (const f of topFragments) for (const n of f.children) if (n.name === 'n') {
    const v = nums(n.attrs.p);
    if (v.length >= 2) pos.set(n.attrs.id, { x: v[0], y: v[1] });
  }
  const lens: number[] = [];
  for (const f of topFragments)
    for (const b of f.children)
      if (b.name === 'b') {
        const [p, q] = [pos.get(b.attrs.B), pos.get(b.attrs.E)];
        if (p && q) lens.push(Math.hypot(p.x - q.x, p.y - q.y));
      }
  lens.sort((a, b) => a - b);
  const k = lens.length ? lens[Math.floor(lens.length / 2)] : Number(root.attrs.BondLength) || 14.4;
  const ctx: Ctx = {
    mol: new Molecule(),
    k: k > 0 ? k : 14.4,
    colors,
    atoms: new Map(),
    bonds: new Map(),
    texts: new Map(),
    arrows: new Map(),
    fontSize: Number(root.attrs.CaptionSize ?? root.attrs.LabelSize ?? 10),
    lineWidth: Number(root.attrs.LineWidth) || 0.6,
    style,
  };
  const multi: XmlElement[] = [];
  for (const f of topFragments) for (const n of f.children) if (n.name === 'n') readNode(ctx, n, multi);
  const multiIds = new Map(multi.map((m) => [m.attrs.id, m]));
  for (const f of topFragments)
    for (const b of f.children) {
      if (b.name !== 'b') continue;
      // A bond to a multi-attachment node: an η bond to the listed atoms.
      const m = multiIds.get(b.attrs.E) ?? multiIds.get(b.attrs.B);
      if (m) {
        const metal = ctx.atoms.get(multiIds.has(b.attrs.E) ? b.attrs.B : b.attrs.E);
        const atoms = nums(m.attrs.Attachments).map((x) => ctx.atoms.get(String(x))).filter((x): x is number => x !== undefined);
        if (metal !== undefined && atoms.length >= 2) ctx.mol.addHaptic(metal, atoms);
        continue;
      }
      readBond(ctx, b);
    }
  // Hydrogen counts that differ from the automatic ones are kept.
  for (const a of ctx.mol.atoms.values()) {
    const h = (a as Atom & { _h?: number })._h;
    delete (a as Atom & { _h?: number })._h;
    if (h !== undefined && implicitHydrogens(ctx.mol, a) !== h) a.hCount = h;
  }
  // Groups (outermost <group> only: CSZ groups do not nest) and the stacking order (Z, else the
  // document order) of texts, arrows, shapes and curves relative to the structures.
  const members = new Map<XmlElement, (Grouped & { id: number })[]>();
  const stack: { o: Stacked & { id: number }; kind: 'text' | 'arrow' | 'shape' | 'curve'; z: number }[] = [];
  let seq = 0;
  const zOf = (el: XmlElement) => {
    seq++;
    const v = Number(el.attrs.Z);
    return Number.isFinite(v) && el.attrs.Z !== undefined ? v : seq;
  };
  const fragZ: number[] = [];
  const newOf = <T,>(map: Map<number, T>, before: Set<number>): T[] => [...map.entries()].filter(([k]) => !before.has(k)).map(([, v]) => v);
  const walk = (els: XmlElement[], g: XmlElement | null) => {
    for (const el of els) {
      if (el.name === 'group') {
        walk(el.children, g ?? el);
        continue;
      }
      const z = zOf(el);
      if (el.name === 'fragment') {
        fragZ.push(z);
        if (g) {
          const list = members.get(g) ?? [];
          for (const n of el.children) {
            const id = n.name === 'n' ? ctx.atoms.get(n.attrs.id) : undefined;
            if (id !== undefined) list.push(ctx.mol.atom(id));
          }
          members.set(g, list);
        }
        continue;
      }
      if (el.name !== 't' && el.name !== 'arrow' && el.name !== 'graphic' && el.name !== 'curve') continue;
      const before = {
        text: new Set(ctx.mol.texts.keys()),
        arrow: new Set(ctx.mol.arrows.keys()),
        shape: new Set(ctx.mol.shapes.keys()),
        curve: new Set(ctx.mol.curves.keys()),
      };
      if (el.name === 't') readText(ctx, el);
      else if (el.name === 'arrow') readArrow(ctx, el);
      else if (el.name === 'graphic') readGraphic(ctx, el);
      else readCurve(ctx, el);
      const made = [
        ...newOf(ctx.mol.texts, before.text).map((o) => ({ o: o as Stacked & { id: number }, kind: 'text' as const })),
        ...newOf(ctx.mol.arrows, before.arrow).map((o) => ({ o: o as Stacked & { id: number }, kind: 'arrow' as const })),
        ...newOf(ctx.mol.shapes, before.shape).map((o) => ({ o: o as Stacked & { id: number }, kind: 'shape' as const })),
        ...newOf(ctx.mol.curves, before.curve).map((o) => ({ o: o as Stacked & { id: number }, kind: 'curve' as const })),
      ];
      for (const m of made) stack.push({ ...m, z });
      if (g && made.length) members.set(g, [...(members.get(g) ?? []), ...made.map((m) => m.o)]);
    }
  };
  walk(top, null);
  // Reaction steps: the texts above and below an arrow become its conditions.
  for (const step of findAll({ name: '', attrs: {}, children: top, text: '' }, 'step')) {
    const arrowId = nums(step.attrs.ReactionStepArrows).map(String).find((x) => ctx.arrows.has(x));
    if (!arrowId) continue;
    const arrow = ctx.mol.arrows.get(ctx.arrows.get(arrowId)!)!;
    for (const [side, attr] of [['above', 'ReactionStepObjectsAboveArrow'], ['below', 'ReactionStepObjectsBelowArrow']] as const) {
      const ids = nums(step.attrs[attr]).map(String).filter((x) => ctx.texts.has(x));
      if (!ids.length) continue;
      arrow[side] = ids.map((x) => ctx.mol.texts.get(ctx.texts.get(x)!)!.text).join('\n');
      for (const x of ids) ctx.mol.texts.delete(ctx.texts.get(x)!);
    }
  }
  attachBracketText(ctx);
  anchorNumbers(ctx.mol);
  ctx.mol.syncNextId();
  for (const list of members.values()) {
    // Objects read into others (condition texts of an arrow) are gone; a group needs two members.
    const live = list.filter((o) => ctx.mol.atoms.get(o.id) === o || ctx.mol.texts.get(o.id) === o || ctx.mol.arrows.get(o.id) === o || ctx.mol.shapes.get(o.id) === o || ctx.mol.curves.get(o.id) === o);
    if (live.length < 2) continue;
    const id = ctx.mol.newId();
    for (const o of live) o.group = id;
  }
  setStacking(stack.filter((x) => ctx.mol.texts.get(x.o.id) === x.o || ctx.mol.arrows.get(x.o.id) === x.o || ctx.mol.shapes.get(x.o.id) === x.o || ctx.mol.curves.get(x.o.id) === x.o), fragZ);
  return ctx.mol;
}

/**
 * Stacking order from Z: objects below the lowest structure go under the structures, the rest
 * over them, in Z order. Nothing is set when the file's order is the default one (shapes under,
 * the rest over, in reading order).
 */
function setStacking(stack: { o: Stacked; kind: 'text' | 'arrow' | 'shape' | 'curve'; z: number }[], fragZ: number[]): void {
  if (!stack.length) return;
  const zf = fragZ.length ? Math.min(...fragZ) : Infinity;
  const sorted = stack.map((x, i) => ({ ...x, i })).sort((p, q) => p.z - q.z || p.i - q.i);
  const under = sorted.filter((x) => x.z < zf);
  const over = sorted.filter((x) => x.z >= zf);
  const wanted = [...under, ...over].map((x) => x.o);
  const byDefault = stack
    .map((x, i) => ({ ...x, i, d: defaultOrder(x.kind) }))
    .sort((p, q) => p.d - q.d || p.i - q.i);
  const fits = (x: (typeof byDefault)[number]) => (x.d < 0) === under.some((u) => u.o === x.o);
  if (byDefault.every((x, k) => x.o === wanted[k] && fits(x))) return;
  under.forEach((x, k) => (x.o.order = k - under.length));
  over.forEach((x, k) => (x.o.order = k + 1));
}

/** Fragments directly on the page or inside groups (not the inner fragments of group nodes). */
function collectFragments(els: XmlElement[]): XmlElement[] {
  const out: XmlElement[] = [];
  for (const el of els) {
    if (el.name === 'fragment') out.push(el);
    else if (el.name === 'group') out.push(...collectFragments(el.children));
  }
  return out;
}

/** Short texts at the right side of a bracket (charge, n) become the bracket's super- and subscript. */
function attachBracketText(ctx: Ctx): void {
  for (const b of ctx.mol.brackets.values()) {
    for (const t of [...ctx.mol.texts.values()]) {
      if (t.kind || t.text.includes('\n') || t.text.length > 6) continue;
      if (t.x < b.x2 - 0.05 || t.x > b.x2 + 0.4) continue;
      if (Math.abs(t.y - (b.y1 - 0.3)) < 0.35 && !b.sup) {
        b.sup = t.text.replace(/^\^\{(.*)\}$|^\^(.)$/, '$1$2');
        ctx.mol.texts.delete(t.id);
      } else if (Math.abs(t.y - (b.y2 - 0.15)) < 0.35 && !b.sub) {
        b.sub = t.text.replace(/^_\{(.*)\}$|^_(.)$/, '$1$2');
        ctx.mol.texts.delete(t.id);
      }
    }
  }
}

/** Each compound number belongs to the structure just above it. */
function anchorNumbers(mol: Molecule): void {
  for (const t of mol.texts.values()) {
    if (t.kind !== 'number') continue;
    let best: number | undefined;
    let bd = 3;
    for (const a of mol.atoms.values()) {
      if (a.y > t.y + 0.2) continue;
      const d = Math.hypot((a.x - t.x) * 0.6, a.y - t.y);
      if (d < bd) [bd, best] = [d, a.id];
    }
    if (best !== undefined) t.anchor = best;
  }
}
