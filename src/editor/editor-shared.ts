/** Types, constants and helpers shared by the editor modules. */

import { isMetal } from '../model/elements';
import type { ColorScheme } from '../io/color-schemes';
import type { Point3 } from './rotate3d';
import { Molecule, type ArrowKind, type CurveEnd, type CurvedArrow, type BondColoring, type BondStereo, type Point } from '../model/molecule';
import type { LabelPart } from '../render/render';
import type { DrawingStyle } from '../render/style';
import type { Aim, PlaceHit } from './place';
import type { FrozenChain } from './sketch';

/** Escapes text for an HTML attribute or element. */
export function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/**
 * Pictogram of a bond in two end colours (left, right): one line, or two halves; `dots` marks
 * the ends with the atom colours over a grey line ("as atoms").
 */
/** Black or nearly black: colouring a bond in it changes nothing. */
/** Default highlighter colour of a bond (a light yellow marker). */
export const BOND_HIGHLIGHT = '#fff59d';
/** Characters offered in the text box menu: Greek letters used in chemistry and common signs. */
export const TEXT_PAD = [...'αβγδεηθκλμνπρστφχψω', ...'ΔΣΩΦΨ', '°', '±', '‡', '→', '⇌', '≈', '·'];
/** Preset ring fills: light pastels that keep bonds and labels readable (black text on them has contrast > 10:1). */
export const RING_FILLS = ['#dbeafe', '#dcfce7', '#fef3c7', '#fde2e4', '#ede9fe', '#e5e7eb'];

export function isBlack(hex: string): boolean {
  const v = hex.replace('#', '');
  return [0, 2, 4].every((i) => parseInt(v.slice(i, i + 2), 16) < 0x30);
}

export function colorBondIcon(left: string, right: string, dots = false): string {
  const w = 2.4;
  const body = dots
    ? `<line x1="4" y1="6" x2="20" y2="6" stroke="#b6bcc6" stroke-width="${w}"/><circle cx="4" cy="6" r="2.6" fill="${left}" stroke="none"/><circle cx="20" cy="6" r="2.6" fill="${right}" stroke="none"/>`
    : left === right
      ? `<line x1="3" y1="6" x2="21" y2="6" stroke="${left}" stroke-width="${w}"/>`
      : `<line x1="3" y1="6" x2="12" y2="6" stroke="${left}" stroke-width="${w}" stroke-linecap="butt"/><line x1="12" y1="6" x2="21" y2="6" stroke="${right}" stroke-width="${w}" stroke-linecap="butt"/>`;
  return `<svg class="bond-icon" viewBox="0 0 24 12" width="24" height="12" aria-hidden="true">${body}</svg>`;
}

/** Atom menu: bonds of this atom black / half in its colour / fully in its colour. */
export function coloringButtons(current: BondColoring, col: string, el: string): string {
  const items: [BondColoring, string, string][] = [
    ['no', colorBondIcon('#000', '#000'), 'Bonds of this atom stay black'],
    ['half', colorBondIcon(col, '#000'), `The ${el} half of each bond in the ${el} colour`],
    ['full', colorBondIcon(col, col), `Whole bonds of this atom in the ${el} colour`],
  ];
  return items.map(([k, icon, t]) => `<button data-col="${k}" class="icon-only${k === current ? ' active' : ''}" title="${esc(t)}" aria-label="${esc(t)}">${icon}</button>`).join('');
}

/** Ring tool drag that bonds the new ring to an atom: from the atom pressed, or onto the atom released on. */
export type RingLink = { kind: 'from'; atom: number; to: Point } | { kind: 'to'; atom: number; center: Point };

/** Properties that the Label command (Properties window) can write under a structure. */
export type LabelField = 'formula' | 'mw' | 'exact' | 'smiles' | 'inchi' | 'inchiKey';
export const LABEL_FIELDS: readonly LabelField[] = ['formula', 'mw', 'exact', 'smiles', 'inchi', 'inchiKey'];

export type Tool = 'draw' | 'erase' | 'select' | 'lasso' | 'bracket' | 'text' | 'align' | 'arrow' | 'curve' | 'plus' | 'shape';
export type Template = { kind: 'bond' } | { kind: 'ring'; n: number; aromatic: boolean } | { kind: 'element'; el: string };
export type Hover =
  | { type: 'atom'; id: number }
  | { type: 'bond'; id: number }
  | { type: 'haptic'; id: number }
  | { type: 'bracket'; id: number }
  | { type: 'text'; id: number }
  /** A scheme arrow: its tail or head end (drag to change length and direction) or its body. */
  | { type: 'arrow'; id: number; part: 'tail' | 'head' | 'body' | 'bend' | 'point' | 'handle'; index?: number; inHandle?: boolean }
  /** A curved (electron-pushing) arrow: drag an end to another atom or bond, the body to bend it. */
  | { type: 'curve'; id: number; part: 'tail' | 'head' | 'body' }
  /** A shape: its corner (resize), the start of a line, or its outline (move). */
  | { type: 'shape'; id: number; part: 'corner' | 'start' | 'radius' | 'body' }
  /** The size handle of ring fill `id`. */
  | { type: 'fill'; id: number }
  /** The scale handle at the corner of the selection (select tools). */
  | { type: 'scale'; id: 0 }
  /** The partial charge (δ+, δ−) of atom `id`. */
  | { type: 'partial'; id: number }
  /** The H written in the label of atom `id`; it can be dragged to another side of the symbol. */
  | { type: 'part'; id: number; part: LabelPart }
  | null;

/** A pointer gesture in progress. */
export type Gesture =
  | { mode: 'stroke'; points: Point[]; times: number[]; frozen?: FrozenChain }
  /** A ring or template is placed: the press shows it, a drag aims it, the release sets it. */
  | { mode: 'place'; start: Point; hit: PlaceHit; aim: Aim; shift: boolean; link?: RingLink }
  | { mode: 'erase'; last: Point; changed: boolean }
  | { mode: 'drag'; atoms: number[]; brackets?: number[]; texts?: number[]; arrows?: number[]; shapes?: number[]; curves?: number[]; editText?: number; editArrow?: number; start: Point; last: Point; moved: boolean; origin?: Point }
  | { mode: 'bracket'; start: Point; end: Point }
  | { mode: 'arrow'; start: Point; end: Point; free: boolean }
  | { mode: 'arrowEnd'; id: number; end: 'tail' | 'head'; moved: boolean }
  /** A through point of a scheme arrow (or, with alt, its tangent handle) is dragged; with the
   *  arrow tool a drag of the body first adds the point (index undefined until it moves). */
  | { mode: 'arrowPoint'; id: number; index?: number; handle: boolean; inHandle?: boolean; start: Point; moved: boolean; client: Point; offset?: Point }
  | { mode: 'curve'; from: CurveEnd; start: Point; end: Point }
  | { mode: 'shape'; start: Point; end: Point; square: boolean }
  | { mode: 'shapeEnd'; id: number; end: 'corner' | 'start' | 'radius'; moved: boolean }
  | { mode: 'fillScale'; id: number; moved: boolean }
  /** The selection is scaled with its corner handle, about the opposite corner. */
  | { mode: 'scale'; orig: Molecule; origin: Point; d0: number; factor: number }
  | { mode: 'curveBend'; id: number; moved: boolean }
  | { mode: 'curveEnd'; id: number; end: 'tail' | 'head'; orig: CurveEnd; moved: boolean }
  | { mode: 'partial'; id: number; moved: boolean }
  | { mode: 'part'; id: number; part: LabelPart; moved: boolean }
  | { mode: 'pan'; last: { x: number; y: number } }
  | { mode: 'select'; points: Point[]; add: boolean }
  | {
      mode: 'rotate';
      pivot: Point;
      /** Positions (with depth) when the gesture started, to cancel it. */
      start: Map<number, Point3>;
      /** Positions the current phase turns from (2D and 3D phases alternate with Shift). */
      orig: Map<number, Point3>;
      angle: number;
      fine: number;
      /** 2D phase: pointer angle (°) when the phase began, so switching phases does not jump. */
      base: number | null;
      /** 3D phase (Shift held): pointer (screen px) when it began, axis and angle of the turn. */
      d3: { from: Point; axis: Point; angle: number } | null;
      /** Plane normal's depth after the earlier phases and now; stereo bonds before the gesture. */
      normalZ: number;
      normal: Point3;
      stereo: Map<number, BondStereo>;
      /** A 3D phase has happened: a following 2D phase starts from the pointer's angle. */
      phased: boolean;
    }
  | { mode: 'pinch'; anchor: Point; dist0: number; s0: number };

export interface ViewSettings {
  style: string;
  colors: 'mono' | 'jmol';
  dativeArrows: boolean;
  showCip: boolean;
  /** Aromatic rings and η-bound π systems with a circle. */
  aromaticCircles: boolean;
  /** Lone pairs: hidden, as dots or as bars. */
  lonePairs: 'off' | 'dots' | 'bar';
  /** Half-coloured bonds with a short gradient instead of a hard cut. */
  bondGradient?: boolean;
  /** Fully coloured bonds fade into the other atom's colour at its end. */
  endGradient?: boolean;
  /** With element colours: bond colouring of atoms that set none themselves. */
  bondColoring?: BondColoring;
  /** η-bound rings when circles are off: dashed lines to all ring atoms, or charge-separated. */
  hapticStyle?: 'circle' | 'dashed' | 'ionic';
  /** The drawing's own style (edited or one of the user's styles), used when `style` is its id. */
  customStyle?: DrawingStyle;
  /** Size of exported SVG documents in % (100 = the style's sizes in pt). */
  exportScale?: number;
  /** The user's own element colour scheme in use (on top of the element colours), saved with the drawing. */
  colorScheme?: ColorScheme;
}

export interface EditorCallbacks {
  onChange?: (info: { formula: string; mw: string; exact: string; smiles: string; inchi: string; inchiKey: string; note: string }) => void;
  onStatus?: (text: string) => void;
  /** The app clipboard changed (copy or cut). */
  onClipboard?: () => void;
  /** The drawing changed (a new undo step, or undo/redo); autosave listens. */
  onCommit?: () => void;
  /**
   * Whether the RDKit analysis (SMILES, InChI, CIP labels) is wanted now, e.g. the Properties
   * window is open. Without it the analysis waits until refreshAnalysis() is called.
   */
  analysisWanted?: () => boolean;
  /** An element was placed by the user; `replacesLast` = two-key upgrade of the previous one. */
  onElementUsed?: (el: string, replacesLast: boolean) => void;
  /** The zoom level changed (1 = default size), for the zoom control. */
  onZoom?: (zoom: number) => void;
  /** A template started or stopped being placed (key of the template, or null). */
  onPlacing?: (key: string | null) => void;
  /** Esc with nothing left to cancel: back to the default tool (Select). */
  onSelectTool?: () => void;
  /** A finger or pen tapped an atom with the draw tool (no hover + key there): offer the elements. */
  onAtomTap?: (id: number, clientX: number, clientY: number) => void;
  /** The kind of new arrows changed (picked in an arrow's menu). */
  onArrowKind?: (kind: ArrowKind) => void;
  /** The kind of new curved arrows changed (picked in a curved arrow's menu). */
  onCurveKind?: (kind: CurvedArrow['kind']) => void;
}

export const PX_PER_BOND = 44;
/** Undo steps kept; older ones are dropped. */
/** Stacking buttons in the menu of a text, arrow, shape or curved arrow. */
export const ORDER_ROW =
  '<div class="row order-row"><span>Order</span><button data-order="2" title="To the front (Shift+Page up)">To front</button><button data-order="1" title="One level forward (Page up)">Forward</button><button data-order="-1" title="One level back (Page down)">Backward</button><button data-order="-2" title="To the back (Shift+Page down)">To back</button></div>';

export const HISTORY_LIMIT = 200;
export const SVG_NS = 'http://www.w3.org/2000/svg';

/** Flip direction: two half-circle arrows forming a circle (upper arc → right, lower arc ← left). */
export const FLIP_ICON =
  '<svg class="bond-icon" viewBox="0 0 24 16" width="24" height="16" aria-hidden="true"><path d="M7.65 6.5 A6.4 6.4 0 0 1 17.24 4.46 M16.35 9.5 A6.4 6.4 0 0 1 6.76 11.54" fill="none"/><path d="M19.15 6.9 L18.59 2.22 L15.53 6.43Z M4.85 9.1 L5.41 13.78 L8.47 9.57Z" fill="currentColor" stroke="none"/></svg>';
/** Bond colour of its own: a colour wheel. */
export const COLOR_WHEEL_ICON =
  '<svg class="bond-icon" viewBox="0 0 24 16" width="24" height="16" aria-hidden="true" style="stroke:none"><path d="M12 8 L12.00 1.50 A6.5 6.5 0 0 1 17.63 4.75Z" fill="#e53935"/><path d="M12 8 L17.63 4.75 A6.5 6.5 0 0 1 17.63 11.25Z" fill="#fb8c00"/><path d="M12 8 L17.63 11.25 A6.5 6.5 0 0 1 12.00 14.50Z" fill="#fdd835"/><path d="M12 8 L12.00 14.50 A6.5 6.5 0 0 1 6.37 11.25Z" fill="#43a047"/><path d="M12 8 L6.37 11.25 A6.5 6.5 0 0 1 6.37 4.75Z" fill="#1e88e5"/><path d="M12 8 L6.37 4.75 A6.5 6.5 0 0 1 12.00 1.50Z" fill="#8e24aa"/><circle cx="12" cy="8" r="2.2" fill="#fff"/></svg>';
/** Delete bond: a single bond, crossed out. */
export const DELETE_BOND_ICON =
  '<svg class="bond-icon" viewBox="0 0 24 16" width="24" height="16" aria-hidden="true">' +
  '<line x1="3" y1="8" x2="21" y2="8"/><line x1="8" y1="3" x2="16" y2="13" stroke="#d00"/><line x1="16" y1="3" x2="8" y2="13" stroke="#d00"/></svg>';

/** Two presses within this time (ms) count as a double click / double tap. */
export const DOUBLE_TAP_MS = 400;
/** Rotating the selection: hold time, dead zone, snapping ring and wheel size (px), step (°). */
export const ROTATE_HOLD_MS = 450;
export const ROTATE_DEAD_PX = 12;
export const ROTATE_SNAP_PX = 70;
export const ROTATE_OUTER_PX = 120;
export const ROTATE_STEP = 15;

/** Even-odd rule: whether q lies inside the closed polygon pts. */
export function pointInPolygon(q: Point, pts: Point[]): boolean {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [a, b] = [pts[i], pts[j]];
    if (a.y > q.y !== b.y > q.y && q.x < ((b.x - a.x) * (q.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

/**
 * The chemical unit of an atom or bond (double click): the smallest ring holding the bond (or
 * atom); otherwise the chain it belongs to, up to the rings and metal atoms it is attached to.
 * A metal atom alone is its own unit.
 */
export function chemicalUnit(mol: Molecule, h: { type: 'atom' | 'bond'; id: number }): number[] {
  const rings = mol.rings().sort((x, y) => x.length - y.length);
  const inRing = new Set(rings.flat());
  const stop = (id: number) => inRing.has(id) || isMetal(mol.atom(id).el);
  const chain = (start: number[]) => {
    const seeds = start.filter((id) => !stop(id));
    const seen = new Set(seeds);
    const stack = [...seeds];
    while (stack.length) {
      const cur = stack.pop()!;
      for (const n of mol.neighbors(cur)) {
        if (seen.has(n.id) || stop(n.id)) continue;
        seen.add(n.id);
        stack.push(n.id);
      }
    }
    return [...new Set([...seen, ...start])];
  };
  if (h.type === 'bond') {
    const b = mol.bonds.get(h.id)!;
    const ring = rings.find((r) => r.some((x, i) => (x === b.a && r[(i + 1) % r.length] === b.b) || (x === b.b && r[(i + 1) % r.length] === b.a)));
    return ring ?? chain([b.a, b.b]);
  }
  const ring = rings.find((r) => r.includes(h.id));
  if (ring) return ring;
  if (isMetal(mol.atom(h.id).el)) return [h.id];
  return chain([h.id]);
}
