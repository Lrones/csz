/** Layout of group labels (PPh2, CO2Me, ...): units, runs of text and their colours. */
import { ABBREVIATIONS, abbreviation, isParsed } from '../model/abbreviations';
import { textSegs, type Seg } from '../model/label-parser';
import { elementColor, isElementSymbol } from '../model/elements';
import type { Atom, Molecule, Point } from '../model/molecule';
import type { DrawingStyle } from './style';
import { type Rect, type Hulls, shiftHulls, rectHull, clearAlongHulls, inkHulls, partGap, inkBox } from './labels';
import { symOf, textWidth, setCur, subOf } from './state';

export interface Run {
  text: string;
  kind: 'normal' | 'sub' | 'sup' | 'italic';
  /** The symbol of the atom the bonds attach to. */
  anchor?: boolean;
  /** Rest of the group name the anchor letter belongs to (Ph's P when reversed): coloured like the anchor. */
  head?: boolean;
  width: number;
  /** Own colour of this piece (element colours of the other atoms in a label). */
  fill?: string;
  bold?: boolean;
}

/** Group names inside labels (Ph, Et, tBu...): written in black, never read as elements. */
export const GROUP_NAMES = [...new Set(ABBREVIATIONS.map((a) => a.label).filter((l) => !/\d/.test(l)))].sort((a, b) => b.length - a.length);

/**
 * Splits the label runs so that every element symbol after the head gets its element colour
 * (O and the count in CO2Et, Cl in CH2Cl); group names (Et, Ph, tBu) and H stay black.
 */
export function colorRuns(runs: Run[], colors: 'mono' | 'jmol', colorH: boolean): Run[] {
  const out: Run[] = [];
  let last = '#000';
  for (const r of runs) {
    if (r.anchor || r.head) {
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

/**
 * Pieces of a known group's first run (or last run, reversed) round its anchor letter. Letters
 * that belong to the same name as the anchor (the h of Ph, or the P before the h when the bond
 * comes from the right and attaches at the h) are marked as head: they are the same atom, never an
 * element of their own (P, B in Bn, Bu).
 */
function anchorPieces(t: string, kind: Seg['kind'], reversed: boolean): Seg[] {
  const out: Seg[] = [];
  const push = (text: string, extra: Partial<Seg> = {}) => text && out.push({ text, kind, ...extra });
  if (reversed) {
    const a = t.length - 1;
    // The anchor letter is small (Ph, Bn, Bu): the name starts at the capital before it.
    const cap = /[a-z]/.test(t[a]) ? Math.max(0, t.slice(0, a).search(/[A-Z][a-z]*$/)) : a;
    push(t.slice(0, cap));
    push(t.slice(cap, a), { head: true });
    push(t[a], { anchor: true });
  } else {
    const small = /^[a-z]*/.exec(t.slice(1))![0].length;
    push(t[0], { anchor: true });
    push(t.slice(1, 1 + small), { head: true });
    push(t.slice(1 + small));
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
export function labelRuns(text: string, fs: number): Run[] {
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
export function bondsFromRight(mol: Molecule, atom: Atom): boolean {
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
export function labelUnits(segs: Seg[]): Seg[][] {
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
      if (last && last.kind === sg.kind && !!last.anchor === !!sg.anchor && !!last.head === !!sg.head) last.text += ch;
      else u.push({ text: ch, kind: sg.kind, anchor: sg.anchor, ...(sg.head ? { head: true } : {}) });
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
  setCur(style);
  const fs = style.fontSize;
  let segs: Seg[];
  if (isParsed(group)) segs = group.forward;
  else {
    const runs = labelRuns(group.label, fs).map((r) => ({ text: r.text, kind: r.kind }) as Seg);
    segs = [...anchorPieces(runs[0].text, runs[0].kind, false), ...runs.slice(1)];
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
    const parts = anchorPieces(t, segs[k].kind, reversed);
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
export function freeLabel(mol: Molecule, atom: Atom, style: DrawingStyle): GroupLabel | null {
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
    runs.push({ text: sg.text, kind: sg.kind, width, anchor: sg.anchor, ...(sg.head ? { head: true } : {}), ...(sg.bold ? { bold: true } : {}) });
    x += width;
  }
  if (!seen && runs.length) anchorW = runs[0].width;
  return { text: segs.map((r) => r.text).join(''), runs, startX: -(anchorX + anchorW / 2), width: x, anchorW };
}
