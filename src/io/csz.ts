import { ARROW_KINDS, HEAD_STYLES, isPair, partsOf, type HeadStyle, BRACKET_KINDS, Molecule, type Arrow, type CurveEnd, type CurvedArrow, type Shape, SHAPE_KINDS, legacyRadius, type Atom, type Bond, type BondColoring, type Bracket, type Haptic, type RingFill, type Stacked, type TextBox } from '../model/molecule';

/**
 * The .csz format: plain JSON, the source of truth for every drawing.
 * Version 0 is the prototype schema and may still change before 1.0.
 */
export const CSZ_FORMAT = 'csz';
export const CSZ_VERSION = 0;

export interface CszDocument {
  format: typeof CSZ_FORMAT;
  version: number;
  molecule: {
    atoms: Atom[];
    bonds: Bond[];
    haptics: Haptic[];
    /** Brackets around ions or repeating units (optional). */
    brackets?: Bracket[];
    /** Free text boxes (optional). */
    texts?: TextBox[];
    /** Filled ring areas (optional). */
    ringFills?: RingFill[];
    /** Scheme arrows with their conditions (optional). */
    arrows?: Arrow[];
    /** Curved (electron-pushing) arrows of mechanisms (optional). */
    curves?: CurvedArrow[];
    /** Frames, ellipses and lines of a figure (optional). */
    shapes?: Shape[];
  };
  /** Free-form view settings (style, colour scheme...). */
  settings?: Record<string, unknown>;
}

/** Bond colouring; early prototype files stored booleans (true = half, false = no). */
function coloring(v: unknown): BondColoring | undefined {
  if (v === true) return 'half';
  if (v === false) return 'no';
  return v === 'no' || v === 'half' || v === 'full' ? v : undefined;
}

const round = (v: number) => Math.round(v * 1e4) / 1e4;

/** Group and stacking order (optional on atoms, texts, arrows, shapes, curved arrows). */
function layerOut<T extends Stacked>(src: Stacked, out: T, order = true): T {
  if (typeof src.group === 'number' && Number.isInteger(src.group) && src.group > 0) out.group = src.group;
  if (order && typeof src.order === 'number' && Number.isFinite(src.order)) out.order = src.order;
  return out;
}

function validCollapsed(c: unknown): c is NonNullable<Atom['collapsed']> {
  if (!c || typeof c !== 'object') return false;
  const g = c as NonNullable<Atom['collapsed']>;
  if (typeof g.head !== 'number' || typeof g.angle !== 'number' || !Array.isArray(g.atoms) || !Array.isArray(g.bonds)) return false;
  const ids = new Set(g.atoms.map((a) => (a && typeof a.id === 'number' && typeof a.el === 'string' ? a.id : NaN)));
  return ids.has(g.head) && g.bonds.every((b) => b && ids.has(b.a) && ids.has(b.b));
}

/** Canonical key order so that saved files diff cleanly. Optional fields are omitted when unset. */
function atomOut(a: Atom): Atom {
  const out: Atom = { id: a.id, el: a.el, x: round(a.x), y: round(a.y), charge: a.charge ?? 0 };
  if (typeof a.z === 'number' && Number.isFinite(a.z) && Math.abs(a.z) > 1e-4) out.z = round(a.z);
  if (a.abbr !== undefined) out.abbr = a.abbr;
  if (a.isotope !== undefined) out.isotope = a.isotope;
  if (a.chargeKind === 'formal' || a.chargeKind === 'ionic') out.chargeKind = a.chargeKind;
  if (a.partial !== undefined) out.partial = a.partial;
  if (a.partial !== undefined && typeof a.partialAngle === 'number' && Number.isFinite(a.partialAngle)) out.partialAngle = Math.round(a.partialAngle * 10) / 10;
  if (a.radical) out.radical = a.radical;
  if (a.lonePairs !== undefined) out.lonePairs = a.lonePairs;
  if (typeof a.showLabel === 'boolean' && a.el === 'C') out.showLabel = a.showLabel;
  if (a.hCount !== undefined) out.hCount = a.hCount;
  for (const k of ['hAngle', 'chargeAngle', 'isoAngle'] as const) {
    const v = a[k];
    if (typeof v === 'number' && Number.isFinite(v)) out[k] = Math.round(v * 10) / 10;
  }
  if (a.colorH) out.colorH = true;
  // true: all elements, false: only the head atom, unset: the global default (Settings).
  if (typeof a.colorLabel === 'boolean' && a.abbr !== undefined) out.colorLabel = a.colorLabel;
  if (a.abbr !== undefined && typeof a.labelAngle === 'number' && Number.isFinite(a.labelAngle)) {
    out.labelAngle = Math.round(a.labelAngle * 10) / 10;
    if (a.labelMode === 'line') out.labelMode = 'line';
  }
  if (typeof a.expandedFrom === 'string' && a.abbr === undefined) out.expandedFrom = a.expandedFrom;
  if (a.abbr !== undefined && validCollapsed(a.collapsed)) {
    const c = a.collapsed;
    out.collapsed = { head: c.head, angle: Math.round(c.angle * 1e4) / 1e4, atoms: c.atoms.map(atomOut), bonds: c.bonds.map(bondOut) };
  }
  if (typeof a.color === 'string' && /^#[0-9a-f]{6}$/i.test(a.color)) out.color = a.color.toLowerCase();
  if (typeof a.highlight === 'string' && /^#[0-9a-f]{6}$/i.test(a.highlight)) out.highlight = a.highlight.toLowerCase();
  if (a.highlightPart === 'head') out.highlightPart = 'head';
  const cb = coloring(a.colorBonds);
  if (cb) out.colorBonds = cb;
  return layerOut(a, out, false);
}

function bondOut(b: Bond): Bond {
  const out: Bond = { id: b.id, a: b.a, b: b.b, order: b.order ?? 1, kind: b.kind ?? 'covalent', stereo: b.stereo ?? 'none' };
  if (b.position !== undefined && out.order === 2) out.position = b.position;
  const col = coloring(b.colored);
  if (col !== undefined) out.colored = col;
  if (col === 'full' && (b.colorFrom === b.a || b.colorFrom === b.b)) out.colorFrom = b.colorFrom;
  if (typeof b.aroCircle === 'boolean') out.aroCircle = b.aroCircle;
  if (typeof b.color === 'string' && /^#[0-9a-f]{6}$/i.test(b.color)) out.color = b.color.toLowerCase();
  if (typeof b.highlight === 'string' && /^#[0-9a-f]{6}$/i.test(b.highlight)) out.highlight = b.highlight.toLowerCase();
  if (b.depth === 'front' || b.depth === 'back') out.depth = b.depth;
  if (b.altForm === true) out.altForm = true;
  return out;
}

function bracketOut(b: Bracket): Bracket {
  const out: Bracket = { id: b.id, kind: BRACKET_KINDS.includes(b.kind) ? b.kind : 'square', x1: round(b.x1), y1: round(b.y1), x2: round(b.x2), y2: round(b.y2) };
  if (b.sup) out.sup = String(b.sup);
  if (b.sub) out.sub = String(b.sub);
  return out;
}

function textOut(t: TextBox): TextBox {
  const out: TextBox = { id: t.id, x: round(t.x), y: round(t.y), text: String(t.text) };
  if (t.kind === 'number') {
    out.kind = 'number';
    if (t.auto === true) out.auto = true;
    if (typeof t.anchor === 'number') out.anchor = t.anchor;
  }
  if (Array.isArray(t.describes)) {
    const ids = t.describes.filter((v) => typeof v === 'number' && Number.isInteger(v));
    if (ids.length) out.describes = ids;
  }
  return layerOut(t, out);
}

function arrowOut(a: Arrow): Arrow {
  const out: Arrow = { id: a.id, kind: ARROW_KINDS.includes(a.kind) ? a.kind : 'forward', x1: round(a.x1), y1: round(a.y1), x2: round(a.x2), y2: round(a.y2) };
  if (typeof a.color === 'string' && HEX.test(a.color)) out.color = a.color.toLowerCase();
  if (a.above) out.above = String(a.above);
  if (a.below) out.below = String(a.below);
  const num = (v: unknown) => typeof v === 'number' && Number.isFinite(v);
  if (Array.isArray(a.via)) {
    const via = a.via
      .filter((v) => v && num(v.x) && num(v.y))
      .map((v) => ({
        x: round(v.x),
        y: round(v.y),
        ...(num(v.hx) && num(v.hy) ? { hx: round(v.hx!), hy: round(v.hy!) } : {}),
        ...(num(v.hx) && num(v.ix) && num(v.iy) ? { ix: round(v.ix!), iy: round(v.iy!) } : {}),
      }));
    if (via.length) {
      out.via = via;
      for (const k of ['t1', 't2'] as const) {
        const t = a[k];
        if (t && num(t.x) && num(t.y)) out[k] = { x: round(t.x), y: round(t.y) };
      }
    }
  }
  // Own parts (where they differ from the kind), checked against the allowed values.
  if (HEAD_STYLES.includes(a.head as HeadStyle)) out.head = a.head;
  if (HEAD_STYLES.includes(a.tail as HeadStyle)) out.tail = a.tail;
  if (a.line === 'solid' || a.line === 'dashed') out.line = a.line;
  if (a.lines === 1 || a.lines === 2) out.lines = a.lines;
  if (a.mark === 'none' || a.mark === 'x' || a.mark === '//') out.mark = a.mark;
  if (a.stack === 1 || a.stack === 3) out.stack = a.stack;
  if (isPair(partsOf(out)) && num(a.bias) && a.bias) out.bias = Math.max(-0.8, Math.min(0.8, round(a.bias)));
  return layerOut(a, out);
}

const HEX = /^#[0-9a-f]{6}$/i;

function shapeOut(sh: Shape): Shape {
  // Old files: a rounded rectangle kind becomes a rectangle with its corner radius.
  const legacy = sh.kind === 'roundrect';
  const kind = legacy || !SHAPE_KINDS.includes(sh.kind) ? 'rect' : sh.kind;
  const out: Shape = { id: sh.id, kind, x1: round(sh.x1), y1: round(sh.y1), x2: round(sh.x2), y2: round(sh.y2) };
  const radius = legacy && sh.radius === undefined ? legacyRadius(sh) : sh.radius;
  if (kind === 'rect' && typeof radius === 'number' && Number.isFinite(radius) && radius > 0) out.radius = round(radius);
  if (sh.dotted === true) out.dotted = true;
  else if (sh.dashed === true) out.dashed = true;
  if (sh.bold === true) out.bold = true;
  if (typeof sh.fill === 'string' && HEX.test(sh.fill)) out.fill = sh.fill.toLowerCase();
  if (typeof sh.color === 'string' && HEX.test(sh.color)) out.color = sh.color.toLowerCase();
  return layerOut(sh, out);
}

function curveEndOut(e: CurveEnd): CurveEnd | null {
  if (!e || typeof e !== 'object') return null;
  if ('atom' in e) return typeof e.atom === 'number' ? { atom: e.atom } : null;
  if ('bond' in e) return typeof e.bond === 'number' ? { bond: e.bond } : null;
  return typeof e.x === 'number' && typeof e.y === 'number' && Number.isFinite(e.x) && Number.isFinite(e.y) ? { x: round(e.x), y: round(e.y) } : null;
}

function curveOut(c: CurvedArrow): CurvedArrow | null {
  const [from, to] = [curveEndOut(c.from), curveEndOut(c.to)];
  if (!from || !to || typeof c.id !== 'number') return null;
  const out: CurvedArrow = { id: c.id, kind: c.kind === 'single' ? 'single' : 'pair', from, to };
  if (typeof c.bend === 'number' && Number.isFinite(c.bend)) out.bend = Math.round(c.bend * 1e3) / 1e3;
  if (typeof c.color === 'string' && HEX.test(c.color)) out.color = c.color.toLowerCase();
  return layerOut(c, out);
}

export function toCsz(mol: Molecule, settings?: Record<string, unknown>): CszDocument {
  return {
    format: CSZ_FORMAT,
    version: CSZ_VERSION,
    molecule: {
      atoms: [...mol.atoms.values()].map(atomOut),
      bonds: [...mol.bonds.values()].map(bondOut),
      haptics: [...mol.haptics.values()].map((h) => ({ id: h.id, metal: h.metal, atoms: [...h.atoms] })),
      ...(mol.brackets.size ? { brackets: [...mol.brackets.values()].map(bracketOut) } : {}),
      ...(mol.texts.size ? { texts: [...mol.texts.values()].map(textOut) } : {}),
      ...(mol.ringFills.size ? { ringFills: [...mol.ringFills.values()].map((f) => ({ id: f.id, atoms: [...f.atoms], color: f.color, ...(f.scale !== undefined && f.scale < 1 ? { scale: Math.round(f.scale * 100) / 100 } : {}) })) } : {}),
      ...(mol.arrows.size ? { arrows: [...mol.arrows.values()].map(arrowOut) } : {}),
      ...(mol.shapes.size ? { shapes: [...mol.shapes.values()].map(shapeOut) } : {}),
      ...(mol.curves.size ? { curves: [...mol.curves.values()].map(curveOut).filter((c): c is CurvedArrow => c !== null) } : {}),
    },
    ...(settings ? { settings } : {}),
  };
}

export function serializeCsz(mol: Molecule, settings?: Record<string, unknown>): string {
  return JSON.stringify(toCsz(mol, settings), null, 1);
}

export function parseCsz(text: string): { molecule: Molecule; settings?: Record<string, unknown> } {
  const doc = JSON.parse(text) as CszDocument;
  if (doc.format !== CSZ_FORMAT) throw new Error('Not a CSZ document');
  if (doc.version > CSZ_VERSION) throw new Error(`CSZ version ${doc.version} is newer than this app supports`);
  const mol = new Molecule();
  for (const a of doc.molecule.atoms) {
    if (typeof a.id !== 'number' || typeof a.el !== 'string') throw new Error('Invalid atom');
    mol.atoms.set(a.id, atomOut(a));
  }
  for (const b of doc.molecule.bonds) {
    if (!mol.atoms.has(b.a) || !mol.atoms.has(b.b)) throw new Error('Bond refers to a missing atom');
    mol.bonds.set(b.id, bondOut(b));
  }
  for (const h of doc.molecule.haptics ?? []) {
    if (!mol.atoms.has(h.metal) || !h.atoms.every((x) => mol.atoms.has(x))) throw new Error('Invalid haptic bond');
    mol.haptics.set(h.id, { id: h.id, metal: h.metal, atoms: [...h.atoms] });
  }
  for (const b of doc.molecule.brackets ?? []) {
    if (typeof b.id !== 'number' || ![b.x1, b.y1, b.x2, b.y2].every((v) => typeof v === 'number')) throw new Error('Invalid bracket');
    mol.brackets.set(b.id, bracketOut(b));
  }
  for (const t of doc.molecule.texts ?? []) {
    if (typeof t.id !== 'number' || typeof t.x !== 'number' || typeof t.y !== 'number' || typeof t.text !== 'string') throw new Error('Invalid text box');
    mol.texts.set(t.id, textOut(t));
  }
  for (const f of doc.molecule.ringFills ?? []) {
    if (typeof f.id !== 'number' || !Array.isArray(f.atoms) || f.atoms.length < 3 || !f.atoms.every((x) => mol.atoms.has(x))) throw new Error('Invalid ring fill');
    if (typeof f.color !== 'string' || !/^#[0-9a-f]{6}$/i.test(f.color)) throw new Error('Invalid ring fill colour');
    const scale = typeof f.scale === 'number' && Number.isFinite(f.scale) && f.scale < 1 ? Math.max(0.15, f.scale) : undefined;
    mol.ringFills.set(f.id, { id: f.id, atoms: [...f.atoms], color: f.color.toLowerCase(), ...(scale !== undefined ? { scale } : {}) });
  }
  for (const a of doc.molecule.arrows ?? []) {
    if (typeof a.id !== 'number' || ![a.x1, a.y1, a.x2, a.y2].every((v) => typeof v === 'number' && Number.isFinite(v))) throw new Error('Invalid arrow');
    mol.arrows.set(a.id, arrowOut(a));
  }
  for (const sh of doc.molecule.shapes ?? []) {
    if (typeof sh.id !== 'number' || ![sh.x1, sh.y1, sh.x2, sh.y2].every((v) => typeof v === 'number' && Number.isFinite(v))) throw new Error('Invalid shape');
    mol.shapes.set(sh.id, shapeOut(sh));
  }
  for (const c of doc.molecule.curves ?? []) {
    const out = curveOut(c);
    if (!out || !mol.curveEndValid(out.from) || !mol.curveEndValid(out.to)) throw new Error('Invalid curved arrow');
    mol.curves.set(out.id, out);
  }
  mol.syncNextId();
  return { molecule: mol, settings: doc.settings };
}
