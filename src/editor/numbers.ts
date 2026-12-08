import type { Molecule, TextBox } from '../model/molecule';
import { bounds, textBoxExtent } from '../render/render';
import type { DrawingStyle } from '../render/style';

/**
 * Compound numbers: bold numbers centred under the structures of a scheme, counted
 * consecutively in reading order (rows from top to bottom, each from left to right). Numbers
 * typed by hand (3a, 12) are kept, and automatic numbers skip the values they use.
 */

/** Connected structures (bonds and η bonds), each as a list of atom ids, among `ids`. */
export function structuresOf(mol: Molecule, ids: Iterable<number> = mol.atoms.keys()): number[][] {
  const want = new Set(ids);
  const seen = new Set<number>();
  const out: number[][] = [];
  for (const start of want) {
    if (seen.has(start) || !mol.atoms.has(start)) continue;
    const comp: number[] = [];
    const stack = [start];
    seen.add(start);
    while (stack.length) {
      const cur = stack.pop()!;
      comp.push(cur);
      const next = [
        ...mol.neighbors(cur).map((a) => a.id),
        ...mol.hapticsOf(cur).flatMap((h) => [h.metal, ...h.atoms]),
        ...[...mol.haptics.values()].filter((h) => h.metal === cur).flatMap((h) => h.atoms),
      ];
      for (const n of next) if (!seen.has(n)) (seen.add(n), stack.push(n));
    }
    out.push(comp);
  }
  return out;
}

/** The compound number that belongs to a structure (anchored to one of its atoms), if any. */
export function numberOf(mol: Molecule, atoms: number[]): TextBox | undefined {
  const set = new Set(atoms);
  return [...mol.texts.values()].find((t) => t.kind === 'number' && t.anchor !== undefined && set.has(t.anchor));
}

/**
 * Puts an automatic number under each structure among `ids` that has none yet: centred under
 * its drawn extent (labels included), a little below. Returns the new number boxes.
 */
export function addNumbers(mol: Molecule, style: DrawingStyle, ids?: Iterable<number>): TextBox[] {
  const k = style.bondLength;
  const added: TextBox[] = [];
  for (const comp of structuresOf(mol, ids)) {
    if (numberOf(mol, comp)) continue;
    const part = mol.subset(comp);
    part.brackets.clear();
    const b = bounds(part, style);
    const t = mol.addText((b.x + b.w / 2) / k, (b.y + b.h) / k + 0.15, '?');
    t.kind = 'number';
    t.auto = true;
    t.anchor = Math.min(...comp);
    added.push(t);
  }
  if (added.length) {
    // New numbers line up with the others of their row (structures overlapping vertically).
    const comps = structuresOf(mol).filter((c) => numberOf(mol, c));
    const spans = comps.map((c) => {
      const b = bounds(mol.subset(c), style);
      return { c, y1: b.y / k, y2: (b.y + b.h) / k };
    });
    const rows: { cs: number[][]; y1: number; y2: number }[] = [];
    for (const sp of spans.sort((p, q) => p.y1 - q.y1)) {
      const row = rows.find((r) => sp.y1 < r.y2 && sp.y2 > r.y1);
      if (row) [row.y1, row.y2, row.cs] = [Math.min(row.y1, sp.y1), Math.max(row.y2, sp.y2), [...row.cs, sp.c]];
      else rows.push({ cs: [sp.c], y1: sp.y1, y2: sp.y2 });
    }
    for (const r of rows) if (r.cs.some((c) => added.includes(numberOf(mol, c)!))) alignNumbers(mol, style, r.cs);
    renumber(mol, style);
  }
  return added;
}

/** Puts the compound numbers of these structures on one line, just under the lowest of them. */
export function alignNumbers(mol: Molecule, style: DrawingStyle, comps: number[][]): void {
  const k = style.bondLength;
  const nums = comps.map((c) => numberOf(mol, c)).filter((t): t is TextBox => !!t);
  if (!nums.length) return;
  let bottom = -Infinity;
  for (const c of comps) {
    const b = bounds(mol.subset(c), style);
    bottom = Math.max(bottom, (b.y + b.h) / k);
  }
  for (const t of nums) t.y = bottom + 0.15;
}

/**
 * Numbers the automatic compound numbers 1, 2, 3… in reading order: boxes whose tops lie within
 * 1.5 bond lengths of each other form a row. Returns true when any text changed.
 */
export function renumber(mol: Molecule, style: DrawingStyle): boolean {
  const auto = [...mol.texts.values()].filter((t) => t.kind === 'number' && t.auto);
  if (!auto.length) return false;
  const used = new Set([...mol.texts.values()].filter((t) => t.kind === 'number' && !t.auto && /^\d+$/.test(t.text)).map((t) => Number(t.text)));
  const k = style.bondLength;
  const mid = (t: TextBox) => {
    const e = textBoxExtent(t, style);
    return { x: (e.x1 + e.x2) / 2 / k, y: e.y1 / k };
  };
  const sorted = auto.map((t) => ({ t, ...mid(t) })).sort((p, q) => p.y - q.y);
  const rows: (typeof sorted)[] = [];
  for (const item of sorted) {
    const row = rows[rows.length - 1];
    if (row && item.y - row[0].y < 1.5) row.push(item);
    else rows.push([item]);
  }
  let n = 1;
  let changed = false;
  // The same compound drawn again (a reactant shown once more in a mechanism) keeps its number.
  const byKey = new Map<string, string>();
  for (const row of rows) {
    for (const { t } of row.sort((p, q) => p.x - q.x)) {
      const key = t.anchor !== undefined && mol.atoms.has(t.anchor) ? structureKey(mol, structuresOf(mol, [t.anchor])[0]) : `#${t.id}`;
      let text = byKey.get(key);
      if (text === undefined) {
        while (used.has(n)) n++;
        text = String(n++);
        byKey.set(key, text);
      }
      if (t.text !== text) {
        t.text = text;
        changed = true;
      }
    }
  }
  return changed;
}

/**
 * A key that is the same for two drawings of the same structure, whatever their layout and atom
 * order: atom labels (element, charge, isotope, H count, group) refined by their neighbours and
 * bond orders (Weisfeiler–Lehman, four rounds). Stereo is not compared.
 */
export function structureKey(mol: Molecule, atoms: number[]): string {
  const set = new Set(atoms);
  let label = new Map<number, string>();
  for (const id of atoms) {
    const a = mol.atom(id);
    label.set(id, `${a.isotope ?? ''}${a.abbr ?? a.el}${a.charge || ''}${a.hCount ?? ''}${a.radical ?? ''}`);
  }
  for (let round = 0; round < 4; round++) {
    const next = new Map<number, string>();
    for (const id of atoms) {
      const around = mol
        .bondsOf(id)
        .filter((b) => set.has(b.a) && set.has(b.b))
        .map((b) => `${b.kind[0]}${b.order}${label.get(b.a === id ? b.b : b.a)}`)
        .sort();
      next.set(id, `${label.get(id)}(${around.join(',')})`);
    }
    // Keep the labels short: a hash of the full label (the same for the same label anywhere).
    label = new Map([...next].map(([id, l]) => [id, hash(l)]));
    if (round === 3) return `${atoms.length}|${[...next.values()].sort().join('|')}`;
  }
  return '';
}

/** FNV-1a hash of a string, in base 36. */
function hash(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(36);
}
