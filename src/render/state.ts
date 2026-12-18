/** Shared state and small helpers of the renderer: the style being drawn, label colour default, number format, the drawing context. */
import { shownSymbol } from '../model/elements';
import type { Atom, Molecule, Point } from '../model/molecule';
import { measureText } from './fonts';
import { STYLES, type DrawingStyle } from './style';
import type { RenderOptions } from './render';
import type { LabelBox } from './labels';

/** The symbol as written: generic groups (Ar = aryl) carry an invisible mark in `el`. */
export const symOf = (a: Atom) => shownSymbol(a.el);

export const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Approximate advance widths (fraction of font size) for Arial/Helvetica. */
export function textWidth(s: string, size: number, italic = false, bold = false): number {
  return measureText(cur.fontFamily, s, size, italic, bold);
}

/**
 * Style of the drawing being rendered: options that change which labels exist (carbon labels,
 * H on heteroatoms) and the sub-/superscript size. Set by renderBody; also read by the editor's
 * hit tests between renders, so it always holds the style last drawn.
 */
export let cur: DrawingStyle = STYLES[0];
/** Sets the style being drawn (see `cur`). */
export function setCur(style: DrawingStyle): void {
  cur = style;
}
export const subOf = (fs: number) => fs * (cur.subScale ?? 0.7);

/** Settings → Label colours (Leon 2026-12-15): group labels with several elements in element colours: every element (default) or the head atom only. */
export let labelColorAll = true;
export function setLabelColorDefault(all: boolean): void {
  labelColorAll = all;
}
/** The default set by setLabelColorDefault. */
export function labelColorDefault(): boolean {
  return labelColorAll;
}
export function fmt(v: number): string {
  return (Math.round(v * 100) / 100).toString();
}

export interface Extent {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export interface Ctx {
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
  /** Set to probe a bond: the first place where its colour changes from one half to the other. */
  split?: { at: Point | null };
}

/** How η-bound rings are drawn (see RenderOptions.hapticStyle). */
export const hapticMode = (o: RenderOptions) => o.hapticStyle ?? (o.aromaticCircles === false ? 'ionic' : 'circle');
