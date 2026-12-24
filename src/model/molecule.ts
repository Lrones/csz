/**
 * CSZ document model. Coordinates are in units of the standard bond length
 * (1 = one bond), y pointing down like the screen. Journal styles scale this on output.
 */

export type BondOrder = 1 | 2 | 3;
/** 'bold': thick line (perspective, front edge), not a stereo descriptor. */
export type BondStereo = 'none' | 'wedge' | 'hash' | 'wavy' | 'bold';
/**
 * 'dative': coordination bond, drawn from donor (a) to acceptor (b).
 * 'dashed' / 'dotted': non-covalent or partial bond (hydrogen bond, bond forming or breaking
 * in a transition state). Neither counts towards valence.
 */
export type BondKind = 'covalent' | 'dative' | 'dashed' | 'dotted';
/**
 * Bond colouring with element colours: 'no' = black, 'half' = the atom's half of the bond in its
 * element colour, 'full' = the whole bond in the atom's colour.
 */
export type BondColoring = 'no' | 'half' | 'full';

/**
 * Objects grouped with Ctrl+G are selected and moved together (Leon 2026-12-13): every member
 * carries the group's id. Groups do not nest; a new group replaces the old ones of its members.
 */
export interface Grouped {
  group?: number;
}

/**
 * Stacking order of texts, arrows, shapes and curved arrows (Bring to front / Send to back):
 * below 0 under the structures, 0 and above on top; unset = the default of the kind (shapes
 * −1, the rest 1). Equal orders keep the default sequence.
 */
export interface Stacked extends Grouped {
  order?: number;
}

export interface Atom extends Grouped {
  id: number;
  el: string;
  x: number;
  y: number;
  /**
   * Depth (model units, towards the viewer positive) left by a pseudo-3D rotation; unset = in the
   * drawing plane. Only used by the next 3D rotation; the drawing itself is flat.
   */
  z?: number;
  charge: number;
  /** Mass number for isotope labels, undefined = natural abundance. */
  isotope?: number;
  /**
   * Kind of the charge: 'formal' is drawn circled (⊕ ⊖), 'ionic' plain (+ −). Unset = automatic
   * (see chargeKind in chemistry.ts).
   */
  chargeKind?: 'formal' | 'ionic';
  /** Partial charge label, e.g. 'δ+' or 'δ−'. Purely annotative. */
  partial?: 'δ+' | 'δ−';
  /** Direction of the partial charge from the atom in degrees (0 = right, 90 = down); unset = the freest direction. */
  partialAngle?: number;
  /** Unpaired electrons drawn as dots: 1 = radical, 2 = diradical (triplet carbene...). */
  radical?: 1 | 2;
  /** Lone pairs on this atom: true/false overrides the view setting. */
  lonePairs?: boolean;
  /**
   * Carbon label: true = drawn with its label (e.g. CH3), false = bare skeletal vertex even where
   * a label would be shown automatically (cumulated C=C=C), undefined = automatic.
   */
  showLabel?: boolean;
  /** Explicit hydrogen count overriding the automatic one. */
  hCount?: number;
  /**
   * Direction of the attached H from the symbol in degrees (0 = right, 90 = below, 180 = left,
   * −90 = above); unset = automatic (away from the bonds). Any angle is allowed.
   */
  hAngle?: number;
  /** Direction of the charge from the symbol in degrees; unset = the freest corner. */
  chargeAngle?: number;
  /** Direction of the mass number from the symbol in degrees; unset = upper left (IUPAC). */
  isoAngle?: number;
  /**
   * Group abbreviation (superatom) such as 'OMe' or 'Ph', see model/abbreviations.ts. `el` is then
   * the group's attachment atom; the rest of the group is implicit until expanded.
   */
  abbr?: string;
  /**
   * Group label turned round its head atom (degrees, 0 = right, 90 = down); unset = written
   * left to right or reversed as usual. See labelMode.
   */
  labelAngle?: number;
  /**
   * How a turned group label is set: 'line' = every unit (O2, Et...) on a straight line away from
   * the head atom; 'side' (default) = the first unit at the angle, the rest running on
   * horizontally to the right or left. The text itself always stays upright.
   */
  labelMode?: 'line' | 'side';
  /** The label this atom's group was expanded from; collapsing it again gives the same label. */
  expandedFrom?: string;
  /** The drawn group this label was collapsed from, restored when the label is expanded again. */
  collapsed?: CollapsedGroup;
  /** With element colours: draw the attached H of the label in the element colour too (default: black). */
  colorH?: boolean;
  /**
   * With element colours: the other atoms of a group label (O in CO2Et) in their element colours
   * too (true) or only the head atom (false); unset = the default in Settings (all elements).
   */
  colorLabel?: boolean;
  /** With element colours: colour this atom's half of its bonds (default: bonds stay black). */
  colorBonds?: BondColoring;
  /** A colour of its own (#rrggbb) for the label, overriding the element colours (a marked part of a scheme). */
  color?: string;
  /** Highlighter colour (#rrggbb) behind the atom's label. */
  highlight?: string;
  /** What the highlight covers: the whole label (default) or only the head atom, the one the bonds go to. */
  highlightPart?: 'head';
}

/**
 * A substituent collapsed into a label (see chem/collapse.ts): its atoms and bonds as drawn,
 * coordinates relative to the head atom, and the direction of the attachment bond at the time.
 */
export interface CollapsedGroup {
  head: number;
  /** Direction (radians) from the outside neighbour to the head when collapsed. */
  angle: number;
  atoms: Atom[];
  bonds: Bond[];
}

export interface Bond {
  id: number;
  a: number;
  b: number;
  order: BondOrder;
  kind: BondKind;
  /** Stereo bond; narrow end at atom a. */
  stereo: BondStereo;
  /**
   * Placement of the second line of a double bond: 1 = left of a->b (screen), 0 = centred,
   * -1 = right. Undefined = automatic (inside the ring / towards the substituents).
   */
  position?: -1 | 0 | 1;
  /** With element colours: overrides the atoms' colorBonds setting for this bond. */
  colored?: BondColoring;
  /** A colour of its own (#rrggbb) for the whole bond; overrides every other colour setting. */
  color?: string;
  /** With colored 'full': the atom (one of a, b) whose colour the whole bond takes. */
  colorFrom?: number;
  /**
   * Per-ring override of the aromatic circle, set on every bond of the ring: true = circle,
   * false = Kekulé double bonds, unset = follow the global "Aromatic circles" option.
   */
  aroCircle?: boolean;
  /** Highlighter colour (#rrggbb) behind the bond, a broad band along it. */
  highlight?: string;
  /**
   * Layer where bonds cross: 'front' lies on top (the other bond gets a gap), 'back' lies below
   * and is drawn dashed as a hidden edge (cages in perspective). Unset = automatic: the bond
   * drawn later lies on top.
   */
  depth?: 'front' | 'back';
  /**
   * Drawn in the other form of a charge-separated group (see model/charge-form.ts): N⊕–O⊖ as
   * N=O, or S=O as S⊕–O⊖. The model keeps the structure as it is; only the drawing changes.
   */
  altForm?: boolean;
}

/** Multicentre η^n bond from a metal to a π system (e.g. Cp in ferrocene). */
export interface Haptic {
  id: number;
  metal: number;
  atoms: number[];
}

export interface Point {
  x: number;
  y: number;
}

/**
 * A pair of brackets around part of a drawing: square for ions and complexes, round for
 * repeating units (polymers), curly for groupings. The rectangle (model units) spans both brackets; superscript and
 * subscript text sit at the right bracket (charge, n). Text may use the label markup _x, ^x.
 */
export type BracketKind = 'square' | 'round' | 'curly';
export const BRACKET_KINDS: readonly BracketKind[] = ['square', 'round', 'curly'];

export interface Bracket {
  id: number;
  kind: BracketKind;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  sup?: string;
  sub?: string;
}

/**
 * A free text box (notes, conditions, formula and molar mass...). (x, y) is the top left corner
 * in model units; lines are separated by "\n". Text may use the label markup _x, ^x, _{..}, ^{..}.
 */
export interface TextBox extends Stacked {
  id: number;
  x: number;
  y: number;
  text: string;
  /**
   * 'number': bold compound number centred under its structure; x is then the centre of the
   * text, not its left edge. Unset = free text.
   */
  kind?: 'number';
  /** Compound number set automatically (consecutive in reading order); typed numbers are kept. */
  auto?: boolean;
  /** An atom of the structure the number belongs to: the number moves with it. */
  anchor?: number;
  /**
   * Property label (Label button): the atoms of the structure it describes. Pressing Label again
   * for that structure updates this text instead of adding another.
   */
  describes?: number[];
}

/**
 * Arrows of reaction schemes (IUPAC 2008 graphical representation, GR-8):
 * 'forward' → reaction, 'equilibrium' ⇌ (two half-headed arrows), 'resonance' ↔ (mesomeric
 * structures, not an equilibrium), 'retro' ⇒ (retrosynthetic step), 'failed' → crossed out
 * (reaction that does not take place), 'dashed' (assumed or planned step).
 */
export type ArrowKind = 'forward' | 'equilibrium' | 'equilibriumOpen' | 'reversible' | 'resonance' | 'retro' | 'failed' | 'blocked' | 'dashed' | 'steps';
/** The common arrows (presets of the parts below), in menu order. */
export const ARROW_KINDS: readonly ArrowKind[] = ['forward', 'equilibrium', 'equilibriumOpen', 'reversible', 'resonance', 'retro', 'failed', 'blocked', 'dashed', 'steps'];

/**
 * End of a scheme arrow: no head, filled head, open head (two strokes), half head (filled
 * harpoon), open half head (one stroke, the barb of an open harpoon).
 */
export type HeadStyle = 'none' | 'filled' | 'open' | 'half' | 'halfOpen';
export const HEAD_STYLES: readonly HeadStyle[] = ['none', 'filled', 'open', 'half', 'halfOpen'];
/** Half heads (one barb), filled or open. */
export const isHalfHead = (h: HeadStyle): boolean => h === 'half' || h === 'halfOpen';

/**
 * The parts every scheme arrow is built from. `lines: 2` with a head at both ends is a pair of
 * opposite arrows (equilibrium); with one head it is a double shaft (retrosynthesis).
 * `stack: 3` draws three arrows under one another, each a head length further right
 * (several reaction steps).
 */
export interface ArrowParts {
  head: HeadStyle;
  tail: HeadStyle;
  line: 'solid' | 'dashed';
  lines: 1 | 2;
  mark: 'none' | 'x' | '//';
  stack: 1 | 3;
}

const P = (p: Partial<ArrowParts>): ArrowParts => ({ head: 'filled', tail: 'none', line: 'solid', lines: 1, mark: 'none', stack: 1, ...p });
export const KIND_PARTS: Record<ArrowKind, ArrowParts> = {
  forward: P({}),
  equilibrium: P({ head: 'half', tail: 'half', lines: 2 }),
  equilibriumOpen: P({ head: 'halfOpen', tail: 'halfOpen', lines: 2 }),
  reversible: P({ head: 'filled', tail: 'filled', lines: 2 }),
  resonance: P({ tail: 'filled' }),
  retro: P({ head: 'open', lines: 2 }),
  failed: P({ mark: 'x' }),
  blocked: P({ mark: '//' }),
  dashed: P({ line: 'dashed' }),
  steps: P({ stack: 3 }),
};
const PART_KEYS = ['head', 'tail', 'line', 'lines', 'mark', 'stack'] as const;

/** The parts an arrow is drawn with: its kind's, changed by its own settings. */
export function partsOf(a: Pick<Arrow, 'kind'> & Partial<ArrowParts>): ArrowParts {
  const out = { ...(KIND_PARTS[a.kind] ?? KIND_PARTS.forward) };
  for (const k of PART_KEYS) if (a[k] !== undefined) (out as Record<string, unknown>)[k] = a[k];
  return out;
}

/**
 * Gives an arrow these parts: the kind whose preset they match (no own settings), else the
 * closest kind with the differences as own settings.
 */
export function setParts(a: Arrow, parts: ArrowParts): void {
  for (const k of PART_KEYS) delete a[k];
  const same = (p: ArrowParts) => PART_KEYS.every((k) => p[k] === parts[k]);
  const exact = ARROW_KINDS.find((k) => same(KIND_PARTS[k]));
  if (exact) {
    a.kind = exact;
    return;
  }
  // Closest preset: most parts in common (the current kind wins ties).
  const score = (k: ArrowKind) => PART_KEYS.filter((x) => KIND_PARTS[k][x] === parts[x]).length + (k === a.kind ? 0.5 : 0);
  a.kind = [...ARROW_KINDS].sort((p, q) => score(q) - score(p))[0];
  for (const k of PART_KEYS) if (KIND_PARTS[a.kind][k] !== parts[k]) (a as unknown as Record<string, unknown>)[k] = parts[k];
}

/** Arrows drawn as two opposite arrows (equilibrium-like): they have a position (bias). */
export const isPair = (p: ArrowParts): boolean => p.lines === 2 && p.head !== 'none' && p.tail !== 'none';

/**
 * A point the arrow passes through (model units). (hx, hy): its Bézier handle, the offset of the
 * outgoing control point; unset = a smooth curve through the points (Catmull-Rom tangents).
 */
export interface ArrowPoint {
  x: number;
  y: number;
  /** Own tangent: offset from the point to the control point after it. */
  hx?: number;
  hy?: number;
  /** Own incoming control point (offset from the point), where it is not opposite the outgoing one. */
  ix?: number;
  iy?: number;
}

/**
 * A scheme arrow from the tail (x1, y1) to the head (x2, y2), in model units: straight, or
 * curved through `via` points (piecewise cubic Bézier). The reaction conditions are written
 * above and below the chord (for a vertical arrow: to its right and left), centred on its
 * middle. Text may use the label markup (_x, ^x, *italic*, **bold**, \alpha).
 * 'failed' is crossed out (x), 'blocked' struck through twice (//).
 */
export interface Arrow extends Stacked {
  id: number;
  kind: ArrowKind;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  above?: string;
  below?: string;
  via?: ArrowPoint[];
  /** Colour of the arrow (#rrggbb; the conditions stay black); unset = black. */
  color?: string;
  /** Own control point after the tail / before the head (offsets from the end), set when a point is inserted into a curve. */
  t1?: { x: number; y: number };
  t2?: { x: number; y: number };
  /**
   * Pairs of opposite arrows (equilibrium) only: where the equilibrium lies, −0.8…0.8. Positive =
   * towards the head end (the forward arrow long, the back arrow shorter), negative the other way.
   */
  bias?: number;
  /** Own parts, where they differ from the kind's preset (see partsOf). */
  head?: HeadStyle;
  tail?: HeadStyle;
  line?: 'solid' | 'dashed';
  lines?: 1 | 2;
  mark?: 'none' | 'x' | '//';
  stack?: 1 | 3;
}

/** Turns an arrow round: tail and head (with their styles) and the through points swap. */
export function reverseArrow(a: Arrow): void {
  [a.x1, a.y1, a.x2, a.y2] = [a.x2, a.y2, a.x1, a.y1];
  if (a.via) {
    a.via.reverse();
    for (const v of a.via) {
      if (v.hx === undefined || v.hy === undefined) continue;
      // The incoming control becomes the outgoing one.
      if (v.ix !== undefined && v.iy !== undefined) [v.hx, v.hy, v.ix, v.iy] = [v.ix, v.iy, v.hx, v.hy];
      else [v.hx, v.hy] = [-v.hx, -v.hy];
    }
  }
  [a.t1, a.t2] = [a.t2, a.t1];
  if (!a.t1) delete a.t1;
  if (!a.t2) delete a.t2;
  const p = partsOf(a);
  setParts(a, { ...p, head: p.tail, tail: p.head });
  if (a.bias) a.bias = -a.bias;
}

/** A deep copy of an arrow (through points and end controls). */
export function copyArrow(a: Arrow): Arrow {
  return { ...a, ...(a.via ? { via: a.via.map((v) => ({ ...v })) } : {}), ...(a.t1 ? { t1: { ...a.t1 } } : {}), ...(a.t2 ? { t2: { ...a.t2 } } : {}) };
}

/** Moves an arrow with its through points. */
export function moveArrow(a: Arrow, dx: number, dy: number): void {
  a.x1 += dx;
  a.x2 += dx;
  a.y1 += dy;
  a.y2 += dy;
  for (const v of a.via ?? []) {
    v.x += dx;
    v.y += dy;
  }
}

/**
 * A plain shape of a figure: a frame around part of a scheme, a highlight behind it, or a
 * line. (x1, y1)–(x2, y2) are opposite corners (for a line: its ends), in model units.
 */
export type ShapeKind = 'rect' | 'roundrect' | 'ellipse' | 'line';
/** All kinds a file may hold; 'roundrect' is read for old files and becomes a rect with a radius. */
export const SHAPE_KINDS: readonly ShapeKind[] = ['rect', 'roundrect', 'ellipse', 'line'];
/** Kinds offered in the tool bar and menus: one rectangle (its corners rounded by `radius`). */
export const TOOL_SHAPES: readonly ShapeKind[] = ['rect', 'ellipse', 'line'];
/** Corner radius of a legacy 'roundrect' (model units): a quarter of the shorter side, at most 0.3. */
export const legacyRadius = (sh: { x1: number; y1: number; x2: number; y2: number }): number =>
  Math.min(Math.abs(sh.x2 - sh.x1), Math.abs(sh.y2 - sh.y1), 1.2) * 0.25;

export interface Shape extends Stacked {
  id: number;
  kind: ShapeKind;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  /** Dashed outline. */
  dashed?: boolean;
  /** Dotted outline (round dots; wins over dashed). */
  dotted?: boolean;
  /** Wide outline (the style's bold width instead of the line width). */
  bold?: boolean;
  /** Fill colour (#rrggbb) behind the drawing; unset = no fill. */
  fill?: string;
  /** Outline colour (#rrggbb); unset = black. */
  color?: string;
  /** Rectangle: corner radius in model units (bond lengths); unset = square corners. */
  radius?: number;
}

/**
 * Where a curved (electron-pushing) arrow starts or ends: at an atom (its lone pair, or the
 * atom that receives the electrons), at a bond (its electrons, or a new π bond), or at a free
 * point (model units). Anchored ends move with the drawing.
 */
export type CurveEnd = { atom: number } | { bond: number } | { x: number; y: number };

/**
 * Curved arrow of a reaction mechanism (IUPAC Gold Book "curly arrow"): 'pair' = full head,
 * an electron pair moves; 'single' = half head (fishhook), one electron moves. `bend` is the
 * signed bulge as a fraction of the distance between the ends (positive = left of the
 * direction from start to end, on screen); unset = automatic, away from the atoms.
 */
export interface CurvedArrow extends Stacked {
  id: number;
  kind: 'pair' | 'single';
  from: CurveEnd;
  to: CurveEnd;
  bend?: number;
  /** Colour (#rrggbb); unset = black. */
  color?: string;
}

/**
 * A ring area filled with a colour (behind the bonds), e.g. to mark a pharmacophore or the
 * aromatic part of a ligand. `atoms` lists the ring in order; the fill disappears when the
 * ring is broken (an atom is deleted).
 */
export interface RingFill {
  id: number;
  atoms: number[];
  color: string;
  /** Size of the filled area towards the ring's centre, 0.15…1; unset = the whole ring. */
  scale?: number;
}

/** The ring fill's area: the ring polygon shrunk towards its centre by the fill's scale. */
export function ringFillPolygon(mol: Molecule, f: RingFill): Point[] {
  const pts = f.atoms.map((id) => ({ x: mol.atom(id).x, y: mol.atom(id).y }));
  const s = f.scale ?? 1;
  if (s >= 1) return pts;
  const c = { x: pts.reduce((t, q) => t + q.x, 0) / pts.length, y: pts.reduce((t, q) => t + q.y, 0) / pts.length };
  return pts.map((q) => ({ x: c.x + (q.x - c.x) * s, y: c.y + (q.y - c.y) * s }));
}

/** Centre of the ring and the corner the size handle sits towards (the top left one). */
function fillAxis(mol: Molecule, f: RingFill): { c: Point; v: Point } {
  const pts = f.atoms.map((id) => mol.atom(id));
  const c = { x: pts.reduce((t, q) => t + q.x, 0) / pts.length, y: pts.reduce((t, q) => t + q.y, 0) / pts.length };
  const v = pts.reduce((b, q) => (q.x + q.y < b.x + b.y ? q : b));
  return { c, v: { x: v.x, y: v.y } };
}

/** The handle that sets a ring fill's size: inside the fill, towards its top left corner. */
export function ringFillHandle(mol: Molecule, f: RingFill): Point {
  const { c, v } = fillAxis(mol, f);
  const k = (f.scale ?? 1) * 0.8;
  return { x: c.x + (v.x - c.x) * k, y: c.y + (v.y - c.y) * k };
}

/** Fill size for the handle dragged to p: 0.15…1 (1 near the full size). */
export function ringFillScaleAt(mol: Molecule, f: RingFill, p: Point): number {
  const { c, v } = fillAxis(mol, f);
  const d = { x: v.x - c.x, y: v.y - c.y };
  const l2 = d.x * d.x + d.y * d.y || 1;
  const k = ((p.x - c.x) * d.x + (p.y - c.y) * d.y) / l2 / 0.8;
  const s = Math.max(0.15, Math.min(1, k));
  return s > 0.96 ? 1 : Math.round(s * 100) / 100;
}

/** Same ring, regardless of start atom and direction. */
export function sameRing(p: number[], q: number[]): boolean {
  return p.length === q.length && p.every((x) => q.includes(x));
}

/** Distance from p to the nearer of the two bracket lines (vertical sides). */
export function bracketDistance(b: Bracket, p: Point): number {
  return Math.min(distToSegment(p, { x: b.x1, y: b.y1 }, { x: b.x1, y: b.y2 }), distToSegment(p, { x: b.x2, y: b.y1 }, { x: b.x2, y: b.y2 }));
}

export class Molecule {
  atoms = new Map<number, Atom>();
  bonds = new Map<number, Bond>();
  haptics = new Map<number, Haptic>();
  brackets = new Map<number, Bracket>();
  texts = new Map<number, TextBox>();
  ringFills = new Map<number, RingFill>();
  arrows = new Map<number, Arrow>();
  curves = new Map<number, CurvedArrow>();
  shapes = new Map<number, Shape>();
  private nextId = 1;
  /**
   * Adjacency (bonds of each atom, in the order of `bonds`), rings and ring bonds, kept only while
   * `indexed` runs: drawing asks for the bonds of an atom very often, and scanning all bonds each
   * time made large drawings slow. Any change of the bonds through this class drops it.
   */
  private index: { bonds: Map<number, Bond[]>; rings?: number[][]; cycleKeys?: ReadonlySet<string> } | null = null;

  /**
   * Runs `f` with an adjacency index. The bonds must not change while `f` runs (other than
   * through addBond / removeBond / removeAtom / merge, which drop the index).
   */
  indexed<T>(f: () => T): T {
    if (this.index) return f();
    const bonds = new Map<number, Bond[]>();
    for (const b of this.bonds.values()) {
      for (const id of b.a === b.b ? [b.a] : [b.a, b.b]) {
        const list = bonds.get(id);
        if (list) list.push(b);
        else bonds.set(id, [b]);
      }
    }
    this.index = { bonds };
    try {
      return f();
    } finally {
      this.index = null;
    }
  }

  newId(): number {
    return this.nextId++;
  }

  /** The id the next new object will get (nothing is reserved). */
  peekId(): number {
    return this.nextId;
  }

  addAtom(el: string, x: number, y: number, extra: Partial<Atom> = {}): Atom {
    const atom: Atom = { id: this.newId(), el, x, y, charge: 0, ...extra };
    this.atoms.set(atom.id, atom);
    return atom;
  }

  addBond(a: number, b: number, order: BondOrder = 1, extra: Partial<Bond> = {}): Bond {
    const existing = this.bondBetween(a, b);
    if (existing) return existing;
    this.index = null;
    const bond: Bond = { id: this.newId(), a, b, order, kind: 'covalent', stereo: 'none', ...extra };
    this.bonds.set(bond.id, bond);
    return bond;
  }

  /**
   * Copies all atoms, bonds and η bonds of `other` (with every property) into this molecule,
   * shifted by (dx, dy), under new ids. Returns the new atom ids.
   */
  merge(other: Molecule, dx = 0, dy = 0): number[] {
    this.index = null;
    const map = new Map<number, number>();
    // Groups of the inserted part get new ids (they must not join groups of this drawing).
    const groups = new Map<number, number>();
    const regroup = <T extends Grouped>(o: T): T => {
      if (o.group === undefined) return o;
      if (!groups.has(o.group)) groups.set(o.group, this.newId());
      o.group = groups.get(o.group);
      return o;
    };
    for (const a of other.atoms.values()) {
      const id = this.newId();
      this.atoms.set(id, regroup({ ...a, id, x: a.x + dx, y: a.y + dy }));
      map.set(a.id, id);
    }
    const bondMap = new Map<number, number>();
    for (const b of other.bonds.values()) {
      const id = this.newId();
      bondMap.set(b.id, id);
      this.bonds.set(id, { ...b, id, a: map.get(b.a)!, b: map.get(b.b)!, ...(b.colorFrom !== undefined ? { colorFrom: map.get(b.colorFrom) } : {}) });
    }
    for (const h of other.haptics.values()) this.addHaptic(map.get(h.metal)!, h.atoms.map((x) => map.get(x)!));
    for (const b of other.brackets.values()) {
      const id = this.newId();
      this.brackets.set(id, { ...b, id, x1: b.x1 + dx, x2: b.x2 + dx, y1: b.y1 + dy, y2: b.y2 + dy });
    }
    for (const t of other.texts.values()) {
      const id = this.newId();
      const box: TextBox = { ...t, id, x: t.x + dx, y: t.y + dy };
      if (t.anchor !== undefined) {
        if (map.has(t.anchor)) box.anchor = map.get(t.anchor);
        else delete box.anchor;
      }
      if (t.describes) {
        // A pasted label describes the pasted structure (or nothing, when that was not copied).
        const ids = t.describes.filter((x) => map.has(x)).map((x) => map.get(x)!);
        if (ids.length) box.describes = ids;
        else delete box.describes;
      }
      this.texts.set(id, regroup(box));
    }
    for (const f of other.ringFills.values()) {
      const id = this.newId();
      this.ringFills.set(id, { id, atoms: f.atoms.map((x) => map.get(x)!), color: f.color, ...(f.scale !== undefined ? { scale: f.scale } : {}) });
    }
    for (const a of other.arrows.values()) {
      const id = this.newId();
      this.arrows.set(id, regroup({ ...copyArrow(a), id, x1: a.x1 + dx, x2: a.x2 + dx, y1: a.y1 + dy, y2: a.y2 + dy, ...(a.via ? { via: a.via.map((v) => ({ ...v, x: v.x + dx, y: v.y + dy })) } : {}) }));
    }
    for (const sh of other.shapes.values()) {
      const id = this.newId();
      this.shapes.set(id, regroup({ ...sh, id, x1: sh.x1 + dx, x2: sh.x2 + dx, y1: sh.y1 + dy, y2: sh.y2 + dy }));
    }
    const end = (e: CurveEnd): CurveEnd | null =>
      'atom' in e ? (map.has(e.atom) ? { atom: map.get(e.atom)! } : null) : 'bond' in e ? (bondMap.has(e.bond) ? { bond: bondMap.get(e.bond)! } : null) : { x: e.x + dx, y: e.y + dy };
    for (const c of other.curves.values()) {
      const [from, to] = [end(c.from), end(c.to)];
      if (!from || !to) continue;
      const id = this.newId();
      this.curves.set(id, regroup({ ...c, id, from, to }));
    }
    return [...map.values()];
  }

  /** Fills a ring (replacing an earlier fill of the same ring); color undefined removes the fill. */
  setRingFill(atoms: number[], color: string | undefined): void {
    // A new colour keeps the fill's size.
    const scale = this.ringFillOf(atoms)?.scale;
    for (const f of [...this.ringFills.values()]) if (sameRing(f.atoms, atoms)) this.ringFills.delete(f.id);
    if (!color) return;
    const f: RingFill = { id: this.newId(), atoms: [...atoms], color, ...(scale !== undefined ? { scale } : {}) };
    this.ringFills.set(f.id, f);
  }

  ringFillOf(atoms: number[]): RingFill | undefined {
    return [...this.ringFills.values()].find((f) => sameRing(f.atoms, atoms));
  }

  addBracket(kind: Bracket['kind'], x1: number, y1: number, x2: number, y2: number, extra: Partial<Bracket> = {}): Bracket {
    const b: Bracket = { id: this.newId(), kind, x1: Math.min(x1, x2), y1: Math.min(y1, y2), x2: Math.max(x1, x2), y2: Math.max(y1, y2), ...extra };
    this.brackets.set(b.id, b);
    return b;
  }

  addText(x: number, y: number, text: string): TextBox {
    const t: TextBox = { id: this.newId(), x, y, text };
    this.texts.set(t.id, t);
    return t;
  }

  addArrow(kind: ArrowKind, x1: number, y1: number, x2: number, y2: number, extra: Partial<Arrow> = {}): Arrow {
    const a: Arrow = { id: this.newId(), kind, x1, y1, x2, y2, ...extra };
    this.arrows.set(a.id, a);
    return a;
  }

  addShape(kind: ShapeKind, x1: number, y1: number, x2: number, y2: number, extra: Partial<Shape> = {}): Shape {
    const sh: Shape = { id: this.newId(), kind, x1, y1, x2, y2, ...extra };
    this.shapes.set(sh.id, sh);
    return sh;
  }

  addCurve(kind: CurvedArrow['kind'], from: CurveEnd, to: CurveEnd, extra: Partial<CurvedArrow> = {}): CurvedArrow {
    const c: CurvedArrow = { id: this.newId(), kind, from, to, ...extra };
    this.curves.set(c.id, c);
    return c;
  }

  /** Whether the atom or bond a curved arrow end refers to still exists. */
  curveEndValid(e: CurveEnd): boolean {
    return 'atom' in e ? this.atoms.has(e.atom) : 'bond' in e ? this.bonds.has(e.bond) : true;
  }

  /** Removes curved arrows whose atom or bond is gone. */
  pruneCurves(): void {
    for (const c of [...this.curves.values()]) if (!this.curveEndValid(c.from) || !this.curveEndValid(c.to)) this.curves.delete(c.id);
  }

  /** Atoms inside a bracket's rectangle. */
  atomsInBracket(b: Bracket): number[] {
    return [...this.atoms.values()].filter((a) => a.x > b.x1 && a.x < b.x2 && a.y > b.y1 && a.y < b.y2).map((a) => a.id);
  }

  addHaptic(metal: number, atoms: number[]): Haptic {
    const h: Haptic = { id: this.newId(), metal, atoms: [...atoms] };
    this.haptics.set(h.id, h);
    return h;
  }

  removeAtom(id: number): void {
    // A compound number follows its structure: it moves to a neighbour of the removed atom, and
    // goes when the structure's last atom goes.
    for (const t of [...this.texts.values()]) {
      if (t.anchor !== id) continue;
      const next = this.neighbors(id)[0]?.id ?? this.hapticsOf(id)[0]?.atoms.find((x) => x !== id);
      if (next !== undefined) t.anchor = next;
      else this.texts.delete(t.id);
    }
    for (const f of [...this.ringFills.values()]) if (f.atoms.includes(id)) this.ringFills.delete(f.id);
    for (const h of [...this.haptics.values()]) if (h.metal === id) this.removeHaptic(h.id);
    this.atoms.delete(id);
    this.index = null;
    for (const b of [...this.bonds.values()]) if (b.a === id || b.b === id) this.bonds.delete(b.id);
    for (const h of [...this.haptics.values()]) {
      if (h.metal === id) this.haptics.delete(h.id);
      else if (h.atoms.includes(id)) {
        h.atoms = h.atoms.filter((x) => x !== id);
        if (h.atoms.length < 2) this.haptics.delete(h.id);
      }
    }
    this.pruneCurves();
  }

  /**
   * Removes an η bond. A π system that was drawn with single bonds only (Cp with a circle) gets
   * localised double bonds back, so the free ligand stays chemically sensible:
   * Cp -> cyclopentadiene (2 C=C), η6-benzene -> benzene, η3-allyl -> propene.
   */
  removeHaptic(id: number): void {
    const h = this.haptics.get(id);
    if (!h) return;
    this.haptics.delete(id);
    const set = new Set(h.atoms);
    const inner = [...this.bonds.values()].filter((b) => set.has(b.a) && set.has(b.b));
    if (inner.some((b) => b.order > 1 || b.kind !== 'covalent')) return;
    // Walk the π system: from a chain end if there is one, else around the ring.
    const nbrs = (x: number) => inner.filter((b) => b.a === x || b.b === x).map((b) => (b.a === x ? b.b : b.a));
    const start = h.atoms.find((x) => nbrs(x).length === 1) ?? h.atoms[0];
    const order = [start];
    for (let cur = start; ; ) {
      const next = nbrs(cur).find((x) => !order.includes(x));
      if (next === undefined) break;
      order.push(next);
      cur = next;
    }
    const canDouble = (x: number) => {
      const a = this.atoms.get(x)!;
      return (a.el === 'C' || a.el === 'N') && !a.charge && !a.abbr && this.bondsOf(x).every((b) => b.order === 1 && b.kind === 'covalent');
    };
    for (let i = 0; i + 1 < order.length; i++) {
      const [p, q] = [order[i], order[i + 1]];
      if (!canDouble(p) || !canDouble(q)) continue;
      this.bondBetween(p, q)!.order = 2;
      i++; // the next bond starts at q, which now has its double bond
    }
  }

  removeBond(id: number): void {
    this.index = null;
    this.bonds.delete(id);
    this.pruneCurves();
  }

  bondBetween(a: number, b: number): Bond | undefined {
    if (this.index) {
      for (const bond of this.index.bonds.get(a) ?? []) if ((bond.a === a && bond.b === b) || (bond.a === b && bond.b === a)) return bond;
      return undefined;
    }
    for (const bond of this.bonds.values()) {
      if ((bond.a === a && bond.b === b) || (bond.a === b && bond.b === a)) return bond;
    }
    return undefined;
  }

  bondsOf(id: number): Bond[] {
    if (this.index) return [...(this.index.bonds.get(id) ?? [])];
    return [...this.bonds.values()].filter((b) => b.a === id || b.b === id);
  }

  neighbors(id: number): Atom[] {
    return this.bondsOf(id).map((b) => this.atoms.get(b.a === id ? b.b : b.a)!);
  }

  hapticsOf(id: number): Haptic[] {
    return [...this.haptics.values()].filter((h) => h.atoms.includes(id));
  }

  atom(id: number): Atom {
    const a = this.atoms.get(id);
    if (!a) throw new Error(`no atom ${id}`);
    return a;
  }

  clone(): Molecule {
    const m = new Molecule();
    for (const a of this.atoms.values()) m.atoms.set(a.id, { ...a });
    for (const b of this.bonds.values()) m.bonds.set(b.id, { ...b });
    for (const h of this.haptics.values()) m.haptics.set(h.id, { ...h, atoms: [...h.atoms] });
    for (const b of this.brackets.values()) m.brackets.set(b.id, { ...b });
    for (const t of this.texts.values()) m.texts.set(t.id, { ...t });
    for (const f of this.ringFills.values()) m.ringFills.set(f.id, { ...f, atoms: [...f.atoms] });
    for (const a of this.arrows.values()) m.arrows.set(a.id, copyArrow(a));
    for (const c of this.curves.values()) m.curves.set(c.id, { ...c, from: { ...c.from }, to: { ...c.to } });
    for (const sh of this.shapes.values()) m.shapes.set(sh.id, { ...sh });
    m.nextId = this.nextId;
    return m;
  }

  /** The atoms `ids` with the bonds and η bonds among them (same ids). */
  subset(ids: Iterable<number>): Molecule {
    const keep = new Set(ids);
    const m = new Molecule();
    for (const id of keep) {
      const a = this.atoms.get(id);
      if (a) m.atoms.set(id, { ...a });
    }
    for (const b of this.bonds.values()) if (keep.has(b.a) && keep.has(b.b)) m.bonds.set(b.id, { ...b });
    for (const h of this.haptics.values()) {
      const atoms = h.atoms.filter((x) => keep.has(x));
      if (keep.has(h.metal) && atoms.length >= 2) m.haptics.set(h.id, { ...h, atoms });
    }
    // Brackets go along when everything inside them is kept.
    for (const b of this.brackets.values()) {
      const inside = this.atomsInBracket(b);
      if (inside.length && inside.every((id) => keep.has(id))) m.brackets.set(b.id, { ...b });
    }
    for (const f of this.ringFills.values()) if (f.atoms.every((id) => keep.has(id))) m.ringFills.set(f.id, { ...f, atoms: [...f.atoms] });
    // Curved arrows go along when both their ends do (free ends always).
    for (const c of this.curves.values()) if (m.curveEndValid(c.from) && m.curveEndValid(c.to)) m.curves.set(c.id, { ...c, from: { ...c.from }, to: { ...c.to } });
    m.nextId = this.nextId;
    return m;
  }

  /** Ensures newly created ids never collide after loading external data. */
  syncNextId(): void {
    let max = 0;
    for (const map of [this.atoms, this.bonds, this.haptics, this.brackets, this.texts, this.ringFills, this.arrows, this.curves, this.shapes]) for (const k of map.keys()) max = Math.max(max, k);
    // Group ids are drawn from the same counter.
    for (const map of [this.atoms, this.texts, this.arrows, this.curves, this.shapes] as Map<number, Grouped>[]) for (const o of map.values()) if (o.group !== undefined) max = Math.max(max, o.group);
    this.nextId = max + 1;
  }

  /** Centroid of a set of atoms. */
  centroid(ids: number[]): Point {
    let x = 0;
    let y = 0;
    for (const id of ids) {
      const a = this.atom(id);
      x += a.x;
      y += a.y;
    }
    return { x: x / ids.length, y: y / ids.length };
  }

  /** Smallest set of smallest rings (simple approach: shortest cycle through each bond). */
  rings(): number[][] {
    return this.indexed(() => (this.index!.rings ??= this.findRings()).map((r) => [...r]));
  }

  private findRings(): number[][] {
    const rings: number[][] = [];
    const seen = new Set<string>();
    for (const bond of this.bonds.values()) {
      const path = this.shortestPath(bond.b, bond.a, bond.id);
      if (!path || path.length > 12) continue;
      const key = [...path].sort((p, q) => p - q).join(',');
      if (seen.has(key)) continue;
      seen.add(key);
      rings.push(path);
    }
    return rings;
  }

  /**
   * Bonds that lie on a cycle of any size (keys "lowId-highId"), macrocycles included: such a
   * bond cannot be turned about without tearing the ring. rings() only lists rings up to 12 atoms.
   */
  cycleBondKeys(): ReadonlySet<string> {
    return this.indexed(() => (this.index!.cycleKeys ??= this.findCycleBondKeys()));
  }

  private findCycleBondKeys(): Set<string> {
    const out = new Set<string>();
    for (const bond of this.bonds.values()) {
      if (this.shortestPath(bond.b, bond.a, bond.id)) out.add(bond.a < bond.b ? `${bond.a}-${bond.b}` : `${bond.b}-${bond.a}`);
    }
    return out;
  }

  private shortestPath(from: number, to: number, skipBond: number): number[] | null {
    const prev = new Map<number, number>([[from, -1]]);
    const queue = [from];
    while (queue.length) {
      const cur = queue.shift()!;
      if (cur === to) break;
      for (const b of this.bondsOf(cur)) {
        if (b.id === skipBond) continue;
        const nb = b.a === cur ? b.b : b.a;
        if (!prev.has(nb)) {
          prev.set(nb, cur);
          queue.push(nb);
        }
      }
    }
    if (!prev.has(to)) return null;
    const path: number[] = [];
    for (let c = to; c !== -1; c = prev.get(c)!) path.push(c);
    return path;
  }
}

export function dist(p: Point, q: Point): number {
  return Math.hypot(p.x - q.x, p.y - q.y);
}

export function distToSegment(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  if (len2 === 0) return dist(p, a);
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}
