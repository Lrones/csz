import { moveArrow, type Molecule, type Point } from '../model/molecule';
import { arrowExtent } from '../render/arrows';
import { bounds, textBoxExtent } from '../render/render';
import type { DrawingStyle } from '../render/style';
import { alignNumbers, numberOf, structuresOf } from './numbers';

/**
 * "Arrange scheme": lines up the parts of a reaction scheme. Structures, horizontal arrows and
 * "+" signs that form a row get one common centre line, and the same gap between neighbours
 * (arrows keep their length, structures their shape). Rows are recognised by vertical
 * overlap; each is arranged on its own, from its leftmost part. Compound numbers move with
 * their structure. Vertical and slanted arrows stay where they are.
 *
 * Reference atoms: when some atoms of a structure (not all) are given as `ref`, the structure
 * sits with the middle of those atoms on the centre line instead of its own middle. So the
 * reacting centre stays on one height while the molecules round it grow or shrink.
 */

interface Item {
  kind: 'structure' | 'arrow' | 'plus';
  ids: number[];
  /** Extent in model units (structure as drawn, arrow shaft and head, sign). */
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  /** Height that goes on the row's centre line. */
  cy: number;
}

/** The space between neighbouring parts of a row, in bond lengths. */
export const SCHEME_GAP = 0.6;
/** The least space between two rows of a scheme, in bond lengths. */
export const ROW_GAP = 1;

function items(mol: Molecule, style: DrawingStyle, atoms: number[] | null, arrows: Set<number> | null, texts: Set<number> | null, ref: Set<number>): Item[] {
  const k = style.bondLength;
  const out: Item[] = [];
  for (const comp of structuresOf(mol, atoms ?? undefined)) {
    const part = mol.subset(comp);
    const b = bounds(part, style);
    const it: Item = { kind: 'structure', ids: comp, x1: b.x / k, y1: b.y / k, x2: (b.x + b.w) / k, y2: (b.y + b.h) / k, cy: (b.y + b.h / 2) / k };
    const marked = comp.filter((id) => ref.has(id));
    if (marked.length && marked.length < comp.length) {
      const ys = marked.map((id) => mol.atom(id).y);
      it.cy = (Math.min(...ys) + Math.max(...ys)) / 2;
    }
    out.push(it);
  }
  for (const a of mol.arrows.values()) {
    if (arrows && !arrows.has(a.id)) continue;
    if (Math.abs(a.y2 - a.y1) > Math.abs(a.x2 - a.x1) * 0.1) continue; // only (nearly) horizontal arrows (by their chord)
    if (!a.via?.length) {
      // A nearly horizontal straight arrow is made exactly horizontal, keeping its length and middle.
      const len = Math.hypot(a.x2 - a.x1, a.y2 - a.y1);
      const [mx, my] = [(a.x1 + a.x2) / 2, (a.y1 + a.y2) / 2];
      const dir = a.x2 >= a.x1 ? 1 : -1;
      [a.x1, a.x2, a.y1, a.y2] = [mx - (dir * len) / 2, mx + (dir * len) / 2, my, my];
    }
    const e = arrowExtent({ ...a, above: undefined, below: undefined }, style);
    out.push({ kind: 'arrow', ids: [a.id], x1: e.x1 / k, y1: e.y1 / k, x2: e.x2 / k, y2: e.y2 / k, cy: (a.y1 + a.y2) / 2 });
  }
  for (const t of mol.texts.values()) {
    if ((texts && !texts.has(t.id)) || t.kind === 'number' || t.text.trim() !== '+') continue;
    const e = textBoxExtent(t, style);
    // The sign's own middle (on the maths axis), not the line box.
    const cy = (e.y1 + style.fontSize * 0.62) / k;
    const half = style.fontSize * 0.3 / k;
    out.push({ kind: 'plus', ids: [t.id], x1: e.x1 / k, y1: cy - half, x2: e.x2 / k, y2: cy + half, cy });
  }
  return out;
}

/** Moves an item (and what belongs to it) by (dx, dy). */
function shift(mol: Molecule, it: Item, d: Point): void {
  if (it.kind === 'structure') {
    for (const id of it.ids) {
      const a = mol.atoms.get(id)!;
      a.x += d.x;
      a.y += d.y;
    }
    const n = numberOf(mol, it.ids);
    if (n) [n.x, n.y] = [n.x + d.x, n.y + d.y];
    for (const b of mol.brackets.values()) {
      const inside = mol.atomsInBracket(b);
      if (inside.length && inside.every((id) => it.ids.includes(id))) [b.x1, b.x2, b.y1, b.y2] = [b.x1 + d.x, b.x2 + d.x, b.y1 + d.y, b.y2 + d.y];
    }
  } else if (it.kind === 'arrow') {
    moveArrow(mol.arrows.get(it.ids[0])!, d.x, d.y);
  } else {
    const t = mol.texts.get(it.ids[0])!;
    [t.x, t.y] = [t.x + d.x, t.y + d.y];
  }
  [it.x1, it.x2, it.y1, it.y2, it.cy] = [it.x1 + d.x, it.x2 + d.x, it.y1 + d.y, it.y2 + d.y, it.cy + d.y];
}

/**
 * Arranges the selected parts (atoms, arrows and text boxes given), or the whole drawing when
 * all three are null. `ref`: reference atoms (see above). Returns the number of rows arranged
 * (0 = nothing to do).
 */
export function arrangeScheme(
  mol: Molecule,
  style: DrawingStyle,
  atoms: number[] | null = null,
  arrows: Set<number> | null = null,
  texts: Set<number> | null = null,
  ref: Set<number> = new Set(),
): number {
  const all = items(mol, style, atoms, arrows, texts, ref);
  if (all.length < 2) return 0;
  // Rows: structures whose vertical extents overlap form a row; arrows and signs then join
  // the row their middle lies in.
  const rows: { items: Item[]; y1: number; y2: number }[] = [];
  const structs = all.filter((it) => it.kind === 'structure').sort((p, q) => p.y1 - q.y1);
  for (const it of structs) {
    const row = rows.find((r) => it.y1 < r.y2 && it.y2 > r.y1);
    if (row) {
      row.items.push(it);
      [row.y1, row.y2] = [Math.min(row.y1, it.y1), Math.max(row.y2, it.y2)];
    } else rows.push({ items: [it], y1: it.y1, y2: it.y2 });
  }
  for (const it of all.filter((x) => x.kind !== 'structure')) {
    const cy = (it.y1 + it.y2) / 2;
    const row = rows.find((r) => cy >= r.y1 - 0.5 && cy <= r.y2 + 0.5);
    if (row) row.items.push(it);
    else rows.push({ items: [it], y1: it.y1, y2: it.y2 });
  }
  let done = 0;
  rows.sort((p, q) => p.y1 - q.y1);
  let prevBottom = -Infinity;
  for (const row of rows) {
    if (row.items.length < 2) continue;
    const list = row.items.sort((p, q) => p.x1 + p.x2 - (q.x1 + q.x2));
    // Common centre line: the middle of the row's first structure (else of its first part).
    const first = list.find((it) => it.kind === 'structure') ?? list[0];
    const axis = first.cy;
    let x = list[0].x1;
    for (const it of list) {
      shift(mol, it, { x: x - it.x1, y: axis - it.cy });
      x = it.x2 + SCHEME_GAP;
    }
    // Compound numbers of the row on one line, under its lowest structure.
    const comps = list.filter((it) => it.kind === 'structure').map((it) => it.ids);
    alignNumbers(mol, style, comps);
    // Rows keep their order from top to bottom, at least ROW_GAP apart (numbers and conditions included).
    const extent = () => {
      let [top, bottom] = [Infinity, -Infinity];
      for (const it of list) [top, bottom] = [Math.min(top, it.y1), Math.max(bottom, it.y2)];
      const k = style.bondLength;
      for (const c of comps) {
        const n = numberOf(mol, c);
        if (n) bottom = Math.max(bottom, textBoxExtent(n, style).y2 / k);
      }
      for (const it of list) {
        if (it.kind !== 'arrow') continue;
        const e = arrowExtent(mol.arrows.get(it.ids[0])!, style);
        [top, bottom] = [Math.min(top, e.y1 / k), Math.max(bottom, e.y2 / k)];
      }
      return { top, bottom };
    };
    let ext = extent();
    if (ext.top < prevBottom + ROW_GAP) {
      const dy = prevBottom + ROW_GAP - ext.top;
      for (const it of list) shift(mol, it, { x: 0, y: dy });
      ext = extent();
    }
    prevBottom = ext.bottom;
    done++;
  }
  return done;
}
